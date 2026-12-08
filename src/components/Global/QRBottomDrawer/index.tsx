import Divider from '@/components/0_Bruddle/Divider'
import QRCodeWrapper from '@/components/Global/QRCodeWrapper'
import ShareButton from '@/components/Global/ShareButton'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS, SHARE_CHANNELS, type ReferralSource } from '@/constants/analytics.consts'
import { captureShareEvent } from '@/utils/share-events.utils'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Drawer, DrawerContent, DrawerTitle } from '../Drawer'
import { QR_DRAWER_EXPANDED_PX, QR_DRAWER_PEEK_PX } from '@/constants/qr-drawer.consts'

interface QRBottomDrawerProps {
    url: string
    title: string
    text: string
    buttonText: string
    className?: string
    /** the drawer shows the user's own pay link, which credits them when a guest pays */
    source: ReferralSource
    /** opens at the full snap; the dev surface uses it to show the share button, which a capture cannot drag up to */
    initiallyExpanded?: boolean
}

/*
 * Fractional snap points made the collapsed height depend on the viewport AND
 * the locale: vaul applies `windowHeight - snap * windowHeight` to a
 * content-sized drawer, so the visible peek came out as
 * `contentHeight - 0.25 * windowHeight` — 212px on a 932px screen in English,
 * 309px on a 640px screen in pt-BR, whose "let others scan this" line wraps to
 * two. A px snap on a viewport-height drawer is the same number everywhere.
 *
 * Only the COLLAPSED point has to be deterministic — it is what the paste
 * actions are anchored to. The expanded point is sized to the content so the
 * sheet still reads as a panel; it is safe to keep it that small because the
 * scroll area below is capped to the same window, so a longer translation or a
 * larger font-size setting scrolls instead of being clipped.
 *
 * module scope: a new array each render makes vaul's snap-sync effect refire
 * and re-apply the transform transition on every parent re-render
 */
const snapPoints = [`${QR_DRAWER_PEEK_PX}px`, `${QR_DRAWER_EXPANDED_PX}px`]

