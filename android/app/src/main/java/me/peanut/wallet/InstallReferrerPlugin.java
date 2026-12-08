package me.peanut.wallet;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import com.android.installreferrer.api.InstallReferrerClient;
import com.android.installreferrer.api.InstallReferrerStateListener;
import com.android.installreferrer.api.ReferrerDetails;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.identifier.AdvertisingIdClient;

import org.json.JSONObject;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * Exposes the Play Install Referrer, Android install metadata, and Meta Install
 * Referrer content providers to JS (TASK-25637). Every method resolves with a
 * null payload on any failure or after a 5s timeout so app init can never hang.
 */
@CapacitorPlugin(name = "InstallReferrer")
public class InstallReferrerPlugin extends Plugin {

    private static final long TIMEOUT_MS = 5000;
    private static final Pattern META_APP_ID_PATTERN = Pattern.compile("^[0-9]{1,32}$");
    private static final String[][] META_REFERRER_PROVIDERS = new String[][] {
        { "com.facebook.katana.provider.InstallReferrerProvider", "facebook" },
        { "com.instagram.android.contentprovider.InstallReferrerProvider", "instagram" },
        { "com.facebook.lite.provider.InstallReferrerProvider", "facebook_lite" },
    };
    private static final String[] META_REFERRER_PROJECTION = new String[] {
        "install_referrer",
        "is_ct",
        "actual_timestamp",
    };

    /**
     * {installedAt, advertisingIdState, advertisingId} for Android ad measurement (TASK-25637).
     * advertisingIdState lets the API tell a deleted or limited ID from a failed read:
     * "present" carries advertisingId; "none" means the device has no usable ID (limit ad
     * tracking, an unset or zeroed ID); "unknown" means the read threw or took over 5s.
     * The install date still resolves then. No persistent device identifier is read:
     * Play policy forbids connecting one to the advertising ID.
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
        final AtomicBoolean resolved = new AtomicBoolean(false);
        final Handler timeoutHandler = new Handler(Looper.getMainLooper());
        final Runnable timeout = () -> resolveInstallInfo(call, resolved, installedAt, "unknown", null);
        timeoutHandler.postDelayed(timeout, TIMEOUT_MS);
        // getAdvertisingIdInfo blocks on Play services, so it never runs on the main thread.
        new Thread(() -> {
            String state;
            String advertisingId = null;
            try {
                AdvertisingIdClient.Info info = AdvertisingIdClient.getAdvertisingIdInfo(getContext());
                String id = info.getId();
                if (info.isLimitAdTrackingEnabled() || id == null || id.isEmpty() || isZeroed(id)) {
                    state = "none";
                } else {
                    state = "present";
                    advertisingId = id;
                }
            } catch (Throwable ignored) {
                state = "unknown";
            }
            timeoutHandler.removeCallbacks(timeout);
            resolveInstallInfo(call, resolved, installedAt, state, advertisingId);
        }).start();
    }

    /** A deleted advertising ID reads as all zeros. */
    private static boolean isZeroed(String id) {
        for (char c : id.toCharArray()) {
            if (c != '0' && c != '-') return false;
        }
        return true;
    }

    private void resolveInstallInfo(
        PluginCall call,
        AtomicBoolean resolved,
        long installedAt,
        String advertisingIdState,
        String advertisingId
    ) {
        if (!resolved.compareAndSet(false, true)) return;
        JSObject result = new JSObject();
        result.put("installedAt", installedAt);
        result.put("advertisingIdState", advertisingIdState);
        result.put("advertisingId", advertisingId);
        call.resolve(result);
    }

    @PluginMethod
    public void getReferrer(PluginCall call) {
        final InstallReferrerClient client = InstallReferrerClient.newBuilder(getContext()).build();
        final AtomicBoolean resolved = new AtomicBoolean(false);
        final Handler timeoutHandler = new Handler(Looper.getMainLooper());
        final Runnable timeout = () -> resolveOnce(call, client, resolved, null, null, null);
        timeoutHandler.postDelayed(timeout, TIMEOUT_MS);

        try {
            client.startConnection(new InstallReferrerStateListener() {
                @Override
                public void onInstallReferrerSetupFinished(int responseCode) {
                    timeoutHandler.removeCallbacks(timeout);
                    String referrer = null;
                    Long clickTimestampSeconds = null;
                    Long installBeginTimestampSeconds = null;
                    try {
                        if (responseCode == InstallReferrerClient.InstallReferrerResponse.OK) {
                            ReferrerDetails details = client.getInstallReferrer();
                            referrer = details.getInstallReferrer();
                            long clickTs = details.getReferrerClickTimestampSeconds();
                            if (clickTs > 0) clickTimestampSeconds = clickTs;
                            long installBeginTs = details.getInstallBeginTimestampSeconds();
                            if (installBeginTs > 0) installBeginTimestampSeconds = installBeginTs;
                        }
                        // else: SERVICE_UNAVAILABLE / FEATURE_NOT_SUPPORTED / DEVELOPER_ERROR
                    } catch (Exception ignored) {}
                    resolveOnce(call, client, resolved, referrer, clickTimestampSeconds, installBeginTimestampSeconds);
                }

                @Override
                public void onInstallReferrerServiceDisconnected() {
                    // one-shot read; resolve null instead of leaving the call pending
                    timeoutHandler.removeCallbacks(timeout);
                    resolveOnce(call, client, resolved, null, null, null);
                }
            });
        } catch (Exception e) {
            timeoutHandler.removeCallbacks(timeout);
            resolveOnce(call, client, resolved, null, null, null);
        }
    }

