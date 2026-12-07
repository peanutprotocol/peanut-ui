package me.peanut.wallet;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import io.sentry.Sentry;
import io.sentry.SentryLevel;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;

public class MainActivity extends BridgeActivity {
    private static final String RENDERER_RECOVERY_AT = "peanut.rendererRecoveryAt";
    private static final String RENDERER_RECOVERY_INTENT = "peanut.rendererRecoveryIntent";
    private RendererRecovery rendererRecovery;
    private WebViewRepaint webViewRepaint;

    private void useDarkSystemBarIcons() {
        WindowInsetsControllerCompat bars =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(true);
        // Below Android 15 the navigation bar is the theme's dark one, which needs light icons.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM)
            bars.setAppearanceLightNavigationBars(true);
    }

    @Override
    public void onResume() {
        super.onResume();
        // Native SDK screens can change system-bar appearance. Restore dark
        // icons when our light WebView window returns to the foreground.
        useDarkSystemBarIcons();
        rendererRecovery.onResume();
        webViewRepaint.onResume(hasWindowFocus());
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (webViewRepaint != null) webViewRepaint.onWindowFocusChanged(hasFocus);
    }

    private void repaintWebView() {
        // RendererRecovery owns dead bridges. A live page needs a new draw,
        // not a reload: preserve its route, form state and in-flight flows.
        if (bridge == null || rendererRecovery.isPending() || !webViewRepaint.isActive()) return;
        WebView view = bridge.getWebView();
        Sentry.addBreadcrumb("Live WebView repaint requested after window focus", "webview.lifecycle");
        view.onResume();
        view.requestLayout();
        view.postInvalidateOnAnimation();
        // The first visible frame may be Android's saved task surface. Ask
        // for another draw once Chromium has made the current DOM drawable.
        view.postVisualStateCallback(0, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long requestId) {
                if (bridge == null || bridge.getWebView() != view || rendererRecovery.isPending()
                        || !webViewRepaint.isActive()) return;
                Sentry.addBreadcrumb("Live WebView visual state ready", "webview.lifecycle");
                view.postInvalidateOnAnimation();
            }
        });
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // uiMode is handled in-place by this Activity. Android can replace the
        // status-bar appearance when the device theme changes, so restore it
        // after Capacitor has handled the new configuration.
        useDarkSystemBarIcons();
    }

    @Override
    public void onPause() {
        webViewRepaint.onPause();
        rendererRecovery.onPause();
        super.onPause();
    }

    @Override
    public void onDestroy() {
        webViewRepaint.onDestroy();
        rendererRecovery.onDestroy();
        super.onDestroy();
    }

    @Override
    public void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putLong(RENDERER_RECOVERY_AT, rendererRecovery.getLastRecoveryAt());
        // Activity recreation can restore the framework's original launch
        // Intent rather than the one assigned with setIntent(). Carry ours
        // explicitly so a consumed link stays consumed across the rebuild.
        if (rendererRecovery.isPending()) outState.putParcelable(RENDERER_RECOVERY_INTENT, getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        // A new deep link received while waiting to rebuild must reach the new
        // bridge. Ordinary resumes must not replay the original launch link.
        if (rendererRecovery.isPending()) setIntent(intent);
        super.onNewIntent(intent);
    }

    private boolean recoverRenderer(WebView view, RenderProcessGoneDetail detail) {
        final boolean foreground = rendererRecovery.isForeground();
        final boolean didCrash = detail.didCrash();
        final boolean recoverable = rendererRecovery.onRendererGone(SystemClock.elapsedRealtime());
        if (bridge == null) return recoverable;
        final boolean backgroundReclamation = RendererLoss.isBackgroundReclamation(didCrash, foreground);
        // Android routinely reclaims a background WebView under memory
        // pressure. Recovery waits for resume; keep the diagnostic, but report
        // genuine crashes and foreground losses at error severity.
        Sentry.captureMessage(
                backgroundReclamation ? "Android WebView renderer reclaimed in background"
                        : "Android WebView renderer " + (didCrash ? "crashed" : "was killed"),
                backgroundReclamation && recoverable ? SentryLevel.INFO : SentryLevel.ERROR,
                scope -> {
                    scope.setTag("renderer.did_crash", Boolean.toString(didCrash));
                    scope.setTag("renderer.foreground", Boolean.toString(foreground));
                    scope.setTag("renderer.recovery_scheduled", Boolean.toString(recoverable));
                    scope.setExtra("renderer.priority_at_exit", Integer.toString(detail.rendererPriorityAtExit()));
                });
        if (!recoverable) return false;

        // The dead WebView cannot be reloaded. Tear down its plugins and detach
        // it, then let a fresh Activity build a fresh Capacitor bridge. Clearing
        // bridge first prevents resume/detach callbacks from using it again.
        Bridge deadBridge = bridge;
        bridge = null;
        setIntent(new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER));
        if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
        try {
            deadBridge.onDestroy();
        } finally {
            view.destroy();
        }
        return true;
    }

    /*
     * PushProvisioningPlugin compiles only when the MeaWallet Nexus credentials
     * were present at build time (src/meawallet/java, see app/build.gradle), so
     * both the registration and the Google Pay activity-result forward go
     * through reflection — a build without the SDK must run exactly as before.
     */
    private void registerPushProvisioningPlugin() {
        try {
            registerPlugin(Class.forName("me.peanut.wallet.PushProvisioningPlugin")
                    .asSubclass(com.getcapacitor.Plugin.class));
        } catch (Exception ignored) {}
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        try {
            Object handled = Class.forName("me.peanut.wallet.PushProvisioningPlugin")
                    .getMethod("handleGooglePayActivityResult", int.class, int.class, Intent.class, android.app.Activity.class)
                    .invoke(null, requestCode, resultCode, data, this);
            if (Boolean.TRUE.equals(handled)) return;
        } catch (Exception ignored) {}
        super.onActivityResult(requestCode, resultCode, data);
    }

    private void maybeSentryTestCrash() {
        if (getIntent() == null || !getIntent().getBooleanExtra("sentry_test_crash", false)) return;
        if (getReferrer() != null) return; // app-to-app starts always carry a referrer; adb doesn't
        boolean adbOn = Settings.Global.getInt(getContentResolver(), Settings.Global.ADB_ENABLED, 0) == 1
                || Settings.Global.getInt(getContentResolver(), "adb_wifi_enabled", 0) == 1;
        if (!adbOn) return;
        android.content.SharedPreferences prefs = getSharedPreferences("sentry_test_crash", MODE_PRIVATE);
        if (prefs.getBoolean("fired", false)) return; // one-shot: a redelivered intent can't crash-loop
        prefs.edit().putBoolean("fired", true).commit(); // sync commit — must persist before we die
        throw new RuntimeException("sentry native test crash (deliberate, adb-triggered)");
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        if (savedInstanceState != null) {
            Intent recoveryIntent = savedInstanceState.getParcelable(RENDERER_RECOVERY_INTENT);
            if (recoveryIntent != null) setIntent(recoveryIntent);
        }
        Handler mainHandler = new Handler(Looper.getMainLooper());
        webViewRepaint = new WebViewRepaint(
                task -> getWindow().getDecorView().postOnAnimation(task),
                this::repaintWebView);
        rendererRecovery = new RendererRecovery(
                savedInstanceState == null ? -1 : savedInstanceState.getLong(RENDERER_RECOVERY_AT, -1),
                task -> mainHandler.post(task),
                () -> {
                    if (!isFinishing() && !isDestroyed()) recreate();
                });
        // app-local plugin, not auto-discovered — must register before super.onCreate
        registerPlugin(InstallReferrerPlugin.class);
        registerPlugin(ClipboardDetectPlugin.class);
        registerPlugin(StoreCountryPlugin.class);
        registerPlugin(PasskeyAvailabilityPlugin.class);
        registerPlugin(ReceiptSharePlugin.class);
        registerPushProvisioningPlugin();
        super.onCreate(savedInstanceState);
        // After Sentry's manifest auto-init, so the guard runs before Sentry's crash handler.
        SumsubCrashGuard.install(getApplication());
        /*
         * Edge to edge (Android 15+), the OS lays a grey scrim over the page
         * under 3-button navigation, so a white screen ended in a grey band.
         * The page paints that inset itself (AppShell); the icons stay dark.
         */
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM)
            getWindow().setNavigationBarContrastEnforced(false);

        /*
         * Sentry reconciliation hook (TASK-20964): deliberately crash the native
         * process to verify crash capture + crash-free-session accounting end to
         * end on a real device. Cold start only (singleTask routes a running app
         * through onNewIntent, where the extra is dropped) — so force-stop first:
         *   adb shell am force-stop me.peanut.wallet
         *   adb shell am start -n me.peanut.wallet/.MainActivity --ez sentry_test_crash true
         * One-shot per install (clear app data or reinstall to re-arm). Three
         * independent gates keep this adb-only: the extra, a null referrer (an
         * app-to-app start always carries android-app://<caller>; only a shell
         * launch is referrer-less), and developer adb actually enabled (usb or
         * wireless) — so a third-party app can't crash the wallet on a normal
         * user's phone, and a recents relaunch redelivering the stored intent
         * can't crash-loop.
         */
        maybeSentryTestCrash();
        AnrExitReporter.reportLatest(this);

        Bridge bridge = this.getBridge();
        if (bridge != null) {
            WebView webView = bridge.getWebView();

            /*
             * Extends BridgeWebViewClient instead of wrapping it in a plain
             * WebViewClient: the wrapper forwarded only shouldInterceptRequest and
             * shouldOverrideUrlLoading, silently dropping the other six callbacks —
             * including the onPageStarted/Finished notifications Capacitor
             * plugins rely on. Renderer loss needs explicit recovery below:
             * Capacitor forwards it to listeners but does not rebuild the view.
             */
            webView.setWebViewClient(new BridgeWebViewClient(bridge) {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    // Preserve plugin diagnostics, but do not mistake a listener
                    // return value for rebuilding our Activity and dead bridge.
                    super.onRenderProcessGone(view, detail);
                    return recoverRenderer(view, detail);
                }

                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    WebResourceResponse response = super.shouldInterceptRequest(view, request);

                    if (response == null && "GET".equals(request.getMethod()) && isAppHost(request)) {
                        String path = request.getUrl().getPath();
                        if (path != null && !path.contains(".") && !path.startsWith("/_next/") && !path.startsWith("/_capacitor_")) {
                            response = findPageHtml(view, path);
                        }
                    }

                    return response;
                }

                /*
                 * The SPA fallback must only answer for the app's own origin.
                 * Without this gate every cross-origin GET with a dotless path —
                 * ipfs.io/ipfs/<CID> chain icons, any extensionless API URL —
                 * got index.html back as text/html, which is why Base, Mantle
                 * and Avalanche logos rendered as letter avatars natively.
                 */
                private boolean isAppHost(WebResourceRequest request) {
                    String host = request.getUrl().getHost();
                    if (host == null) return false;
                    Bridge activeBridge = getBridge();
                    String appHost = activeBridge != null ? activeBridge.getConfig().getHostname() : "localhost";
                    return host.equalsIgnoreCase(appHost);
                }

                /**
                 * finds the correct pre-rendered HTML for a given path.
                 *
                 * tries in order:
                 * 1. exact path (e.g., /home → public/home/index.html)
                 * 2. placeholder paths — replaces each segment with "_" from right to left
                 *    (e.g., /send/kushagra → public/send/_/index.html)
                 *    this matches our static export's placeholder pages for dynamic routes.
                 * 3. root index.html as last resort
                 */
                private WebResourceResponse findPageHtml(WebView view, String path) {
                    // 1. try exact path
                    try {
                        String cleanPath = path.endsWith("/") ? path : path + "/";
                        InputStream is = openAppContent(view, cleanPath);
                        return new WebResourceResponse("text/html", "UTF-8", is);
                    } catch (Exception ignored) {}

                    // 2. try replacing segments with "_" (placeholder for dynamic routes)
                    String[] segments = path.split("/");
                    if (segments.length > 1) {
                        for (int i = segments.length - 1; i >= 1; i--) {
                            String original = segments[i];
                            if (original.isEmpty()) continue;
                            segments[i] = "_";
                            String tryPath = String.join("/", segments);
                            if (!tryPath.endsWith("/")) tryPath += "/";
                            try {
                                InputStream is = openAppContent(view, tryPath);
                                return new WebResourceResponse("text/html", "UTF-8", is);
                            } catch (Exception ignored) {
                                segments[i] = original;
                            }
                        }
                    }

                    // 3. try progressively shorter parent paths
                    // e.g. /send/kushagra → try /send/index.html
                    // this serves the static parent page for dynamic sub-paths
                    String parentPath = path;
                    while (parentPath.contains("/")) {
                        parentPath = parentPath.substring(0, parentPath.lastIndexOf("/"));
                        if (parentPath.isEmpty()) break;
                        try {
                            InputStream is = openAppContent(view, parentPath + "/");
                            return new WebResourceResponse("text/html", "UTF-8", is);
                        } catch (Exception ignored) {}
                    }

                    // 4. root fallback
                    try {
                        InputStream is = openAppContent(view, "/");
                        return new WebResourceResponse("text/html", "UTF-8", is);
                    } catch (Exception ignored) {}

                    return null;
                }

                /**
                 * Opens the index.html for a directory-style path ("/setup/"),
                 * honoring an active OTA bundle. When CapacitorUpdater has
                 * pointed the server base path at an on-disk bundle, HTML must
                 * come from that bundle — the APK's assets are a stale export
                 * whose chunk references no longer exist, and serving them
                 * bricks navigation (stuck splash loop after logout). Only when
                 * no bundle is active (base path isn't a directory) do we read
                 * the bundled assets.
                 */
                private InputStream openAppContent(WebView view, String cleanPath) throws Exception {
                    String rel = (cleanPath.startsWith("/") ? cleanPath.substring(1) : cleanPath) + "index.html";
                    Bridge activeBridge = getBridge();
                    String basePath = activeBridge != null ? activeBridge.getServerBasePath() : null;
                    if (basePath != null && !basePath.isEmpty()) {
                        File base = new File(basePath);
                        if (base.isDirectory()) {
                            return new FileInputStream(new File(base, rel));
                        }
                    }
                    return view.getContext().getAssets().open("public/" + rel);
                }
            });
        }
    }
}