const QRBottomDrawer = ({
    url,
    title,
    text,
    buttonText,
    className,
    source,
    initiallyExpanded = false,
}: QRBottomDrawerProps) => {
    const t = useTranslations('global')
    const tCommon = useTranslations('common')
    const [activeSnapPoint, setActiveSnapPoint] = useState<number | string | null>(
        snapPoints[initiallyExpanded ? 1 : 0]
    )

    // the drawer opens with its qr showing; once per mount
    const shownTracked = useRef(false)
    useEffect(() => {
        if (shownTracked.current) return
        shownTracked.current = true
        posthog.capture(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
            source,
            link_type: 'payment_link',
            channel: SHARE_CHANNELS.QR_SHOWN,
        })
    }, [source])

    const handleSnapPointChange = (snapPoint: number | string | null) => {
        setActiveSnapPoint(snapPoint)
    }

    // Whether the scroll area actually overflows. At default font sizes the
    // content fits the expanded window, so the wrapper can stay touch-none at
    // BOTH snaps — a downward drag then always belongs to vaul and the drawer
    // collapses in one gesture. Only when content really overflows (font
    // scaling, long locale) does the wrapper give panning back to the browser.
    const scrollAreaRef = useRef<HTMLDivElement | null>(null)
    const [scrollable, setScrollable] = useState(false)
    useEffect(() => {
        const el = scrollAreaRef.current
        if (!el || typeof ResizeObserver === 'undefined') return
        const measure = () => setScrollable(el.scrollHeight > el.clientHeight + 1)
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(el)
        return () => observer.disconnect()
    }, [])

    return (
        <>
            <Drawer
                open={true}
                snapPoints={snapPoints}
                activeSnapPoint={activeSnapPoint}
                setActiveSnapPoint={handleSnapPointChange}
                modal={false}
                // drag-down at the first snap point otherwise calls vaul's closeDrawer().
                // that collides with the forced open={true}: close/reopen flicker, then a
                // 500ms window where vaul ignores all drags. with dismissible={false} vaul
                // ignores drag-down at the collapsed snap — the drawer does not move.
                // vaul 1.1.2 note: releasing that drag hits a benign out-of-bounds snap
                // index inside vaul. re-test that path on a vaul upgrade.
                dismissible={false}
            >
                {/* modal={false} turns off vaul's scroll prevention. without touch-none the
                    browser claims a swipe as a scroll, fires pointercancel, and the drawer
                    needs two swipes. the touch-action walk stops at the shared overflow-auto
                    wrapper (even when nothing overflows), so the outer class only covers the
                    drag handle area. content touches need the wrapper's own copy — applied
                    while collapsed and, at full snap, whenever the content does not really
                    overflow (the measured `scrollable` above), so the drawer collapses in
                    one drag. overscroll-contain keeps pull-to-refresh from stealing the
                    gesture in the overflowing case. */}
                {/* mt-0 + full height (twMerge drops the wrapper's mt-24): vaul resolves a
                    snap point as `window.innerHeight - snapPoint`, so the drawer has to be
                    exactly innerHeight tall for a px snap to equal the visible height.
                    It must be dvh, NOT h-full: a percentage height on a fixed element
                    resolves against the initial containing block, which on a mobile browser
                    with a retractable toolbar is the LARGE viewport — taller than
                    innerHeight — and the peek would grow by the toolbar's height, putting
                    the drawer back over the paste link. dvh tracks innerHeight. h-screen
                    (100vh) is the fallback for iOS 15.0–15.3 WebViews, which predate dvh —
                    without a valid height the drawer translates entirely off-screen. Inside
                    a WebView there is no retractable toolbar, so there vh == dvh exactly.

                    The scroll area is capped to the expanded window instead of the shared
                    80vh: 3.3125rem is the drag-handle block above it (p-4 top + the handle's
                    mt-2/mb-6), and being rem-based it grows with the reader's font size, so
                    the scroll region lands on the bottom of the viewport at any setting.
                    Without this, content taller than the window is simply cut off — the
                    80vh cap is never reached, so nothing scrolls. QR_DRAWER_EXPANDED_PX
                    reaches the cap through a CSS variable because Tailwind only emits an
                    arbitrary value it can read literally in the source. */}
                <DrawerContent
                    className={`mt-0 h-screen touch-none py-4 supports-[height:100dvh]:h-dvh ${className || ''}`}
                    style={{ '--qr-drawer-expanded': `${QR_DRAWER_EXPANDED_PX}px` } as CSSProperties}
                    scrollAreaRef={scrollAreaRef}
                    scrollAreaClassName={`overscroll-contain max-h-[calc(var(--qr-drawer-expanded)-3.3125rem)] ${activeSnapPoint === snapPoints[0] || !scrollable ? 'touch-none' : ''}`}
                >
                    <DrawerTitle data-testid="qr-drawer-title" className="space-y-2 mb-3">
                        <h2 className="text-heading-card">{title}</h2>
                    </DrawerTitle>
                    {/* the scroll wrapper's default px-4 covers the button
                        shadow's right edge now; pb-1 still covers the 4px
                        bottom offset */}
                    <div className="pb-1">
                        <QRCodeWrapper url={url} />
                        <div className="mx-auto mt-4 w-full p-2 text-center text-body-m">{text}</div>
                        <Divider text={tCommon('or')} />
                        <ShareButton
                            url={url}
                            title={t('qrBottomDrawer.shareTitle')}
                            onSuccess={(channel) =>
                                captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, {
                                    source,
                                    link_type: 'payment_link',
                                    channel,
                                })
                            }
                        >
                            {buttonText}
                        </ShareButton>
                    </div>
                </DrawerContent>
            </Drawer>
        </>
    )
}

export default QRBottomDrawer
