import { ClientProviders } from './ClientProviders'
import { type Viewport } from 'next'
import { Roboto_Flex } from 'next/font/google'
import localFont from 'next/font/local'
import Script from 'next/script'
import '../styles/globals.css'
import { PEANUT_API_URL, BASE_URL } from '@/constants/general.consts'
import { CHUNK_ERROR_RECOVERY_SCRIPT } from '@/utils/chunk-error-recovery'
import { NATIVE_APP_READY_SCRIPT } from '@/utils/native-app-ready'
import { isProductionDomain } from '@/constants/seo-route-policy'
import { type Metadata } from 'next'

const baseUrl = BASE_URL || 'https://peanut.me'
// Fail closed on the raw env (see isProductionDomain): BASE_URL deliberately
// falls back to production for links, but that fallback must not make an
// unset preview environment indexable.
const IS_PRODUCTION_DOMAIN = isProductionDomain(process.env.NEXT_PUBLIC_BASE_URL)

export const metadata: Metadata = {
    title: 'Peanut - Send, Spend & Cash Out Digital Dollars',
    description:
        'Peanut is a money app for people who cross borders — send and receive money globally, spend with the Peanut Card, cash in and out through local rails.',
    metadataBase: new URL(baseUrl),
    icons: { icon: '/favicon.ico' },
    keywords:
        'peer-to-peer payments, send money instantly, request money, fast global transfers, remittances, digital dollar transfers, Latin America, Argentina, Brazil, P2P payments, crypto payments, stablecoin, digital dollars',
    // Canonicals belong to leaf pages: a root canonical here would be inherited
    // by app routes and falsely cluster them with the homepage. Index/follow is
    // also the production default, so emit robots metadata only as a staging /
    // preview belt-and-suspenders guard.
    ...(IS_PRODUCTION_DOMAIN ? {} : { robots: { index: false, follow: false } }),
    openGraph: {
        type: 'website',
        title: 'Peanut - Send, Spend & Cash Out Digital Dollars',
        description:
            'Send and receive money instantly with Peanut - a fast, peer-to-peer payments app powered by digital dollars.',
        url: baseUrl,
        siteName: 'Peanut',
        images: [{ url: '/metadata-img.png', width: 1200, height: 630, alt: 'Peanut' }],
    },
    twitter: {
        card: 'summary_large_image',
        title: 'Peanut - Send, Spend & Cash Out Digital Dollars',
        description:
            'Send and receive money instantly with Peanut - a fast, peer-to-peer payments app powered by digital dollars.',
        images: ['/metadata-img.png'],
        creator: '@joinpeanut',
        site: '@joinpeanut',
    },
    applicationName: process.env.NODE_ENV === 'development' ? 'Peanut Dev' : 'Peanut',
}

// JSON-LD structured data — site-wide schemas (Organization, MobileApplication, WebSite)
// FAQPage schema moved to page.tsx (homepage) where it belongs
const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'Organization',
            '@id': `${baseUrl}/#organization`,
            name: 'Peanut',
            legalName: 'Squirrel Labs Ltd',
            alternateName: ['Peanut Protocol', 'Peanut Wallet', 'Peanut App'],
            disambiguatingDescription:
                'Self-custodial digital dollar money app for freelancers, remote workers, and travelers in Latin America — not affiliated with Peanut parenting app.',
            url: baseUrl,
            logo: {
                '@type': 'ImageObject',
                url: `${baseUrl}/icons/icon-512x512-maskable.png`,
                width: 512,
                height: 512,
            },
            sameAs: [
                'https://x.com/joinpeanut',
                'https://github.com/peanutprotocol',
                'https://www.linkedin.com/company/peanut-trade/',
                'https://apps.apple.com/us/app/id6786373552',
                'https://play.google.com/store/apps/details?id=me.peanut.wallet',
            ],
            knowsAbout: [
                'USDC',
                'Pix payments without CPF',
                'Mercado Pago QR without DNI',
                'ERC-4337 self-custodial wallets',
                'US ACH and SEPA virtual accounts',
                'Cross-border digital dollar payments',
            ],
            contactPoint: {
                '@type': 'ContactPoint',
                contactType: 'customer support',
                url: `${baseUrl}/support`,
                availableLanguage: ['en', 'es', 'pt', 'zh'],
            },
        },
        {
            '@type': 'MobileApplication',
            '@id': `${baseUrl}/#app`,
            name: 'Peanut',
            url: baseUrl,
            applicationCategory: 'FinanceApplication',
            operatingSystem: 'iOS 16.4+, Android 7.0+',
            downloadUrl: 'https://apps.apple.com/us/app/id6786373552',
            installUrl: 'https://play.google.com/store/apps/details?id=me.peanut.wallet',
            publisher: { '@id': `${baseUrl}/#organization` },
            offers: {
                '@type': 'Offer',
                price: '0',
                priceCurrency: 'USD',
            },
            featureList: [
                'US ACH and EUR SEPA virtual bank accounts',
                'Pix QR and key payments without a CPF',
                'Mercado Pago QR payments without a DNI',
                'ERC-4337 self-custodial passkey wallet',
                'Peanut Card virtual Visa',
            ],
            description:
                'Personal digital-dollar money app to receive USD and EUR from US and European bank accounts, pay Pix in Brazil without a CPF and Mercado Pago in Argentina without a DNI, and spend with the Peanut Card.',
        },
        {
            '@type': 'WebSite',
            '@id': `${baseUrl}/#website`,
            name: 'Peanut',
            url: baseUrl,
            publisher: { '@id': `${baseUrl}/#organization` },
        },
    ],
}

