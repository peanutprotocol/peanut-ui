import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { avatarSrc, dealHand } from '@/components/Avatar/avatar.utils'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { Palette, Repeat2 } from 'lucide-react'
import { Decal } from './Artwork'
import type { Moment } from './story'
import styles from './wrapped.module.css'

function rollFaces() {
    return dealHand(null, [])
        .map((key) => avatarSrc(key))
        .filter((path): path is string => !!path)
}

export function AvatarPicker({ avatar, select }: { avatar: string; select: (src: string) => void }) {
    const t = useTranslations('wrapped')
    const [hand, deal] = useState(rollFaces)
    const pool = Array.from(new Set([avatar, ...hand]))
    return (
        <>
            <h2>{t('avatar')}</h2>
            <div className={styles.faces}>
                {pool.map((src, i) => (
                    <button
                        key={src}
                        onClick={() => select(src)}
                        aria-pressed={src === avatar}
                        aria-label={t('stickerNumber', { number: i + 1 })}
                    >
                        <Decal src={src} />
                    </button>
                ))}
            </div>
            <Button variant="secondary" icon="dice" onClick={() => deal(rollFaces())}>
                {t('nextFace')}
            </Button>
        </>
    )
}

export function swapStickers(order: string[], from: number, to: number) {
    const next = order.slice()
    ;[next[from], next[to]] = [next[to], next[from]]
    return next
}

export interface Design {
    face: string
    decals: string[]
    tilted: boolean
    moment: Moment
}

export function Collage({ design, move }: { design: Design; move?: (a: number, b: number) => void }) {
    const t = useTranslations('wrapped')
    const start = useRef<{ x: number; y: number; id: number } | null>(null)
    const ignoreClick = useRef(false)
    const { decals, face, tilted } = design
    return (
        <div className={styles.collage} data-print={tilted} data-sparse={decals.length < 5}>
            <Decal src={face} className={styles.face} />
            {decals.map((src, i) => {
                const theta = ((i + 0.45) * Math.PI * 2) / decals.length
                const style = {
                    left: 50 + 36 * Math.sin(theta) + '%',
                    top: 50 - 36 * Math.cos(theta) + '%',
                    rotate: i % 2 ? '11deg' : '-9deg',
                }
                if (!move || decals.length === 1)
                    return (
                        <span key={src} style={style}>
                            <Decal src={src} />
                        </span>
                    )
                return (
                    <button
                        key={src}
                        style={style}
                        aria-label={t('stickerNumber', { number: i + 1 })}
                        onClick={(e) => {
                            if (!e.detail || !ignoreClick.current) move(i, (i + 1) % decals.length)
                        }}
                        onPointerDown={(e) => {
                            if (!e.isPrimary || e.button !== 0) return
                            e.currentTarget.setPointerCapture(e.pointerId)
                            ignoreClick.current = false
                            start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
                        }}
                        onPointerMove={(e) => {
                            const origin = start.current
                            if (origin?.id !== e.pointerId) return
                            e.currentTarget.style.transform =
                                'translate(' +
                                (e.clientX - origin.x) +
                                'px,' +
                                (e.clientY - origin.y) +
                                'px) scale(1.12)'
                        }}
                        onLostPointerCapture={(e) => {
                            if (start.current?.id === e.pointerId) start.current = null
                            e.currentTarget.style.transform = ''
                        }}
                        onPointerUp={(e) => {
                            const origin = start.current
                            if (origin?.id !== e.pointerId) return
                            start.current = null
                            e.currentTarget.style.transform = ''
                            if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < 12) return
                            ignoreClick.current = true
                            const nodes = Array.from(e.currentTarget.parentElement!.querySelectorAll('button'))
                            const distance = (node: HTMLButtonElement) => {
                                const r = node.getBoundingClientRect()
                                return Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2)
                            }
                            const target = nodes
                                .filter((_, idx) => idx !== i)
                                .sort((a, b) => distance(a) - distance(b))[0]
                            move(i, nodes.indexOf(target))
                        }}
                    >
                        <Decal src={src} />
                    </button>
                )
            })}
        </div>
    )
}

export function StickerFlickScreen({
    design,
    change,
    avatar,
    paint,
    highlights,
    finished,
    badge,
}: {
    design: Design
    change: (design: Design) => void
    avatar: () => void
    paint: () => void
    highlights: Moment[]
    finished: boolean
    badge?: Moment
}) {
    const t = useTranslations('wrapped')
    const { triggerHaptic } = useAppHaptic()
    const { moment, decals } = design
    const [edited, setEdited] = useState(false)
    function update(edit: Partial<Design>) {
        triggerHaptic()
        setEdited(true)
        change({ ...design, ...edit })
    }
    return (
        <>
            <h2>{t(`title.${moment}`)}</h2>
            {badge && <p>{badge === moment ? t('onProfile') : t('titleOnProfile', { title: t(`title.${badge}`) })}</p>}
            <Collage design={design} move={(i, j) => update({ decals: swapStickers(decals, i, j) })} />
            <p>{!edited && decals.length > 1 ? t('swap') : t(`line.${moment}`)}</p>
            <div className={styles.tools} data-win={finished}>
                <Button variant="secondary" shape="square" icon="camera" aria-label={t('avatar')} onClick={avatar} />
                <Button
                    variant="secondary"
                    shape="square"
                    icon="dice"
                    aria-label={t('roll')}
                    onClick={() => update({ tilted: !design.tilted, decals: [...decals.slice(1), decals[0]] })}
                />
                <Button variant="secondary" shape="square" aria-label={t('style')} onClick={paint}>
                    <Palette size={22} />
                </Button>
                {highlights.length > 1 && (
                    <Button
                        variant="secondary"
                        shape="square"
                        aria-label={t('caption')}
                        onClick={() =>
                            update({ moment: highlights[(highlights.indexOf(moment) + 1) % highlights.length] })
                        }
                    >
                        <Repeat2 size={22} />
                    </Button>
                )}
            </div>
        </>
    )
}
