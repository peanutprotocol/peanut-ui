'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { useAuth } from '@/context/authContext'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { acquireBottomNavHide } from '@/utils/bottom-nav-visibility'
import { avatarSrc } from '@/components/Avatar/avatar.utils'
import { Button } from '@/components/0_Bruddle/Button'
import { Title } from '@/components/0_Bruddle/Title'
import { Icon } from '@/components/Global/Icons/Icon'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { eligibleForWrapped } from './season'
import { useWrappedFacts } from './useWrappedFacts'
import { YEAR_START, YEAR_END, type WrappedFacts } from './facts'
import { identity, isMoment, story, sticker, type Moment } from './story'
import { Decal, Mark, Portrait } from './Artwork'
import { Bananas, HighlightsScreen } from './HighlightsScreen'
import { StickerFlickScreen } from './StickerFlickScreen'
import { PosterScreen } from './PosterScreen'
import styles from './wrapped.module.css'

const tones = ['sky', 'mint', 'gold', 'pink', 'lilac']

// Interaction counts measure interest, never a successful post or details of the person's activity.
function action(type: 'start' | 'preview' | 'share' | 'save' | 'finish') {
    posthog.capture(ANALYTICS_EVENTS.WRAPPED_ACTION, { action: type })
}

export function Wrapped() {
    const t = useTranslations('wrapped')
    const { user } = useAuth()
    const { facts, error, retry } = useWrappedFacts()
    const exit = useSafeBack('/home')
    useEffect(() => acquireBottomNavHide(), [])
    if (user && !eligibleForWrapped(user.user.createdAt))
        return (
            <div className={styles.feedback}>
                <Decal src="/wrapped/gift.webp" />
                <p>{t('later')}</p>
                <Button onClick={exit}>{t('back')}</Button>
            </div>
        )
    if (!facts || !user)
        return (
            <div className={styles.feedback}>
                <Decal src="/wrapped/gift.webp" />
                <p role="status">{error ? t('error') : t('loading')}</p>
                {error && <Button onClick={retry}>{t('retry')}</Button>}
                <Button variant="secondary" onClick={exit}>
                    {t('back')}
                </Button>
            </div>
        )
    const avatar = avatarSrc(user.user.avatarKey)
    return <Story key={user.user.userId} initial={facts} avatar={avatar} exit={exit} />
}

function dateRange(locale: string) {
    const format = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
    return { start: format.format(YEAR_START), end: format.format(Math.min(Date.now(), YEAR_END - 1)) }
}

