'use client'

import { useCallback, useEffect, useReducer, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { useAuth } from '@/context/authContext'
import { useSafeBack } from '@/hooks/useSafeBack'
import { acquireBottomNavHide } from '@/utils/bottom-nav-visibility'
import { avatarSrc } from '@/components/Avatar/avatar.utils'
import { Button } from '@/components/0_Bruddle/Button'
import { Icon } from '@/components/Global/Icons/Icon'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { Gift } from './Gift'
import { eligibleForWrapped } from './season'
import { useWrappedFacts } from './useWrappedFacts'
import { YEAR_START, YEAR_END, type WrappedFacts } from './facts'
import { collect, duration, identity, isMoment, roles, story, sticker, type Role, type Scene } from './story'
import { initial, transition, type Card } from './journey'
import { Toss } from './Toss'
import { useSoundtrack } from './useSoundtrack'
import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { shootStarConfetti } from '@/utils/confetti'
import { Decal, Mark } from './Artwork'
import { Album, HighlightsScreen } from './HighlightsScreen'
import { StickerFlickScreen, AvatarPicker, type Design } from './StickerFlickScreen'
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
    return <Story key={user.user.userId} facts={facts} avatar={avatar} exit={exit} />
}

function dateRange(locale: string) {
    const format = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
    return { start: format.format(YEAR_START), end: format.format(Math.min(Date.now(), YEAR_END - 1)) }
}

function Story({ facts, avatar, exit }: { facts: WrappedFacts; avatar: string | null; exit: () => void }) {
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
            return (
                <>
                    <h2>{t('awards')}</h2>
                    <Decal src={sticker(question)} className={styles.inlineArt} />
                    <p>{t(`question.${question}`)}</p>
                    <div className={styles.tools}>
                        <Button
                            shape="square"
                            variant="secondary"
                            icon="dice"
                            aria-label={t('another')}
                            onClick={() => setQuestion(roles[(roles.indexOf(question) + 1) % roles.length])}
                        />
                        <Button variant="secondary" onClick={() => show(question)}>
                            {t('trophy')}
                        </Button>
                    </div>
                </>
            )
        return <HighlightsScreen scene={scene} facts={facts} advance={next} guessed={guessed} />
    }
    return (
        <section
            className={styles.stage + ' ph-no-capture'}
            data-private
            data-sentry-mask
            data-tone={tone}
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
            <div
                key={panel + scene}
                className={styles.scene}
                data-playing={running}
                data-scene={manual ? panel : scene}
                aria-live="polite"
            >
                {main()}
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
                                <Button icon="share" onClick={() => show('question')}>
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
                        ) : share ? (
                            <>
                                <Button
                                    key={scene}
                                    className={styles.pop}
                                    icon="share"
                                    size="large"
                                    onClick={() => show(share)}
                                >
                                    {t('share')}
                                </Button>
                                <Button
                                    variant="secondary"
                                    onClick={() => next()}
                                    aria-label={t(final ? 'awards' : 'next')}
                                    shape="square"
                                    icon={final ? 'trophy' : 'chevron-right'}
                                />
                            </>
                        ) : (
                            <Button disabled={state.holding} onClick={() => next()}>
                                {t(stepLabel)}
                            </Button>
                        )}
                    </div>
                )
            )}
        </section>
    )
}

function Roles({ choose }: { choose: (role: Role) => void }) {
    const t = useTranslations('wrapped')
    const [offset, setOffset] = useState(0)
    return (
        <>
            <h2>{t('role')}</h2>
            <div className={styles.roles}>
                {roles.slice(offset, offset + 3).map((role) => (
                    <button key={role} onClick={() => choose(role)}>
                        <Decal src={sticker(role)} />
                        <span>
                            <b>{t(`title.${role}`)}</b>
                            {t(`line.${role}`)}
                        </span>
                    </button>
                ))}
            </div>
            <Button variant="secondary" icon="dice" onClick={() => setOffset(offset ? 0 : 3)}>
                {t('roll')}
            </Button>
        </>
    )
}