    private void resolveOnce(
        PluginCall call,
        InstallReferrerClient client,
        AtomicBoolean resolved,
        String referrer,
        Long clickTimestampSeconds,
        Long installBeginTimestampSeconds
    ) {
        if (!resolved.compareAndSet(false, true)) return;
        try {
            client.endConnection();
        } catch (Exception ignored) {}
        JSObject ret = new JSObject();
        ret.put("referrer", referrer);
        ret.put(
            "referrerClickTimestampSeconds",
            clickTimestampSeconds != null ? clickTimestampSeconds : JSONObject.NULL
        );
        ret.put(
            "installBeginTimestampSeconds",
            installBeginTimestampSeconds != null ? installBeginTimestampSeconds : JSONObject.NULL
        );
        call.resolve(ret);
    }

    /**
     * Zero-SDK Meta Install Referrer lookup via Facebook, Instagram, and Facebook Lite
     * ContentProviders in priority order (TASK-25637). Always resolves with
     * {installReferrer: null} on invalid appId, missing provider, SecurityException, or 5s timeout.
     */
    @PluginMethod
    public void getMetaInstallReferrer(PluginCall call) {
        final String appId = call.getString("appId");
        if (appId == null || !META_APP_ID_PATTERN.matcher(appId).matches()) {
            JSObject empty = new JSObject();
            empty.put("installReferrer", JSONObject.NULL);
            call.resolve(empty);
            return;
        }
        final AtomicBoolean resolved = new AtomicBoolean(false);
        final Handler timeoutHandler = new Handler(Looper.getMainLooper());
        final Runnable timeout = () -> resolveMetaReferrer(call, resolved, null, null, null, null);
        timeoutHandler.postDelayed(timeout, TIMEOUT_MS);

        new Thread(() -> {
            String installReferrer = null;
            Long actualTimestamp = null;
            Integer isCt = null;
            String matchedProvider = null;

            ContentResolver resolver = getContext().getContentResolver();
            for (String[] entry : META_REFERRER_PROVIDERS) {
                String authority = entry[0];
                String providerName = entry[1];
                Uri uri = Uri.parse("content://" + authority + "/" + appId);
                try (Cursor cursor = resolver.query(uri, META_REFERRER_PROJECTION, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int refIdx = cursor.getColumnIndex("install_referrer");
                        String ref = refIdx >= 0 && !cursor.isNull(refIdx) ? cursor.getString(refIdx) : null;
                        if (ref != null && !ref.isEmpty()) {
                            installReferrer = ref;
                            int tsIdx = cursor.getColumnIndex("actual_timestamp");
                            if (tsIdx >= 0 && !cursor.isNull(tsIdx)) {
                                actualTimestamp = cursor.getLong(tsIdx);
                            }
                            int ctIdx = cursor.getColumnIndex("is_ct");
                            if (ctIdx >= 0 && !cursor.isNull(ctIdx)) {
                                isCt = cursor.getInt(ctIdx);
                            }
                            matchedProvider = providerName;
                            break;
                        }
                    }
                } catch (SecurityException ignored) {
                    // Provider inaccessible on this device; try the next provider.
                } catch (Throwable ignored) {
                    // Missing or incompatible provider; try the next provider.
                }
            }

            timeoutHandler.removeCallbacks(timeout);
            resolveMetaReferrer(call, resolved, installReferrer, actualTimestamp, isCt, matchedProvider);
        }).start();
    }

    private void resolveMetaReferrer(
        PluginCall call,
        AtomicBoolean resolved,
        String installReferrer,
        Long actualTimestamp,
        Integer isCt,
        String provider
    ) {
        if (!resolved.compareAndSet(false, true)) return;
        JSObject ret = new JSObject();
        ret.put("installReferrer", installReferrer != null ? installReferrer : JSONObject.NULL);
        if (installReferrer != null) {
            if (actualTimestamp != null) ret.put("actualTimestamp", actualTimestamp.longValue());
            if (isCt != null) ret.put("isCt", isCt.intValue());
            if (provider != null) ret.put("provider", provider);
        }
        call.resolve(ret);
    }
}
