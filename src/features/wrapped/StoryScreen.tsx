'use client'

import { Fragment, useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { Button } from '@/components/0_Bruddle/Button'
import { Icon } from '@/components/Global/Icons/Icon'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { Gift } from './Gift'
import { YEAR_START, YEAR_END, type WrappedFacts } from './facts'
import { collect, duration, identity, isMoment, roles, story, type Role, type Scene } from './story'
import { initial, transition, type Card } from './journey'
import { Toss } from './Toss'
import { useSoundtrack } from './useSoundtrack'
import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { shootStarConfetti } from '@/utils/confetti'
import { Decal, Mark } from './Artwork'
import { HighlightsScreen } from './HighlightsScreen'
import { Album } from './AlbumScreen'
import { Roles, Awards } from './ChatScreen'
import { StickerFlickScreen, AvatarPicker, type Design } from './StickerFlickScreen'
import { PosterScreen } from './PosterScreen'
import styles from './wrapped.module.css'

const tones = ['sky', 'mint', 'gold', 'pink', 'lilac']

// Interaction counts measure interest, never a successful post or details of the person's activity.
function action(type: 'start' | 'preview' | 'share' | 'save' | 'finish') {
    posthog.capture(ANALYTICS_EVENTS.WRAPPED_ACTION, { action: type })
}

function dateRange(locale: string) {
    const format = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
    return { start: format.format(YEAR_START), end: format.format(Math.min(Date.now(), YEAR_END - 1)) }
}

export function Story({ facts, avatar, exit }: { facts: WrappedFacts; avatar: string | null; exit: () => void }) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    const [range] = useState(() => dateRange(locale))
    const [state, dispatch] = useReducer(transition, initial)
    const { scene, playing, panel, role } = state
    const slides = story(facts, role)
    const index = slides.indexOf(scene)
    const items = collect(slides, facts.countries)
    const earned = items.filter((item) => slides.indexOf(item.from) <= index)
    const sources = items.map((item) => item.src)
    const [custom, setCustom] = useState<Design>()
    const [color, setColor] = useState(0)
    const [question, setQuestion] = useState<Role>(roles[1])
    const [guessed, setGuessed] = useState(false)
    const [frozeGame, freezeGame] = useState(false)
    const design = custom ?? {
        face: avatar ?? '/avatars/basic/frog.webp',
        moment: role ?? identity(facts),
        decals: sources,
        tilted: false,
    }
    const preview = panel === 'preview'
    const stage = useRef<HTMLElement>(null)
    useEffect(() => {
        // React delegates touch events at the document, alongside pull-to-refresh.
        // Stop story gestures here before they get to either document listener.
        const node = stage.current
        if (!node) return
        const keepGesture = (event: TouchEvent) => event.stopPropagation()
        node.addEventListener('touchstart', keepGesture, { passive: true })
        return () => node.removeEventListener('touchstart', keepGesture)
    }, [preview])
    const shareButton = useRef<HTMLButtonElement>(null)
    const trophyButton = useRef<HTMLButtonElement>(null)
    const lastPreview = useRef<Card | undefined>(undefined)
    useEffect(() => {
        if (lastPreview.current && !state.card) {
            const trigger = scene === 'awards' && lastPreview.current !== 'question' ? trophyButton : shareButton
            trigger.current?.focus({ preventScroll: true })
        }
        lastPreview.current = state.card
    }, [scene, state.card])
    const final = scene === 'final'
    const tone = tones[((final ? 3 : index) + color) % tones.length]
    const paint = () => setColor((c) => c + 1)
    const delay = duration(scene)
    const running = playing && panel === 'story' && !!delay
    const sound = useSoundtrack(scene, running)
    const { play: cue } = sound
    const pop = useCallback(() => {
        cue('hit')
    }, [cue])
    const first = slides[1]
    const start = useCallback(() => {
        action('start')
        dispatch({
            type: 'go',
            scene: first,
            play: !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        })
    }, [first])
    const nextScene = slides[index + 1]
    useEffect(() => {
        const hide = () => {
            if (document.hidden) {
                dispatch({ type: 'pause' })
                freezeGame(true)
            }
        }
        document.addEventListener('visibilitychange', hide)
        return () => document.removeEventListener('visibilitychange', hide)
    }, [])
    useEffect(() => {
        if (!running) return
        const timer = window.setTimeout(() => dispatch({ type: 'go', scene: nextScene }), delay)
        return () => window.clearTimeout(timer)
    }, [running, delay, scene, nextScene])
    const go = (destination: Scene, play = playing) => {
        if (destination === 'gift') {
            setCustom(undefined)
            setColor(0)
            setGuessed(false)
        }
        if (destination === 'toss') freezeGame(false)
        if (destination === 'final' && scene === 'toss') action('finish')
        dispatch({ type: 'go', scene: destination, play })
    }
    const next = (correct = false) => {
        if (scene === 'quiz') {
            setGuessed(correct)
            if (correct) sound.play('chime')
        }
        if (scene === 'role' && role) {
            setCustom(undefined)
            dispatch({ type: 'skip' })
            return
        }
        go(nextScene ?? 'gift')
    }
    const show = (card: Card) => {
        action('preview')
        dispatch({ type: 'preview', card })
    }
    const close = () => dispatch({ type: 'close' })
    if (preview && state.card)
        return (
            <PosterScreen
                card={state.card}
                tone={tone}
                design={final ? design : undefined}
                countries={state.card === 'stamps' ? facts.countries : []}
                bananas={Math.floor(facts.total / 18)}
                question={question}
                changeColor={paint}
                close={close}
                action={action}
            />
        )
    const share = isMoment(scene)
        ? scene
        : scene === 'stamps' && facts.countries.length <= 16
          ? 'stamps'
          : final
            ? design.moment
            : null
    const book = panel === 'book' || scene === 'album'
    const manual = panel !== 'story'
    const toss = scene === 'toss'
    const play = toss ? !frozeGame : playing
    const stepLabel = book
        ? 'toss'
        : toss
          ? 'makePoster'
          : scene === 'quiz'
            ? 'reveal'
            : scene === 'role'
              ? 'skip'
              : 'next'
    const main = () => {
        if (panel === 'avatar')
            return (
                <AvatarPicker
                    avatar={design.face}
                    select={(face) => {
                        setCustom({ ...design, face })
                        close()
                    }}
                />
            )
        if (book) return <Album items={earned} facts={facts} />
        if (scene === 'gift') return <Gift onOpen={start} onPop={pop} range={t('range', range)} />
        if (scene === 'role')
            return (
                <Roles
                    choose={(selected) => {
                        setCustom(undefined)
                        dispatch({ type: 'role', role: selected })
                    }}
                />
            )
        if (toss)
            return (
                <>
                    <h2>{t('toss')}</h2>
                    <p className={styles.aim}>{t('aim')}</p>
                    <p className={styles.tap}>{t('tapTargets')}</p>
                    <Toss
                        stickers={sources}
                        paused={frozeGame}
                        onHold={(value) => dispatch({ type: 'hold', value })}
                        onCatch={(complete) => {
                            sound.play(complete ? 'chime' : 'coin')
                            if (complete) {
                                dispatch({ type: 'caught' })
                                if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
                                    shootStarConfetti({ origin: { x: 0.5, y: 0.48 } })
                            }
                        }}
                    />
                </>
            )
        if (final)
            return (
                <StickerFlickScreen
                    design={design}
                    highlights={slides.filter(isMoment)}
                    finished={state.completed}
                    change={(d) => {
                        sound.play('pop')
                        setCustom(d)
                    }}
                    paint={paint}
                    avatar={() => dispatch({ type: 'open', panel: 'avatar' })}
                />
            )
        if (scene === 'awards')
            return <Awards trophyRef={trophyButton} question={question} setQuestion={setQuestion} show={show} />
        return <HighlightsScreen scene={scene} facts={facts} advance={next} guessed={guessed} />
    }
    return (
        <section
            className={styles.stage + ' ph-no-capture'}
            data-private
            data-sentry-mask
            data-tone={tone}
            aria-label={t('year')}
            ref={stage}
            onPointerDownCapture={sound.unlock}
            onKeyDownCapture={sound.unlock}
        >
            <div className={styles.segments} aria-hidden>
                {slides.map((id, i) => (
                    <span key={id} data-active={i <= index} />
                ))}
            </div>
            <div className={styles.top}>
                <Mark />
                {manual ? (
                    <Button variant="ghost" shape="square" icon="cancel" aria-label={t('back')} onClick={close} />
                ) : (
                    <>
                        {(delay > 0 || toss) && (
                            <Button
                                aria-label={play ? t('pause') : t('play')}
                                variant="ghost"
                                shape="square"
                                onClick={() =>
                                    toss ? freezeGame(!frozeGame) : dispatch({ type: playing ? 'pause' : 'play' })
                                }
                            >
                                {play ? <Pause size={18} /> : <Play size={18} />}
                            </Button>
                        )}
                        <Button
                            variant="ghost"
                            shape="square"
                            aria-label={sound.muted ? t('unmute') : t('mute')}
                            onClick={sound.toggle}
                        >
                            {sound.muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
                        </Button>
                        {earned.length > 0 && scene !== 'album' && !toss && (
                            <button
                                className={styles.pocket}
                                aria-label={t('album')}
                                onClick={() => dispatch({ type: 'open', panel: 'book' })}
                            >
                                <Decal key={earned.length} src={earned[earned.length - 1].src} />
                                {earned.length}
                            </button>
                        )}
                        <Button variant="ghost" shape="square" icon="cancel" aria-label={t('exit')} onClick={exit} />
                    </>
                )}
            </div>
            <div className={styles.scene} data-playing={running} data-scene={manual ? panel : scene} aria-live="polite">
                <Fragment key={panel + scene}>{main()}</Fragment>
            </div>
            {manual ? (
                <Button onClick={close}>{t('back')}</Button>
            ) : (
                scene !== 'gift' && (
                    <div className={styles.actions}>
                        <Button
                            variant="secondary"
                            onClick={() => go(slides[index - 1], false)}
                            aria-label={t('back')}
                            shape="square"
                        >
                            <Icon name="chevron-right" className="rotate-180" size={20} />
                        </Button>
                        {scene === 'awards' ? (
                            <>
                                <Button ref={shareButton} icon="share" onClick={() => show('question')}>
                                    {t('prompt')}
                                </Button>
                                <Button
                                    variant="secondary"
                                    shape="square"
                                    icon="retry"
                                    aria-label={t('again')}
                                    onClick={() => go('gift')}
                                />
                            </>
                        ) : (
                            <>
                                {share && (
                                    <Button
                                        ref={shareButton}
                                        key={scene}
                                        className={styles.pop}
                                        icon="share"
                                        size="large"
                                        onClick={() => show(share)}
                                    >
                                        {t('share')}
                                    </Button>
                                )}
                                <Button
                                    disabled={state.holding}
                                    variant={share ? 'secondary' : 'primary'}
                                    onClick={() => next()}
                                    aria-label={share ? t(final ? 'awards' : 'next') : undefined}
                                    shape={share ? 'square' : 'default'}
                                    icon={share ? (final ? 'trophy' : 'chevron-right') : undefined}
                                >
                                    {!share && t(stepLabel)}
                                </Button>
                            </>
                        )}
                    </div>
                )
            )}
        </section>
    )
}
