'use client'

// QR destination shared by both stores. Client-side routing also works in the native static export.

import { useNativePlatform } from '@/utils/native-platform'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import Loading from '@/components/Global/Loading'
import MigrationHero from '@/components/Migration/MigrationHero'
import {
    MIGRATION_SURFACES,
    STORE_NAME,
    STORE_URL,
    iosStoreUrlWithCampaign,
    type StoreKind,
} from '@/constants/migration.consts'
import { isLikelyWebview } from '@/components/Setup/Setup.utils'
import { buildAndroidIntentUrl, buildIosOpenPeanutUrl, currentCampaignToken } from '@/utils/in-app-handoff'
import { useDeviceType } from '@/hooks/useGetDeviceType'
import { isNativeBridge } from '@/utils/capacitor'
import { twMerge } from '@/utils/tw'
import {
    applyDeferredPayload,
    buildDeferredPayload,
    copyAndroidClipboardHandoff,
    MAX_PLAY_REFERRER_LENGTH,
    copyClipboardHandoff,
    parseDeferredPayload,
    playStoreUrlWithReferrer,
    registerWebDistinctId,
    trackDeferredHandoffCreated,
} from '@/utils/deferred-link'
import { storeForDevice, storeIcon, trackStoreClick } from '@/utils/migration.utils'
import { captureSignupAttribution, hasMarketingTouch } from '@/utils/signup-attribution'
import { stripAdClickIds } from '@/utils/ad-click-id-privacy'
import { parseMarketingQrHandoff } from '@/features/marketing-qr/contract'
import { marketingQrAnalyticsAllowed } from '@/features/marketing-qr/consent'
import { bootstrapTrackedLinkEntry } from '@/features/tracked-links/bootstrap'
import { isTrackedLinkEntry } from '@/features/tracked-links/eligibility'

// '/' sends no destination, so a new install opens to its normal first screen.
const AD_ENTRY_DEST = '/'

