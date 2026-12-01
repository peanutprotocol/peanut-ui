'use client'

// TASK-25445 field test: which store link opens from inside the Instagram and
// TikTok in-app browsers. Each button is one approach; the log records the tap,
// any thrown error (Instagram Android's "Java object is gone"), and whether the
// page was hidden afterwards, which is the sign that the store or browser opened.
// The log lives in localStorage so it survives a same-tab navigation and return.
import { useEffect, useState, type MouseEvent } from 'react'
import { IOS_APP_STORE_ID, MIGRATION_SURFACES } from '@/constants/migration.consts'
import { useGuestStoreHandoff } from '@/hooks/useGuestStoreHandoff'
import { useDeviceType } from '@/hooks/useGetDeviceType'
import { isLikelyWebview } from '@/components/Setup/Setup.utils'

const LOG_KEY = 'ig-store-test-log'
const ANDROID_PACKAGE = 'me.peanut.wallet'
const PLAY_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`
const APPLE_URL = `https://apps.apple.com/app/id${IOS_APP_STORE_ID}`

function readLog(): string[] {
    try {
        return JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]') as string[]
    } catch {
        return []
    }
}

function log(line: string) {
    const stamp = new Date().toISOString().slice(11, 23)
    const next = [...readLog(), `${stamp} ${line}`].slice(-200)
    localStorage.setItem(LOG_KEY, JSON.stringify(next))
    window.dispatchEvent(new Event('ig-store-test-log'))
}

interface Approach {
    label: string
    href?: string
    target?: '_blank'
    onClick?: () => void
}

