'use client'

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { useBackHandler } from '@/hooks/useBackHandler'
import { Icon } from '@/components/Global/Icons/Icon'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { WishPicker } from './WishPicker'
import { WishScreen } from './WishScreen'
import { Gift } from './Gift'
import { LAST_DAY, YEAR_START, type WrappedFacts } from './facts'
import {
    collect,
    duration,
    identity,
    isMoment,
    roles,
    story,
    wishArt,
    type Moment,
    type Role,
    type Scene,
} from './story'
import { initial, transition, type Card } from './journey'
import { Toss } from './Toss'
import { useSoundtrack } from './useSoundtrack'
import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { shootStarConfetti } from '@/utils/confetti'
import { Decal, Mark } from './Artwork'
import { HighlightsScreen } from './HighlightsScreen'
import { ReceiptScreen } from './ReceiptScreen'
import { Album } from './AlbumScreen'
import { Roles, Awards } from './ChatScreen'
import { StickerFlickScreen, AvatarPicker, type Design } from './StickerFlickScreen'
import { PosterScreen } from './PosterScreen'
import styles from './wrapped.module.css'

const tones = ['sky', 'mint', 'gold', 'pink', 'lilac']
const welcomeTones: Partial<Record<Scene, number>> = { debut: 2, wish: 4, toss: 0, hello: 2 }

function stepLabel(scene: Scene, book: boolean, skipPage: boolean) {
    if (book) return 'toss'
    if (scene === 'role' || scene === 'wish' || skipPage) return 'skip'
    if (scene === 'toss') return 'makePoster'
    if (scene === 'quiz') return 'reveal'
    return 'next'
}

// Interaction counts measure interest, never a successful post or details of the person's activity.
function action(type: 'start' | 'preview' | 'share' | 'save' | 'finish') {
    posthog.capture(ANALYTICS_EVENTS.WRAPPED_ACTION, { action: type })
}

function dateRange(locale: string) {
    const format = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
    const now = new Date()
    // "up to now" is the device's date, so it never names tomorrow; past the year it stops at Dec 31
    const end =
        now.getFullYear() > new Date(YEAR_START).getUTCFullYear()
            ? format.format(LAST_DAY)
            : new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(now)
    return { start: format.format(YEAR_START), end }
}

