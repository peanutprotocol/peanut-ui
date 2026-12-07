package me.peanut.wallet;

import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import com.android.installreferrer.api.InstallReferrerClient;
import com.android.installreferrer.api.InstallReferrerStateListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.identifier.AdvertisingIdClient;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * exposes the play install referrer to JS for deferred deep linking: the web
 * store-bounce appends ?referrer=<payload> to the play url, and after install
 * the JS side (src/utils/deferred-link.ts) reads it back here exactly once.
 * always resolves — {referrer: null} on any failure or after a 5s timeout
 * (the referrer service can bind without ever calling back, and the JS side
 * awaits this before finishing app init) — so the promise can never hang.
 */
@CapacitorPlugin(name = "InstallReferrer")
public class InstallReferrerPlugin extends Plugin {

    private static final long TIMEOUT_MS = 5000;

    /**
     * {installedAt, deviceKey, advertisingId} for the X install report (TASK-25637).
     * deviceKey is the sha256 of ANDROID_ID: per app signing key, it survives a
     * data clear, so the API counts one install per device install with it.
     * advertisingId is null when the user limits ad tracking, the ID is unset,
     * Play services is missing, or the read takes over 5s; the API drops a
     * zeroed ID. The install date still resolves then.
     */
    @PluginMethod
    public void getInstallInfo(PluginCall call) {
        final long installedAt;
        try {
            // Android retains the original date across updates, so an OTA or
            // store update cannot be mistaken for a newly acquired install.
            installedAt = getContext().getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0).firstInstallTime;
        } catch (Exception e) {
            call.reject("Install date unavailable");
            return;
        }
        final String deviceKey = readDeviceKey();
        final AtomicBoolean resolved = new AtomicBoolean(false);
        final Handler timeoutHandler = new Handler(Looper.getMainLooper());
        final Runnable timeout = () -> resolveInstallInfo(call, resolved, installedAt, deviceKey, null);
        timeoutHandler.postDelayed(timeout, TIMEOUT_MS);
        // getAdvertisingIdInfo blocks on Play services, so it never runs on the main thread.
        new Thread(() -> {
            String advertisingId = readAdvertisingId();
            timeoutHandler.removeCallbacks(timeout);
            resolveInstallInfo(call, resolved, installedAt, deviceKey, advertisingId);
        }).start();
    }

    private String readDeviceKey() {
        try {
            String androidId = Settings.Secure.getString(getContext().getContentResolver(), Settings.Secure.ANDROID_ID);
            if (androidId == null || androidId.isEmpty()) return null;
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(androidId.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : digest) hex.append(String.format(Locale.ROOT, "%02x", b));
            return hex.toString();
        } catch (Exception ignored) {
            return null;
        }
    }

    private String readAdvertisingId() {
        try {
            AdvertisingIdClient.Info info = AdvertisingIdClient.getAdvertisingIdInfo(getContext());
            return info.isLimitAdTrackingEnabled() ? null : info.getId();
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void resolveInstallInfo(
        PluginCall call,
        AtomicBoolean resolved,
        long installedAt,
        String deviceKey,
        String advertisingId
    ) {
        if (!resolved.compareAndSet(false, true)) return;
        JSObject result = new JSObject();
        result.put("installedAt", installedAt);
        result.put("deviceKey", deviceKey);
        result.put("advertisingId", advertisingId);
        call.resolve(result);
    }

    @PluginMethod
    public void getReferrer(PluginCall call) {
        final InstallReferrerClient client = InstallReferrerClient.newBuilder(getContext()).build();
        final AtomicBoolean resolved = new AtomicBoolean(false);
        final Handler timeoutHandler = new Handler(Looper.getMainLooper());
        final Runnable timeout = () -> resolveOnce(call, client, resolved, null);
        timeoutHandler.postDelayed(timeout, TIMEOUT_MS);

        try {
            client.startConnection(new InstallReferrerStateListener() {
                @Override
                public void onInstallReferrerSetupFinished(int responseCode) {
                    timeoutHandler.removeCallbacks(timeout);
                    String referrer = null;
                    try {
                        if (responseCode == InstallReferrerClient.InstallReferrerResponse.OK) {
                            referrer = client.getInstallReferrer().getInstallReferrer();
                        }
                        // else: SERVICE_UNAVAILABLE / FEATURE_NOT_SUPPORTED / DEVELOPER_ERROR
                    } catch (Exception ignored) {}
                    resolveOnce(call, client, resolved, referrer);
                }

                @Override
                public void onInstallReferrerServiceDisconnected() {
                    // one-shot read; resolve null instead of leaving the call pending
                    timeoutHandler.removeCallbacks(timeout);
                    resolveOnce(call, client, resolved, null);
                }
            });
        } catch (Exception e) {
            timeoutHandler.removeCallbacks(timeout);
            resolveOnce(call, client, resolved, null);
        }
    }

    private void resolveOnce(PluginCall call, InstallReferrerClient client, AtomicBoolean resolved, String referrer) {
        if (!resolved.compareAndSet(false, true)) return;
        try {
            client.endConnection();
        } catch (Exception ignored) {}
        JSObject ret = new JSObject();
        ret.put("referrer", referrer);
        call.resolve(ret);
    }
}