export default function InstagramStoreTestPage() {
    const [lines, setLines] = useState<string[]>([])
    const [env, setEnv] = useState<Record<string, string>>({})
    const { deviceType } = useDeviceType()
    const { interceptGuestCta, storeHandoffModal } = useGuestStoreHandoff({ surface: MIGRATION_SURFACES.GUEST_FLOW })

    useEffect(() => {
        const ua = navigator.userAgent
        setEnv({
            userAgent: ua,
            instagram: String(/Instagram/i.test(ua)),
            tiktok: String(/TikTok|musical_ly|BytedanceWebview/i.test(ua)),
            facebook: String(/FBAN|FBAV|FB_IAB/i.test(ua)),
            isLikelyWebview: String(isLikelyWebview()),
            platform: /Android/i.test(ua) ? 'android' : /iPhone|iPad|iPod/i.test(ua) ? 'ios' : 'other',
            deviceType: String(deviceType),
        })
    }, [deviceType])

    useEffect(() => {
        const refresh = () => setLines(readLog())
        refresh()
        log(`page load ${location.pathname}${location.search}`)
        const onVisibility = () => log(`visibilitychange → ${document.visibilityState}`)
        const onPageHide = (e: PageTransitionEvent) => log(`pagehide persisted=${e.persisted}`)
        const onPageShow = (e: PageTransitionEvent) => log(`pageshow persisted=${e.persisted}`)
        const onBlur = () => log('window blur')
        const onFocus = () => log('window focus')
        const onError = (e: ErrorEvent) => log(`ERROR ${e.message} @ ${e.filename}:${e.lineno}`)
        const onRejection = (e: PromiseRejectionEvent) => log(`UNHANDLED REJECTION ${String(e.reason)}`)
        window.addEventListener('ig-store-test-log', refresh)
        document.addEventListener('visibilitychange', onVisibility)
        window.addEventListener('pagehide', onPageHide)
        window.addEventListener('pageshow', onPageShow)
        window.addEventListener('blur', onBlur)
        window.addEventListener('focus', onFocus)
        window.addEventListener('error', onError)
        window.addEventListener('unhandledrejection', onRejection)
        return () => {
            window.removeEventListener('ig-store-test-log', refresh)
            document.removeEventListener('visibilitychange', onVisibility)
            window.removeEventListener('pagehide', onPageHide)
            window.removeEventListener('pageshow', onPageShow)
            window.removeEventListener('blur', onBlur)
            window.removeEventListener('focus', onFocus)
            window.removeEventListener('error', onError)
            window.removeEventListener('unhandledrejection', onRejection)
        }
    }, [])

    const here = typeof window === 'undefined' ? '' : window.location.href
    const hereNoScheme = here.replace(/^https?:\/\//, '')

    const android: Approach[] = [
        {
            label: 'A1 intent:// scheme=market (Play app, Chrome fallback)',
            href: `intent://details?id=${ANDROID_PACKAGE}#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=${encodeURIComponent(PLAY_URL)};end`,
        },
        { label: 'A2 market://details', href: `market://details?id=${ANDROID_PACKAGE}` },
        { label: 'A3 play.google.com anchor, same tab', href: PLAY_URL },
        { label: 'A4 play.google.com anchor, target=_blank', href: PLAY_URL, target: '_blank' },
        {
            label: 'A5 window.open(play, _blank) in click',
            onClick: () => log(`  window.open returned ${window.open(PLAY_URL, '_blank') ? 'a window' : 'null'}`),
        },
        { label: 'A6 location.href = play in click', onClick: () => window.location.assign(PLAY_URL) },
        {
            label: 'A7 open this page in Chrome (intent scheme=https)',
            href: `intent://${hereNoScheme}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(here)};end`,
        },
        {
            label: 'A8 open this page in the default browser (intent VIEW, no package)',
            href: `intent://${hereNoScheme}#Intent;scheme=https;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(here)};end`,
        },
    ]
    const ios: Approach[] = [
        { label: 'I1 apps.apple.com anchor, same tab', href: APPLE_URL },
        { label: 'I2 apps.apple.com anchor, target=_blank', href: APPLE_URL, target: '_blank' },
        { label: 'I3 itms-apps://', href: `itms-apps://apps.apple.com/app/id${IOS_APP_STORE_ID}` },
        { label: 'I4 open this page in Safari (x-safari-https://)', href: `x-safari-${here}` },
    ]

    const tap = (approach: Approach) => (e: MouseEvent) => {
        log(`TAP ${approach.label}`)
        if (!approach.onClick) return
        e.preventDefault()
        try {
            approach.onClick()
        } catch (error) {
            log(`  THROWN ${String(error)}`)
        }
    }

    const tapProduction = () => {
        log('TAP P1 production /invite button (useGuestStoreHandoff)')
        try {
            interceptGuestCta({ invite: 'hugo' })
        } catch (error) {
            log(`  THROWN ${String(error)}`)
        }
    }

    const copyLog = () => {
        const text = [...Object.entries(env).map(([k, v]) => `${k}: ${v}`), '', ...readLog()].join('\n')
        void navigator.clipboard.writeText(text).then(
            () => log('log copied'),
            (error) => log(`copy failed ${String(error)}`)
        )
    }

    const clearLog = () => {
        localStorage.removeItem(LOG_KEY)
        setLines([])
    }

    const button = 'block w-full rounded border-2 border-black bg-white px-3 py-3 text-left text-sm font-bold'

    const renderGroup = (title: string, approaches: Approach[]) => (
        <section className="space-y-2">
            <h2 className="text-base font-bold">{title}</h2>
            {approaches.map((approach) => (
                <a
                    key={approach.label}
                    href={approach.href ?? '#'}
                    target={approach.target}
                    rel={approach.target ? 'noopener' : undefined}
                    onClick={tap(approach)}
                    className={button}
                >
                    {approach.label}
                </a>
            ))}
        </section>
    )

    return (
        <main className="mx-auto max-w-md space-y-5 p-4">
            <h1 className="text-lg font-bold">Instagram store test</h1>
            <dl className="space-y-1 text-xs break-all">
                {Object.entries(env).map(([key, value]) => (
                    <div key={key}>
                        <dt className="inline font-bold">{key}: </dt>
                        <dd className="inline">{value}</dd>
                    </div>
                ))}
            </dl>
            <section className="space-y-2">
                <h2 className="text-base font-bold">Production</h2>
                <button type="button" onClick={tapProduction} className={button}>
                    P1 current /invite store button
                </button>
            </section>
            {renderGroup('Android', android)}
            {renderGroup('iPhone', ios)}
            <section className="space-y-2">
                <div className="flex gap-2">
                    <button type="button" onClick={copyLog} className={button}>
                        Copy log
                    </button>
                    <button type="button" onClick={clearLog} className={button}>
                        Clear log
                    </button>
                </div>
                <pre className="rounded bg-black p-2 text-xs break-all whitespace-pre-wrap text-white">
                    {lines.join('\n') || '(empty)'}
                </pre>
            </section>
            {storeHandoffModal}
        </main>
    )
}