function Story({ initial, avatar, exit }: { initial: WrappedFacts; avatar: string | null; exit: () => void }) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    const { triggerHaptic } = useAppHaptic()
    // Freeze a single run, including its order, across background refetches.
    const [facts] = useState(initial)
    const [range] = useState(() => dateRange(locale))
    const slides = story(facts)
    const primary = identity(facts)
    const [index, setIndex] = useState(0)
    const [playing, setPlaying] = useState(false)
    const [preview, setPreview] = useState<Moment | 'stamps' | null>(null)
    const [selected, setSelected] = useState<Moment>(primary)
    const [color, setColor] = useState(0)
    const [decals, setDecals] = useState<string[]>([])
    const scene = slides[index]
    const tone = tones[(index + color) % tones.length]
    const final = scene === 'final'
    const next = () => {
        if (!index) {
            action('start')
            setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        }
        if (index === slides.length - 2) action('finish')
        if (final) {
            setPlaying(false)
            setIndex(0)
        } else setIndex(index + 1)
    }
    const show = (moment: Moment | 'stamps') => {
        action('preview')
        setPlaying(false)
        if (moment !== 'stamps') setSelected(moment)
        setPreview(moment)
    }
    const timed = index > 0 && !final && scene !== 'flick' && scene !== 'gift'
    useEffect(() => {
        if (!playing || !timed) return
        const stop = () => {
            if (document.hidden) setPlaying(false)
        }
        document.addEventListener('visibilitychange', stop)
        const timer = window.setTimeout(() => setIndex(index + 1), 7600)
        return () => {
            window.clearTimeout(timer)
            document.removeEventListener('visibilitychange', stop)
        }
    }, [playing, timed, index])
    if (preview)
        return (
            <PosterScreen
                moment={preview}
                countries={preview === 'stamps' ? facts.countries : []}
                decals={decals}
                tone={tone}
                changeColor={() => setColor((c) => c + 1)}
                close={() => setPreview(null)}
                action={action}
            />
        )
    const share =
        isMoment(scene) || (scene === 'stamps' && facts.countries.length <= 16) ? scene : final ? selected : null
    return (
        <section
            className={styles.stage + ' ph-no-capture'}
            data-private
            data-sentry-mask
            data-tone={tone}
            aria-label={t('year')}
        >
            <div className={styles.segments} aria-hidden>
                {slides.map((id, i) => (
                    <span key={id} data-active={i <= index} />
                ))}
            </div>
            <div className={styles.top}>
                <Mark />
                {timed && (
                    <Button variant="ghost" size="small" onClick={() => setPlaying(!playing)}>
                        {playing ? t('pause') : t('play')}
                    </Button>
                )}
                <Button variant="ghost" shape="square" icon="cancel" aria-label={t('exit')} onClick={exit} />
            </div>
            <div key={scene} className={styles.scene} aria-live="polite">
                {scene === 'cover' ? (
                    <>
                        <h1 className={styles.cover}>
                            <Title text={t('cover')} />
                        </h1>
                        <div className={styles.portrait}>
                            <Decal className={styles.hero} src={avatar ?? '/avatars/basic/sun.webp'} />
                            <Decal className={styles.corner0} src="/wrapped/gift.webp" />
                            <Decal className={styles.corner1} src="/avatars/basic/star.webp" />
                        </div>
                        <p>{t('range', range)}</p>
                    </>
                ) : scene === 'gift' ? (
                    <>
                        <h2>{t('gift')}</h2>
                        <button
                            className={styles.gift}
                            aria-label={t('unwrap')}
                            onClick={() => {
                                triggerHaptic()
                                next()
                            }}
                        >
                            <Decal src="/wrapped/gift.webp" />
                        </button>
                    </>
                ) : scene === 'flick' ? (
                    <StickerFlickScreen selected={decals} change={setDecals} avatar={avatar} moment={selected} />
                ) : scene === 'final' ? (
                    <>
                        <h2>{t(`title.${selected}`)}</h2>
                        <Portrait moment={selected} decals={decals} />
                        <div className={styles.tray} role="group" aria-label={t('choice')}>
                            {slides.filter(isMoment).map((id) => (
                                <button
                                    key={id}
                                    aria-label={t(`title.${id}`)}
                                    aria-pressed={selected === id}
                                    onClick={() => setSelected(id)}
                                >
                                    <Decal src={sticker(id)} />
                                </button>
                            ))}
                        </div>
                    </>
                ) : isMoment(scene) ? (
                    <>
                        <h2>{t(`title.${scene}`)}</h2>
                        {scene === 'banana' ? <Bananas total={facts.total} /> : <Portrait moment={scene} decals={[]} />}
                        <p>
                            {scene === 'host' || scene === 'relay'
                                ? t('joinCount', { count: facts.joins })
                                : t(`line.${scene}`)}
                        </p>
                    </>
                ) : (
                    <HighlightsScreen scene={scene} facts={facts} />
                )}
            </div>
            <div className={styles.actions}>
                {index > 0 && (
                    <Button
                        variant="secondary"
                        onClick={() => {
                            setPlaying(false)
                            setIndex(index - 1)
                        }}
                        aria-label={t('back')}
                        shape="square"
                    >
                        <Icon name="chevron-right" className="rotate-180" size={20} />
                    </Button>
                )}
                {share ? (
                    <Button key={scene} className={styles.pop} icon="share" size="large" onClick={() => show(share)}>
                        {t('share')}
                    </Button>
                ) : null}
                <Button
                    variant={share ? 'secondary' : 'primary'}
                    onClick={next}
                    aria-label={final ? t('again') : !index ? t('begin') : scene === 'gift' ? t('unwrap') : t('next')}
                    size="large"
                    shape={share ? 'square' : 'default'}
                >
                    {share ? (
                        <Icon name={final ? 'retry' : 'chevron-right'} size={20} />
                    ) : !index ? (
                        t('begin')
                    ) : scene === 'gift' ? (
                        t('unwrap')
                    ) : (
                        t('next')
                    )}
                </Button>
            </div>
        </section>
    )
}
