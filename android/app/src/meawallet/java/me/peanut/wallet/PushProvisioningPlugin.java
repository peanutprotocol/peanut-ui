package me.peanut.wallet;

import android.app.Activity;
import android.content.Intent;
import android.util.AtomicFile;

import androidx.annotation.NonNull;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tapandpay.TapAndPay;
import com.google.android.gms.tapandpay.issuer.TokenInfo;
import com.google.android.gms.tapandpay.issuer.UserAddress;
import com.meawallet.mpp.GooglePayRegisteredTokensListener;
import com.meawallet.mpp.GooglePayTokenInfo;
import com.meawallet.mpp.GooglePayTokenListener;
import com.meawallet.mpp.GooglePayTokenizeListener;
import com.meawallet.mpp.MeaPushProvisioning;
import com.meawallet.mpp.MppCardDataParameters;
import com.meawallet.mpp.MppError;
import com.meawallet.mpp.MppErrorCode;
import com.meawallet.mpp.MppPaymentNetwork;
import com.meawallet.mpp.MppPushCardToGooglePayListener;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Google Pay push provisioning via the MeaWallet MPP SDK. This file lives in
 * src/meawallet/java, which app/build.gradle adds to the source set only when
 * the MeaWallet Nexus credentials are present — builds without the SDK never
 * compile it, and MainActivity registers it via a reflection lookup that
 * tolerates its absence. The mea_config SDK config ships in res/raw (gitignored,
 * CI-injected); without it every method reports unavailable.
 */
@CapacitorPlugin(name = "PushProvisioning")
public class PushProvisioningPlugin extends Plugin {

    // Only the latest confirmed card is retained in the app's no-backup directory.
    private static final Object BINDING_LOCK = new Object();
    private static long bindingGeneration;

    private AtomicFile bindingFile() {
        return new AtomicFile(new File(getContext().getNoBackupFilesDir(), "google-wallet-binding.json"));
    }

    private static boolean isCurrentGeneration(long generation) {
        synchronized (BINDING_LOCK) {
            return generation == bindingGeneration;
        }
    }

    private void saveBinding(long generation, String cardId, String tokenId, MppPaymentNetwork network) {
        if (cardId == null || cardId.isEmpty() || cardId.length() > 128
                || tokenId == null || tokenId.isEmpty() || tokenId.length() > 256
                || network == null || network == MppPaymentNetwork.CARD_NETWORK_NOT_FOUND) return;
        synchronized (BINDING_LOCK) {
            if (generation != bindingGeneration) return;
            AtomicFile file = bindingFile();
            FileOutputStream stream = null;
            try {
                JSONObject data = new JSONObject();
                data.put("cardId", cardId);
                data.put("tokenId", tokenId);
                data.put("network", network.name());
                stream = file.startWrite();
                stream.write(data.toString().getBytes(StandardCharsets.UTF_8));
                file.finishWrite(stream);
            } catch (IOException | JSONException ignored) {
                if (stream != null) file.failWrite(stream);
            }
        }
    }

    /**
     * Session end: drops in-flight work but keeps the saved token. The token stays in
     * Google Wallet after a logout, so without it the card screen offers Add again.
     * It holds no credential, and it only answers for the card id it was saved with.
     */
    @PluginMethod
    public void clearWalletSession(PluginCall call) {
        synchronized (BINDING_LOCK) {
            bindingGeneration++;
        }
        call.resolve();
    }

    private static void resolveStatus(PluginCall call, String status) {
        JSObject result = new JSObject();
        result.put("status", status);
        call.resolve(result);
    }