const roboto = Roboto_Flex({
    subsets: ['latin'],
    display: 'swap',
})

// google's latin subset of roboto flex leaves out → (U+2192), so the browser drew the fallback's long thin arrow
// ("Next: $250 spent → +$10", Konrad's review 8 Dec, TASK-25297). this face holds only that glyph, cut from the
// roboto flex ttf with fonttools (wght axis kept), and leads --font-roboto: its unicode-range sends every other
// character on to roboto flex. no fallback face, or the fallback would draw all text before roboto flex
const robotoFlexArrow = localFont({
    src: '../assets/fonts/roboto-flex-arrow.woff2',
    weight: '100 1000',
    display: 'swap',
    preload: false,
    adjustFontFallback: false,
    declarations: [{ prop: 'unicode-range', value: 'U+2192' }],
})

// preload: false on the decorative faces — next/font preloads every declared
// family at High priority, and these two render below the fold (2-3 call
// sites each) while competing with the hero image for bandwidth.
// The .woff2 files are latin + latin-ext subsets of the .ttf sources (built
// with fonttools; roboto-flex additionally instanced down to just the wght
// axis the CSS uses — the full 13-axis variable TTF was 1.6 MB, this is 53 KB).
// The OG image routes still read the .ttf files at runtime (satori needs TTF),
// so don't delete those.
// Knerd swaps in late on `/` (no preload), so the hero headline first paints in
// the fallback and stays readable meanwhile. adjustFontFallback: 'Arial' (the
// next/font default, spelled out so it is not switched off) emits a size-adjusted
// "knerd* Fallback" face: measured at the hero's 68px, GLOBALLY is 324 px wide in
// it against 320 px in Knerd, the same height, so the swap barely moves the
// headline. 'Times New Roman' is the only other choice next/font supports, and a
// serif is further from Knerd's block letters.
const knerdOutline = localFont({
    src: '../assets/fonts/knerd-outline.woff2',
    variable: '--font-knerd-outline',
    display: 'swap',
    preload: false,
    adjustFontFallback: 'Arial',
})

const knerdFilled = localFont({
    src: '../assets/fonts/knerd-filled.woff2',
    variable: '--font-knerd-filled',
    display: 'swap',
    preload: false,
    adjustFontFallback: 'Arial',
})

const robotoFlexBold = localFont({
    src: '../assets/fonts/roboto-flex-bold.woff2',
    variable: '--font-roboto-flex-bold',
    display: 'swap',
})