export default function SmartStoreRedirect() {
    const nativePlatform = useNativePlatform()

    const t = useTranslations('migration')
    const { deviceType } = useDeviceType()
    const router = useRouter()

    // Keep SSR and the first client render identical; device and URL context are browser-only.
    const [mounted, setMounted] = useState(false)
    const [payload, setPayload] = useState<string | null>(null)
    const [iosPayload, setIosPayload] = useState<string | null>(null)
    const [entryReady, setEntryReady] = useState(false)
    useEffect(() => {
        setMounted(true)
        const search = window.location.search
        // Only the installed app reads a retired creator link here: the proxy sends a browser to the invite page.
        if (isNativeBridge() && isTrackedLinkEntry(window.location)) {
            let disposed = false
            // The bootstrap is bounded by its own native-storage timeouts and never waits on the network.
            void bootstrapTrackedLinkEntry(new URLSearchParams(search))
                .catch(() => {})
                .then(() => {
                    if (!disposed) router.replace('/home')
                })
            return () => {
                disposed = true
            }
        }
        setEntryReady(true)
        const parsed = parseDeferredPayload(search)
        const marketing = parseMarketingQrHandoff(new URLSearchParams(search))
        if (marketing && !isNativeBridge()) {
            if (marketing.analyticsAllowed && marketingQrAnalyticsAllowed()) {
                try {
                    captureSignupAttribution()
                    const makePayload = (store: 'android' | 'ios') => {
                        const params = new URLSearchParams(
                            buildDeferredPayload(marketing.registration.continuation, undefined, store, {
                                includeInviteAndBadgeContext: false,
                            })
                        )
                        params.set('lang', marketing.registration.locale)
                        if (
                            store === 'android' &&
                            encodeURIComponent(params.toString()).length > MAX_PLAY_REFERRER_LENGTH
                        ) {
                            params.delete('lang')
                        }
                        return params.toString()
                    }
                    setPayload(makePayload('android'))
                    setIosPayload(makePayload('ios'))
                } catch {
                    // Registered QR links still offer the stores when a handoff cannot be built.
                }
            }
        } else if (parsed) {
            // The query is copied as given, so an ad click id would reach the store and push the referrer past its cap.
            setPayload(new URLSearchParams(stripAdClickIds(search)).toString())
        } else if (!isNativeBridge() && marketingQrAnalyticsAllowed() && hasMarketingTouch()) {
            // Without a hand-off, an ad campaign in utm_* never reaches the installed app.
            try {
                if (captureSignupAttribution()) {
                    setPayload(buildDeferredPayload(AD_ENTRY_DEST, undefined, 'android'))
                    setIosPayload(buildDeferredPayload(AD_ENTRY_DEST, undefined, 'ios'))
                }
            } catch {
                // The stores stay reachable without a hand-off.
            }
        }
        // A native-flavored web build can lack the bridge and still need the store page.
        if (!isNativeBridge()) return
        // Installed apps apply the QR/Universal Link context immediately, then open its destination.
        if (parsed) {
            const dest = applyDeferredPayload(parsed).dest
            registerWebDistinctId(parsed)
            router.replace(dest ?? '/home')
        } else {
            router.replace('/home')
        }
        return undefined
    }, [router])
    const inNativeApp = mounted && nativePlatform.isNativeBridge
    const inSocialBrowser = mounted && !inNativeApp && isLikelyWebview()

    const targetStore: StoreKind | null = mounted ? storeForDevice(deviceType) : null

    const storeHref = useCallback(
        (store: StoreKind) =>
            store === 'android'
                ? payload
                    ? playStoreUrlWithReferrer(payload)
                    : STORE_URL.android
                : iosStoreUrlWithCampaign(currentCampaignToken()),
        [payload]
    )

    const isRetiredTrackedEntry = mounted && isTrackedLinkEntry(window.location)

    const openAppHref =
        !inNativeApp && !isRetiredTrackedEntry && targetStore && (iosPayload || payload)
            ? targetStore === 'ios'
                ? buildIosOpenPeanutUrl(iosPayload ?? payload)
                : inSocialBrowser
                  ? buildAndroidIntentUrl(payload, typeof window !== 'undefined' ? window.location.href : undefined)
                  : null
            : null

    // Count the automatic redirect and any fallback taps as one handoff per visit.
    const handoffCounted = useRef(false)
    const countHandoff = useCallback((platform: StoreKind) => {
        if (isTrackedLinkEntry(window.location) && !marketingQrAnalyticsAllowed()) return
        if (handoffCounted.current) return
        handoffCounted.current = true
        trackDeferredHandoffCreated(platform)
    }, [])

    // Start the clipboard write inside the tap handler to preserve the browser's user gesture.
    const onStoreTap = (store: StoreKind) => {
        if (!isTrackedLinkEntry(window.location) || marketingQrAnalyticsAllowed())
            trackStoreClick(store, MIGRATION_SURFACES.SMART_LINK, !!payload)
        const handoff = store === 'ios' ? (iosPayload ?? payload) : payload
        if (!handoff) return
        if (store === 'android') {
            countHandoff('android')
            copyAndroidClipboardHandoff(handoff)
            return
        }
        void copyClipboardHandoff(handoff)
            .then(() => countHandoff('ios'))
            .catch(() => {})
    }

    const [redirecting, setRedirecting] = useState(false)
    useEffect(() => {
        if (!entryReady || inNativeApp || !targetStore) return
        // iOS payloads need a clipboard write on tap. In social in-app browsers with an acquisition
        // payload, keep explicit Open Peanut + Get Peanut actions instead of auto-bouncing to Play.
        if (payload && (targetStore === 'ios' || inSocialBrowser)) return
        if (payload && targetStore === 'android') countHandoff('android')
        setRedirecting(true)
        window.location.replace(storeHref(targetStore))
        // Restore clickable buttons if the store does not open.
        const fallback = setTimeout(() => setRedirecting(false), 4000)
        return () => clearTimeout(fallback)
    }, [entryReady, inNativeApp, inSocialBrowser, targetStore, payload, storeHref, countHandoff])

    if (inNativeApp) return <Loading variant="mascot" coverFullScreen />

    const stores: StoreKind[] = targetStore
        ? [targetStore, targetStore === 'ios' ? 'android' : 'ios']
        : ['ios', 'android']

    return (
        <div className="flex min-h-dvh w-full flex-col bg-white md:flex-row">
            <MigrationHero className="h-[50dvh] md:h-auto md:w-1/2" />
            <section className="flex flex-1 flex-col justify-between p-6 pb-[calc(1.5rem_+_var(--safe-bottom))] md:w-1/2 md:justify-center md:gap-10">
                <div className="mx-auto flex w-full max-w-md flex-col gap-3 md:text-center">
                    <h1 className="text-heading-m text-foreground-primary">{t('qr.title')}</h1>
                    {mounted && (
                        <p className="text-body-m text-foreground-secondary">
                            {redirecting ? t('smartLink.redirecting') : t('smartLink.pickStore')}
                        </p>
                    )}
                </div>
                <div className="mx-auto flex w-full max-w-md flex-col gap-4 md:max-w-xs">
                    {mounted && entryReady ? (
                        <>
                            {stores.map((s, i) => (
                                <Button
                                    key={s}
                                    variant={i === 0 ? 'primary' : 'secondary'}
                                    shadowSize="4"
                                    icon={redirecting ? undefined : storeIcon(s)}
                                    className={twMerge('w-full', redirecting && i > 0 && 'hidden')}
                                    loading={redirecting && i === 0}
                                    disabled={redirecting && i === 0}
                                    onClick={() => {
                                        onStoreTap(s)
                                        window.location.assign(storeHref(s))
                                    }}
                                >
                                    {STORE_NAME[s]}
                                </Button>
                            ))}
                            {openAppHref && !redirecting && (
                                <Button href={openAppHref} variant="secondary" shadowSize="4" className="w-full">
                                    {t('smartLink.openApp')}
                                </Button>
                            )}
                        </>
                    ) : (
                        <div className="flex justify-center py-2">
                            <Loading />
                        </div>
                    )}
                </div>
            </section>
        </div>
    )
}