    @PluginMethod
    public void getGoogleWalletCardStatus(PluginCall call) {
        String cardId = call.getString("cardId");
        if (cardId == null || cardId.isEmpty() || cardId.length() > 128) {
            resolveStatus(call, "unknown");
            return;
        }
        final String tokenId;
        final MppPaymentNetwork network;
        final long generation;
        synchronized (BINDING_LOCK) {
            generation = bindingGeneration;
            try {
                AtomicFile file = bindingFile();
                if (file.getBaseFile().length() > 4096) {
                    resolveStatus(call, "unknown");
                    return;
                }
                JSONObject data = new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8));
                tokenId = data.getString("tokenId");
                network = MppPaymentNetwork.valueOf(data.getString("network"));
                if (!cardId.equals(data.getString("cardId")) || tokenId.isEmpty() || tokenId.length() > 256
                        || network == MppPaymentNetwork.CARD_NETWORK_NOT_FOUND) {
                    resolveStatus(call, "unknown");
                    return;
                }
            } catch (IOException | JSONException | IllegalArgumentException ignored) {
                resolveStatus(call, "unknown");
                return;
            }
        }
        if (!hasMeaConfig() || !initialize(getContext())) {
            resolveStatus(call, "unknown");
            return;
        }
        try {
            MeaPushProvisioning.GooglePay.checkWalletForToken(network, tokenId, new GooglePayTokenListener() {
                @Override
                public void onSuccess(@NonNull GooglePayTokenInfo token) {
                    if (!isCurrentGeneration(generation) || !tokenId.equals(token.getTokenId())
                            || network != token.getPaymentNetwork() || token.getTokenState() == null) {
                        resolveStatus(call, "unknown");
                        return;
                    }
                    switch (token.getTokenState()) {
                        case TOKEN_STATE_ACTIVE:
                        case TOKEN_STATE_SUSPENDED:
                            resolveStatus(call, "present");
                            return;
                        case TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION:
                        case TOKEN_STATE_PENDING:
                        case TOKEN_STATE_FELICA_PENDING_PROVISIONING:
                            resolveStatus(call, "pending");
                            return;
                        case TOKEN_STATE_UNTOKENIZED:
                            resolveStatus(call, "absent");
                            return;
                        default:
                            resolveStatus(call, "unknown");
                    }
                }

                @Override
                public void onFailure(@NonNull MppError error) {
                    boolean missing = isCurrentGeneration(generation)
                            && error.getCode() == MppErrorCode.GOOGLE_PAY_TOKEN_NOT_FOUND;
                    resolveStatus(call, missing ? "absent" : "unknown");
                }
            });
        } catch (Exception ignored) {
            resolveStatus(call, "unknown");
        }
    }

    private static boolean initialize(android.content.Context context) {
        try {
            if (!MeaPushProvisioning.isInitialized()) {
                MeaPushProvisioning.initialize(context);
            }
            return true;
        } catch (Exception e) {
            // Missing/broken mea_config — treat as "SDK not in this build".
            return false;
        }
    }

    /** Called reflectively from MainActivity.onActivityResult — must not throw. */
    public static boolean handleGooglePayActivityResult(int requestCode, int resultCode, Intent data, Activity activity) {
        try {
            if (!MeaPushProvisioning.isInitialized()) return false;
            return MeaPushProvisioning.GooglePay.handleOnActivityResult(requestCode, resultCode, data, activity);
        } catch (Exception e) {
            return false;
        }
    }

    private boolean hasMeaConfig() {
        return getContext().getResources().getIdentifier("mea_config", "raw", getContext().getPackageName()) != 0;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        // Don't gate on the Google Wallet app (GooglePay.isWalletAvailable): push
        // creates the wallet when there is none, and Google's app review requires
        // that path ("Create a new Google Wallet" on a device that never had it).
        if (!hasMeaConfig() || !initialize(getContext())) {
            JSObject out = new JSObject();
            out.put("available", false);
            out.put("alreadyInWallet", false);
            call.resolve(out);
            return;
        }
        String last4 = call.getString("last4", "");
        if (last4 == null || last4.isEmpty()) {
            JSObject out = new JSObject();
            out.put("available", true);
            out.put("alreadyInWallet", false);
            call.resolve(out);
            return;
        }
        try {
            MeaPushProvisioning.GooglePay.checkWalletForCardSuffix(last4, new GooglePayRegisteredTokensListener() {
                @Override
                public void onSuccess(@NonNull List<TokenInfo> tokens) {
                    boolean provisioned = false;
                    for (TokenInfo token : tokens) {
                        if (isProvisioned(token.getTokenState())) {
                            provisioned = true;
                            break;
                        }
                    }
                    JSObject out = new JSObject();
                    out.put("available", !provisioned);
                    out.put("alreadyInWallet", provisioned);
                    out.put("matchedTokens", tokens.size());
                    call.resolve(out);
                }

                @Override
                public void onFailure(@NonNull MppError error) {
                    // Can't tell — let the button show; the push flow surfaces the
                    // real error if the card is genuinely already tokenized.
                    JSObject out = new JSObject();
                    out.put("available", true);
                    out.put("alreadyInWallet", false);
                    out.put("lookupFailed", true);
                    out.put("lookupErrorCode", error.getCode());
                    call.resolve(out);
                }
            });
        } catch (Exception ignored) {
            // A synchronous lookup failure is no worse than not looking up first.
            JSObject out = new JSObject();
            out.put("available", true);
            out.put("alreadyInWallet", false);
            out.put("lookupFailed", true);
            call.resolve(out);
        }
    }

    /**
     * Only a token Google has finished provisioning counts as "already added".
     * Takes an int because this reads Google's TokenInfo.getTokenState(), which
     * is an @TapAndPay.TokenState int — not MeaWallet's GooglePayTokenInfo
     * .getTokenState(), which returns the GooglePayTokenState enum addCard
     * switches on. Two same-named methods on two classes in one file.
     * checkWalletForCardSuffix also returns tokens in the yellow path
     * (TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION) and ones still pending: those
     * are registered to the wallet but unusable, and addCard resumes them via
     * tokenize(), so the native row has to stay reachable for them.
     */
    private static boolean isProvisioned(int tokenState) {
        return tokenState == TapAndPay.TOKEN_STATE_ACTIVE || tokenState == TapAndPay.TOKEN_STATE_SUSPENDED;
    }

    @PluginMethod
    public void addCard(PluginCall call) {
        String cardId = call.getString("cardId");
        final String peanutCardId = call.getString("peanutCardId");
        String cardSecret = call.getString("cardSecret");
        if (cardId == null || cardSecret == null) {
            call.reject("cardId and cardSecret are required", "BAD_PARAMS");
            return;
        }
        if (!hasMeaConfig() || !initialize(getContext())) {
            call.reject("MeaWallet SDK unavailable in this build", "UNAVAILABLE");
            return;
        }
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("No foreground activity", "UNAVAILABLE");
            return;
        }

        final MppCardDataParameters cardParams;
        try {
            cardParams = MppCardDataParameters.withCardSecret(cardId, cardSecret);
        } catch (Exception e) {
            call.reject("Unable to prepare card for MeaWallet SDK", "SDK_ERROR");
            return;
        }
        final long generation;
        synchronized (BINDING_LOCK) {
            generation = ++bindingGeneration;
        }
        String displayName = call.getString("displayName", "Peanut Card");
        UserAddress userAddress = buildUserAddress(call);

        // A token the wallet already holds cannot be pushed again: a push on a
        // yellow-path token fails instead of resuming it, which is the only way
        // the user can finish identity verification. Look the token up first and
        // branch; anything we can't classify falls through to the normal push, so
        // a lookup failure is never worse than not looking.
        try {
            MeaPushProvisioning.GooglePay.checkWalletForCardToken(cardParams, new GooglePayTokenListener() {
                @Override
                public void onSuccess(@NonNull GooglePayTokenInfo token) {
                    switch (token.getTokenState()) {
                        case TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION:
                        case TOKEN_STATE_PENDING:
                        case TOKEN_STATE_FELICA_PENDING_PROVISIONING:
                            resumeTokenization(call, token, displayName, activity, peanutCardId, generation);
                            return;
                        case TOKEN_STATE_ACTIVE:
                        case TOKEN_STATE_SUSPENDED: {
                            if (!canContinueAdd(call, generation)) return;
                            saveBinding(generation, peanutCardId, token.getTokenId(), token.getPaymentNetwork());
                            JSObject out = new JSObject();
                            out.put("added", false);
                            out.put("alreadyInWallet", true);
                            call.resolve(out);
                            return;
                        }
                        default:
                            pushNewCard(call, cardParams, displayName, userAddress, activity, peanutCardId, generation);
                    }
                }

                @Override
                public void onFailure(@NonNull MppError error) {
                    pushNewCard(call, cardParams, displayName, userAddress, activity, peanutCardId, generation);
                }
            });
        } catch (Exception e) {
            pushNewCard(call, cardParams, displayName, userAddress, activity, peanutCardId, generation);
        }
    }

    private static boolean canContinueAdd(PluginCall call, long generation) {
        if (isCurrentGeneration(generation)) return true;
        JSObject result = new JSObject();
        result.put("added", false);
        result.put("canceled", true);
        call.resolve(result);
        return false;
    }

    /** Yellow path: the token exists but Google still needs the ID&V challenge. */
    private void resumeTokenization(PluginCall call, GooglePayTokenInfo token, String displayName, Activity activity, String peanutCardId, long generation) {
        if (!canContinueAdd(call, generation)) return;
        try {
            MeaPushProvisioning.GooglePay.tokenize(token, displayName, activity, new GooglePayTokenizeListener() {
                @Override
                public void onSuccess() {
                    saveBinding(generation, peanutCardId, token.getTokenId(), token.getPaymentNetwork());
                    JSObject out = new JSObject();
                    out.put("added", true);
                    call.resolve(out);
                }

                @Override
                public void onFailure(@NonNull MppError error) {
                    call.resolve(failure(error));
                }
            });
        } catch (Exception e) {
            call.resolve(failure(e.getMessage()));
        }
    }

    private void pushNewCard(PluginCall call, MppCardDataParameters cardParams, String displayName, UserAddress userAddress, Activity activity, String peanutCardId, long generation) {
        if (!canContinueAdd(call, generation)) return;
        // Intermediate results come back through onActivityResult —
        // MainActivity forwards them to handleGooglePayActivityResult above.
        try {
            MeaPushProvisioning.GooglePay.push(cardParams, displayName, userAddress, activity, new MppPushCardToGooglePayListener() {
                @Override
                public void onSuccess(String tokenReferenceId, String cardLastFourDigits, MppPaymentNetwork cardNetwork) {
                    saveBinding(generation, peanutCardId, tokenReferenceId, cardNetwork);
                    JSObject out = new JSObject();
                    out.put("added", true);
                    out.put("last4", cardLastFourDigits);
                    call.resolve(out);
                }

                @Override
                public void onFailure(MppError error) {
                    call.resolve(failure(error));
                }
            });
        } catch (Exception e) {
            call.resolve(failure(e.getMessage()));
        }
    }

    /**
     * Closing the Google Pay sheet arrives as a failure, not a distinct callback.
     * The JS layer has a quiet canceled path — without this it would report a
     * failed provisioning and show the red toast for a deliberate dismissal.
     */
    private static JSObject failure(MppError error) {
        JSObject out = new JSObject();
        out.put("added", false);
        if (error != null && error.getCode() == MppErrorCode.OPERATION_CANCELLED_BY_USER) {
            out.put("canceled", true);
            return out;
        }
        out.put("error", error != null ? error.getMessage() : "unknown");
        if (error != null) out.put("mppErrorCode", error.getCode());
        return out;
    }

    private static JSObject failure(String message) {
        JSObject out = new JSObject();
        out.put("added", false);
        out.put("error", message != null ? message : "unknown");
        return out;
    }

    /**
     * Billing address from the provisioning-data endpoint → Google's UserAddress.
     * Google uses it to prefill the tokenization sheet; incomplete fields are
     * tolerated here (the backend already refused cards with no billing at all).
     */
    private UserAddress buildUserAddress(PluginCall call) {
        JSObject addr = call.getObject("address", new JSObject());
        UserAddress.Builder builder = UserAddress.newBuilder();
        String name = call.getString("cardholderName", "");
        if (name != null && !name.isEmpty()) builder.setName(name);
        putIfPresent(addr, "line1", builder::setAddress1);
        putIfPresent(addr, "line2", builder::setAddress2);
        putIfPresent(addr, "city", builder::setLocality);
        putIfPresent(addr, "region", builder::setAdministrativeArea);
        putIfPresent(addr, "postalCode", builder::setPostalCode);
        putIfPresent(addr, "countryCode", builder::setCountryCode);
        return builder.build();
    }

    private interface Setter {
        void set(String value);
    }

    private static void putIfPresent(JSObject obj, String key, Setter setter) {
        String value = obj.getString(key, "");
        if (value != null && !value.isEmpty()) setter.set(value);
    }
}