export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    maximumScale: 1,
    userScalable: false,
    colorScheme: 'light',
    viewportFit: 'cover',
    // Android Chrome applies this to the browser toolbar immediately.
    themeColor: '#FAF4F0',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
    // Extract API hostname for DNS prefetch/preconnect (DRY principle)
    const apiHostname = new URL(PEANUT_API_URL).origin

    return (
        <html
            lang="en"
            style={
                {
                    colorScheme: 'light',
                    '--font-roboto': `${robotoFlexArrow.style.fontFamily}, ${roboto.style.fontFamily}`,
                } as React.CSSProperties
            }
            data-theme="light"
            className={`${knerdOutline.variable} ${knerdFilled.variable} ${robotoFlexBold.variable}`}
        >
            <head>
                <meta name="color-scheme" content="light" />

                {/* JSON-LD structured data */}
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
                />

                {/* AI-readable product description (llms.txt spec) */}
                <link rel="alternate" type="text/markdown" title="LLMs.txt" href="/llms.txt" />

                {/* DNS prefetch for API */}
                <link rel="dns-prefetch" href={apiHostname} />
                <link rel="preconnect" href={apiHostname} crossOrigin="anonymous" />

                {/* OTA app-ready: MUST be a raw inline script and MUST come first — a bundle
                    applied while the app is backgrounded reloads into a process the OS then
                    freezes, and on resume every overdue chunk-load timer rejects at once, so
                    anything behind an import() never runs (see src/utils/native-app-ready.ts).
                    No-op off native: the bridge stub it calls only exists in the WebView. */}
                <script id="native-app-ready" dangerouslySetInnerHTML={{ __html: NATIVE_APP_READY_SCRIPT }} />

                {/* Chunk-load failure recovery: MUST be a raw inline script — error boundaries
                    are lazy chunks themselves and fail to load in the exact conditions that need
                    them, and even next/script beforeInteractive only queues into self.__next_s
                    for Next's bootstrap CHUNK to execute (see src/utils/chunk-error-recovery.ts) */}
                {process.env.NODE_ENV !== 'development' && (
                    <script
                        id="chunk-error-recovery"
                        dangerouslySetInnerHTML={{ __html: CHUNK_ERROR_RECOVERY_SCRIPT }}
                    />
                )}

                {/* Listen for updates early; register once the page has loaded and gone idle. */}
                {process.env.NODE_ENV !== 'development' && (
                    <Script id="sw-registration" strategy="beforeInteractive">
                        {`
                            /*
                             * Native builds before 2026-04 registered the web service worker
                             * inside the Capacitor WebView. Those registrations persist across
                             * app updates, while the native bundle has no sw.js to update them.
                             * Keep this idempotent eviction until that upgrade lineage expires.
                             */
                            if ('serviceWorker' in navigator && window.Capacitor) {
                                navigator.serviceWorker.getRegistrations()
                                    .then((regs) => regs.forEach((r) => r.unregister()))
                                    .catch(() => {});
                            }
                            if ('serviceWorker' in navigator && !window.Capacitor) {
                                /*
                                 * Register after load plus idle, so the worker's install
                                 * never competes with a first-time visitor's LCP or first
                                 * tap. Nothing awaits serviceWorker.ready or .controller,
                                 * and web push runs on OneSignal's own /onesignal/ worker,
                                 * so a later registration is safe on every route.
                                 */
                                const registerSW = async () => {
                                    try {
                                        const registration = await navigator.serviceWorker.register('/sw.js', {
                                            scope: '/',
                                            updateViaCache: 'none'
                                        });
                                        console.log('SW registered:', registration.scope);

                                        // Check for SW updates when user returns to app/tab.
                                        // Browser auto-checks can be delayed in background tabs.
                                        document.addEventListener('visibilitychange', () => {
                                            if (!document.hidden) {
                                                registration.update().catch((error) => {
                                                    console.warn('SW update failed:', error);
                                                });
                                            }
                                        });
                                    } catch (error) {
                                        // Online use can continue without the optional SW.
                                        // Keep a breadcrumb without creating an app-crash event.
                                        console.warn('SW registration failed:', error);
                                    }
                                };
                                window.addEventListener('load', () => {
                                    if ('requestIdleCallback' in window) {
                                        window.requestIdleCallback(registerSW, { timeout: 5000 });
                                    } else {
                                        setTimeout(registerSW, 2000);
                                    }
                                });

                                // Reload when new SW takes control (more reliable than statechange).
                                // Guards: (1) refreshing prevents double-reloads, (2) hadController
                                // skips first-ever install (no previous SW = initial registration, not
                                // an update — reloading on first visit would flash/reload for every new
                                // user and SEO crawler), (3) standalone mode avoids an Android
                                // PWA-to-Chrome bounce loop. Existing installs remain reachable
                                // until the native migration cutoff.
                                let refreshing = false;
                                const hadController = !!navigator.serviceWorker.controller;
                                navigator.serviceWorker.addEventListener('controllerchange', () => {
                                    if (refreshing || !hadController) return;
                                    const isStandalone = window.matchMedia('(display-mode: standalone)').matches
                                        || navigator.standalone === true;
                                    if (!isStandalone) {
                                        refreshing = true;
                                        window.location.reload();
                                    }
                                });
                            }
                        `}
                    </Script>
                )}

                {/* Note: Google Tag Manager (gtag.js) does not support version pinning.*/}
                {process.env.NODE_ENV !== 'development' &&
                    process.env.NEXT_PUBLIC_GA_KEY &&
                    process.env.NEXT_PUBLIC_CAPACITOR_BUILD !== 'true' &&
                    process.env.NEXT_PUBLIC_PERF_BARE !== 'true' && (
                        <>
                            {/* lazyOnload, not afterInteractive: Next emits a
                                <link rel="preload"> for afterInteractive scripts, which
                                put 186 KB of gtag.js at High priority ahead of the LCP
                                image. Loading it after `load` keeps the pageview and
                                every downstream event, just off the critical path. */}
                            <Script
                                src={`https://www.googletagmanager.com/gtag/js?id=${process.env.NEXT_PUBLIC_GA_KEY}`}
                                strategy="lazyOnload"
                                crossOrigin="anonymous"
                            />
                            <Script id="google-analytics" strategy="lazyOnload">
                                {`
                                window.dataLayer = window.dataLayer || [];
                                function gtag(){dataLayer.push(arguments);}
                                gtag('js', new Date());
                                gtag('config', '${process.env.NEXT_PUBLIC_GA_KEY}');
                            `}
                            </Script>
                        </>
                    )}
            </head>
            {/* font variable classes live on <html>: @theme vars like --font-sans
                substitute var(--font-roboto) at :root, so the next/font vars must
                be defined there — on <body> the :root substitution fails and every
                font-sans consumer falls back to the system font */}
            <body className="chakra-ui-light font-sans">
                <ClientProviders>{children}</ClientProviders>
            </body>
        </html>
    )
}