export function Story({
    facts,
    avatar,
    badge,
    exit,
    onOpen,
    onFinish,
}: {
    facts: WrappedFacts
    avatar: string | null
    badge?: Moment
    exit: () => void
    onOpen?: () => void
    onFinish?: () => void
}) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    // The active locale can arrive after the first render.
    const range = useMemo(() => dateRange(locale), [locale])
    const [state, dispatch] = useReducer(transition, initial)
    const { scene, playing, panel, role, wish } = state
    const slides = story(facts, role)
    const short = slides.includes('wish')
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
    const wishDesign = { wish, face: design.face, souvenir: sources[0] }
    const preview = panel === 'preview'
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
    const printing = scene === 'banana' && state.print !== 'done'
    const book = panel === 'book' || scene === 'album'
    const toss = scene === 'toss'
    const step = stepLabel(scene, book, printing || (toss && short && !state.completed))
    const sceneRef = useRef<HTMLDivElement>(null)
    // Skip turns into Make poster within the toss scene, so the step is part of what changed
    const focusKey = `${panel}:${scene}:${step}`
    const focusedFor = useRef(focusKey)
    useEffect(() => {
        // the first frame keeps the focus the page gave it
        if (focusedFor.current === focusKey) return
        focusedFor.current = focusKey
        // The control that changed the scene unmounted with it; without this, focus drops to the page top.
        if (document.activeElement === document.body) sceneRef.current?.focus({ preventScroll: true })
    }, [focusKey])
    const final = scene === 'final'
    // From the step before the last page (the wish can be skipped straight to it), so the badge is there when it opens.
    const finishing = scene === 'wish' || toss || final || scene === 'hello'
    useEffect(() => {
        if (finishing) onFinish?.()
    }, [finishing, onFinish])
    const toneIndex = short ? (welcomeTones[scene] ?? index) : final ? 3 : index
    const tone = tones[(toneIndex + color) % tones.length]
    const paint = () => setColor((c) => c + 1)
    const delay = duration(scene)
    const running = playing && panel === 'story' && !!delay
    const sound = useSoundtrack(scene, running)
    const { play: cue } = sound
    const finishReceipt = useCallback(() => dispatch({ type: 'printed' }), [])
    const pop = useCallback(() => {
        cue('hit')
    }, [cue])
    const first = slides[1]
    const start = useCallback(() => {
        action('start')
        onOpen?.()
        dispatch({
            type: 'go',
            scene: first,
            play: !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        })
    }, [first, onOpen])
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
        if (!running || printing) return
        const timer = window.setTimeout(() => dispatch({ type: 'go', scene: nextScene }), delay)
        return () => window.clearTimeout(timer)
    }, [running, printing, delay, scene, nextScene])
    const go = (destination: Scene, play = playing) => {
        if (destination === 'gift') {
            setCustom(undefined)
            setColor(0)
            setGuessed(false)
        }
        if (destination === 'toss') freezeGame(false)
        if ((destination === 'final' || destination === 'hello') && scene === 'toss') action('finish')
        dispatch({ type: 'go', scene: destination, play })
    }
    const next = (correct = false) => {
        if (printing) {
            finishReceipt()
            return
        }
        if (scene === 'wish') {
            action('finish')
            dispatch({ type: 'wish' })
            return
        }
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
    useBackHandler(() => {
        close()
        return true
    }, panel !== 'story')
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
    let share: Card | null = null
    if (scene === 'hello') share = wishDesign
    else if (final) share = design.moment
    else if (scene === 'stamps' && facts.countries.length <= 16) share = 'stamps'
    else if (isMoment(scene) && !printing && (!short || (scene !== 'class' && scene !== 'debut'))) share = scene
    const nextIcon = scene === 'hello' ? 'retry' : final ? 'trophy' : 'chevron-right'
    const nextLabel = scene === 'hello' ? 'again' : final ? 'awards' : 'next'
    const manual = panel !== 'story'
    const play = toss ? !frozeGame : printing ? state.print === 'running' : playing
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
        if (scene === 'gift')
            return <Gift onOpen={start} onPop={pop} heading={t(short ? 'forYou' : 'cover')} range={t('range', range)} />
        if (scene === 'wish')
            return (
                <WishPicker
                    choose={(wish) => {
                        freezeGame(false)
                        dispatch({ type: 'wish', wish })
                    }}
                />
            )
        // a short story ends here, without the final page that names the badge
        if (scene === 'hello')
            return (
                <>
                    <WishScreen {...wishDesign} />
                    {badge && <p>{t('titleOnProfile', { title: t(`title.${badge}`) })}</p>}
                </>
            )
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
                    <p className={styles.aim}>{t(wish ? 'catchWish' : 'aim')}</p>
                    <p className={styles.tap}>{t('tapTargets')}</p>
                    <Toss
                        stickers={wish ? [wishArt[wish]] : sources}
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
                    badge={badge}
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
        if (scene === 'banana')
            return <ReceiptScreen facts={facts} print={state.print} onPrinted={finishReceipt} synth={sound.synth} />
        return <HighlightsScreen scene={scene} facts={facts} advance={next} guessed={guessed} />
    }
    return (
        <section
            className={styles.stage + ' ph-no-capture'}
            data-private
            data-sentry-mask
            data-tone={tone}
            data-printing={printing}
            aria-label={t('year')}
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
                                    toss ? freezeGame(!frozeGame) : dispatch({ type: play ? 'pause' : 'play' })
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
                        {!short && earned.length > 0 && scene !== 'album' && !toss && (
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
            <div className="flex min-h-0 w-full flex-1 flex-col" aria-live="polite">
                <div
                    key={panel + scene}
                    ref={sceneRef}
                    tabIndex={-1}
                    className={styles.scene}
                    data-playing={running}
                    data-scene={manual ? panel : scene}
                >
                    {main()}
                </div>
            </div>
            {manual ? (
                <Button onClick={close}>{t('back')}</Button>
            ) : (
                scene !== 'gift' && (
                    <div className={styles.actions}>
                        <Button
                            variant="secondary"
                            onClick={() => go(scene === 'hello' && !wish ? 'wish' : slides[index - 1], false)}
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
                                {!share && step === 'skip' ? (
                                    // the row stretches its second button: Skip keeps its own tap area, centred where Next sat
                                    <div className="flex flex-1 justify-center">
                                        <LinkButton disabled={state.holding} onClick={() => next()}>
                                            {t('skip')}
                                        </LinkButton>
                                    </div>
                                ) : (
                                    <Button
                                        disabled={state.holding}
                                        variant={share ? 'secondary' : 'primary'}
                                        onClick={() => next()}
                                        aria-label={share ? t(nextLabel) : undefined}
                                        shape={share ? 'square' : 'default'}
                                        icon={share ? nextIcon : undefined}
                                    >
                                        {!share && t(step)}
                                    </Button>
                                )}
                            </>
                        )}
                    </div>
                )
            )}
        </section>
    )
}
