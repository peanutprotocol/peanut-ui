import type { CapacitorConfig } from '@capacitor/cli'
import { readFileSync } from 'fs'
import { resolve } from 'path'

// capacitor CLI doesn't load .env files — read .env.production.local manually
// so CapacitorPasskey origin/domains match the rpId used in the app code.
try {
    const envFile = readFileSync(resolve(__dirname, '.env.production.local'), 'utf-8')
    for (const line of envFile.split('\n')) {
        const match = line.match(/^([^#=]+)=(.*)$/)
        if (match && !process.env[match[1].trim()]) {
            process.env[match[1].trim()] = match[2].trim()
        }
    }
} catch {}

// Builds for testing (any branch but main) take OTAs only from their branch's
// own channel, signed with the test key: a production binary refuses a test
// bundle, and a test binary never sees a production one (Slava, 2026-10-26).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildBranch, isTestBuild, testOtaChannel } = require('./scripts/build-branch.cjs')
const branch: string = buildBranch()
const testBuild: boolean = isTestBuild(branch)
// The private half lives on the machines that build test APKs (scripts/test-ota.mjs), never in CI or git.
const TEST_OTA_PUBLIC_KEY =
    '-----BEGIN RSA PUBLIC KEY-----\nMIIBCgKCAQEAqcq6erletc6QblH5Z84PUCkuXdm3gQWfbkiuAEzs5wO65btL6mxK\nUOqytG7eUK+ZBR/9z/JnTMG87CRyX/Wcaxc6aSHsuWx05oUrBtSg7h+XDj4pfdUr\nx2CJdaEKroyp2iWKHSGRceSBh4pdUWzg/p3EDXmwBIM+0Btdbw2R1b+FHFoWRdtZ\n7vPn73ofUNAFyGnf3vXw4Ypx+lBVK2dw1jQV7nPLR4/QsP0HcKd5um/RaJPxYMiS\n4EJkKDhw9X84GhAMYj0uC4B+CEapiAcXOf9xt+fhf1FQ+3MHA36nUM1cIGl4qeU+\nAj9d1eLGUHQTtIDHQqlylpIAvPjcbsdf1QIDAQAB\n-----END RSA PUBLIC KEY-----\n'

const config: CapacitorConfig = {
    appId: 'me.peanut.wallet',
    appName: 'Peanut',
    webDir: 'out',
    // no server.url — static export loads from local out/ directory
    // matches the app shell background so there's no white flash between the
    // splash screen tearing down and the first web paint
    backgroundColor: '#FFFFFF',
    android: {
        allowMixedContent: false,
        // WEBVIEW_DEBUG=true re-enables chrome://inspect on a release build for on-device profiling
        webContentsDebuggingEnabled: process.env.WEBVIEW_DEBUG === 'true' || process.env.NODE_ENV !== 'production',
    },
    ios: {
        // Every plugin but AppsFlyer, which is Android only for now (no ATT prompt, no App Store
        // privacy label change). A new iOS plugin must be added here or `cap sync ios` drops it.
        includePlugins: [
            '@capacitor/app',
            '@capacitor/app-launcher',
            '@capacitor/browser',
            '@capacitor/camera',
            '@capacitor/clipboard',
            '@capacitor/device',
            '@capacitor/filesystem',
            '@capacitor/haptics',
            '@capacitor/keyboard',
            '@capacitor/preferences',
            '@capacitor/share',
            '@capacitor/splash-screen',
            '@capacitor/status-bar',
            '@capgo/capacitor-crisp',
            '@capgo/capacitor-in-app-review',
            '@capgo/capacitor-native-biometric',
            '@capgo/capacitor-passkey',
            '@capgo/capacitor-updater',
            '@onesignal/capacitor-plugin',
            '@sumsub/cordova-idensic-mobile-sdk-plugin',
            'capacitor-native-settings',
        ],
    },
    plugins: {
        // The app paints a light status-bar safe zone even when the device uses
        // dark mode. Configure the native plugin before the web bundle starts so
        // icons are dark during launch and on routes that have not mounted yet.
        StatusBar: {
            style: 'LIGHT', // Capacitor LIGHT = dark foreground icons
            backgroundColor: '#FAF4F0',
            overlaysWebView: false,
        },
        CapacitorUpdater: {
            // autoUpdate:false → the plugin no longer polls getLatest on every
            // foreground, which was hammering Capgo's cloud rate limit (429s in
            // Sentry). initCapgoUpdater() does one guarded check per launch instead.
            autoUpdate: false,
            /*
             * The budget for a reloaded bundle to call notifyAppReady() before
             * the plugin rolls it back. 15 s was not a boot-speed allowance: an
             * apply from appMovedToBackground() starts the clock while the app
             * is going away, and the clock keeps running while the OS has the
             * process frozen, so an SM-A505G on Android 11 missed it by 6 ms
             * (PEANUT-UI-SVE). Android silently floors this at 30 s for a
             * pending bundle; iOS applies it as written, which made iOS the
             * tighter of the two. Binary change — takes effect on the next
             * store release, not via OTA.
             */
            appReadyTimeout: 120000,
            /*
             * Stats OFF. From 8.46.0 the plugin injects a document-start script
             * that forwards every window error, unhandled rejection, CSP
             * violation and failed resource to this endpoint — message, stack,
             * source and location.href — keyed to its persistent device id, and
             * autoUpdate:false does not gate it. In a wallet those strings carry
             * claim hashes, API paths and error bodies, and none of it would pass
             * through the redaction sentry.utils.ts applies to our own events.
             * An empty url makes sendStats return before it builds a payload
             * (verified in both native implementations), so nothing leaves the
             * device. Cost: Capgo's dashboard adoption counters go dark — point
             * this at a first-party endpoint if we want them back.
             */
            statsUrl: '',
            responseTimeout: 30,
            autoDeleteFailed: true,
            autoDeletePrevious: true,
            // E2E signing: bundles are encrypted/signed with the private key
            // (.capgo_key_v2, CI secret only) and verified on-device with this
            // public key, so only we can ship an OTA the app will accept.
            ...(testBuild && { defaultChannel: testOtaChannel(branch) }),
            publicKey: testBuild
                ? TEST_OTA_PUBLIC_KEY
                : '-----BEGIN RSA PUBLIC KEY-----\nMIIBCgKCAQEAr0HzEca/1vuvWcJ8/xYB6tx0j4uJMzw/kT34GnjyMlRmLLUIO9sj\nroXaUGaNoqlOCx73b7Qgp10TLPOAVxmoHV9ZJ4BS9cMCl5mvzB4qIdl6FZLcl3g5\nk5Nkj4w22nskqbBqL7eqMXpk4DD9oWRclnaZC/lCpok1n2AWy4EMZrshemBQ6iXr\ncppo+WByPbqmh/GbHvJyRvkx4Rgt2LSBJBI3laP3eEDkujCq1ZH9qgcIE4MXO5xq\n7c6LsLjN5wkQiNPSPI81zAbqBThhqodKzwav0FwIE1pyiJeGk1nV5Ji5kUgpFNwY\nY78iDVq4OP2jPfWO4jXnnJtnGN7aeKDMEQIDAQAB\n-----END RSA PUBLIC KEY-----\n',
        },
        // CapacitorHttp OFF: its Android GET proxy (_capacitor_http_interceptor_)
        // stalls under load, timing out every in-flight request (PEANUT-UI-R44).
        // Requests go direct from the webview — CORS allows https://localhost and
        // capacitor://, and auth rides the Authorization header from native
        // Preferences (src/utils/auth-token.ts) instead of the plugin's cookie jar.
        CapacitorHttp: {
            enabled: false,
        },
        CapacitorPasskey: {
            // shim patches navigator.credentials.create/get so browser WebAuthn code works natively.
            // origin must match the rpId used for passkey registration.
            // runtime override in peanut.config.tsx reads NEXT_PUBLIC_NATIVE_RP_ID for the actual value.
            autoShim: true,
            origin: `https://${process.env.NEXT_PUBLIC_NATIVE_RP_ID || 'peanut.me'}`,
            domains: [process.env.NEXT_PUBLIC_NATIVE_RP_ID || 'peanut.me'],
        },
        Keyboard: {
            // resize the webview when the soft keyboard shows so inputs aren't hidden.
            resize: 'native',
        },
        SplashScreen: {
            /*
             * The plugin's 500ms auto-hide exposed the login screen before the
             * session had hydrated (logged-in cold starts flashed /setup).
             * useSplashGate (ClientProviders) owns hide() with its own hard
             * timeout, and CapacitorUpdater.appReadyTimeout recovers a bundle
             * that never boots — the splash can't wedge. Binary change: takes
             * effect on the next store release, not via OTA.
             */
            launchAutoHide: false,
            /*
             * 0 disables the plugin's fade-out, which is what stops it calling
             * setOnExitAnimationListener. That listener makes Android hand the
             * system starting window over to our process, and a background/
             * resume mid-launch leaves the handoff with a released leash —
             * SurfaceControl.Transaction.hide(null) crashes the app on the next
             * frame (PEANUT-UI-SVN). Without it the system tears its own splash
             * down. Android-only key; iOS ignores it.
             */
            launchFadeOutDuration: 0,
        },
    },
}

export default config
