import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Decal } from './Artwork'
import styles from './toss.module.css'

interface TossProps {
    stickers: string[]
    onCatch: (complete: boolean) => void
    onHold: (hold: boolean) => void
    paused: boolean
}

interface Controls {
    launch: (x: number, y: number) => void
    pause: (value: boolean) => void
}

// Stagger up to ten targets, leaving Peanut room to stand below the last row.
function positions(count: number) {
    const rows = Math.ceil(count / (count > 9 ? 4 : 3))
    return Array.from({ length: rows }, (_, row) => {
        const size = Math.floor(count / rows) + Number(row < count % rows)
        return Array.from({ length: size }, (_, i) => ({
            x: (i + 0.5) / size,
            y: 0.34 + 0.21 * (row - (rows - 1) / 2) + (i % 2 ? -0.02 : 0.02),
        }))
    }).flat()
}

export function Toss({ stickers, onCatch, onHold, paused }: TossProps) {
    const t = useTranslations('wrapped')
    const canvas = useRef<HTMLCanvasElement>(null)
    const controls = useRef<Controls>()
    const [ready, setReady] = useState(false)
    const [caught, setCaught] = useState<number[]>([])
    const collected = useRef(new Set<number>())
    const aimed = useRef(false)
    const targets = positions(stickers.length)

    function collect(index: number) {
        const hits = collected.current
        if (paused || hits.has(index)) return
        hits.add(index)
        setCaught(Array.from(hits))
        onCatch(hits.size === stickers.length)
    }

    // Story progress changes the callbacks. Keep the physics world intact.
    const latest = useRef({ onHold, paused, collect })
    useEffect(() => {
        latest.current = { onHold, paused, collect }
    })
    useEffect(() => {
        controls.current?.pause(paused)
    }, [paused])

    useEffect(() => {
        if (!canvas.current) return
        const node = canvas.current
        const points = positions(stickers.length)
        const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
        let disposed = false
        let cleanup: (() => void) | undefined
        let held = false
        function stop() {
            cleanup?.()
            cleanup = undefined
            controls.current = undefined
            if (held) latest.current.onHold(false)
            held = false
        }
        // Keep the tap and keyboard controls usable during loading, on a dead
        // canvas and under Reduce Motion. Only the animated game needs p2.
        async function start() {
            setReady(false)
            stop()
            if (motion.matches) return
            try {
                const { startRagdoll } = await import('@/components/PeanutRagdoll/ragdoll')
                if (disposed || motion.matches || cleanup) return
                cleanup = startRagdoll(node, {
                    onReady(launch, pause) {
                        controls.current = { launch, pause }
                        if (latest.current.paused) pause(true)
                        setReady(true)
                    },
                    onHold(value) {
                        held = value
                        if (value) aimed.current = true
                        latest.current.onHold(value)
                    },
                    onMove(x, y) {
                        if (!aimed.current) return
                        points.forEach((point, i) => {
                            if (Math.hypot(point.x - x, point.y - y) < 0.16) latest.current.collect(i)
                        })
                    },
                    onError: stop,
                })
            } catch (error) {
                console.error('Unable to animate Toss Peanut', error)
            }
        }
        // The global pull-to-refresh gesture must not intercept a downward throw.
        const preventRefresh = (event: TouchEvent) => event.stopPropagation()
        node.addEventListener('touchstart', preventRefresh)
        motion.addEventListener('change', start)
        void start()
        return () => {
            disposed = true
            motion.removeEventListener('change', start)
            node.removeEventListener('touchstart', preventRefresh)
            stop()
        }
    }, [stickers.length])

    const complete = caught.length === stickers.length
    return (
        <div className={styles.game} data-paused={paused}>
            <div className={styles.arena}>
                <canvas aria-hidden="true" hidden={!ready} ref={canvas} />
                {!ready && <Decal src="/press/assets/mascots/peanut-waving-hello.webp" className={styles.still} />}
                {targets.map(({ x, y }, i) => (
                    <button
                        key={stickers[i]}
                        type="button"
                        className={styles.target}
                        style={{ left: `${100 * x}%`, top: `${100 * y}%` }}
                        aria-label={t('catchSticker', { number: i + 1 })}
                        data-caught={caught.includes(i)}
                        disabled={paused || caught.includes(i)}
                        onClick={() => {
                            aimed.current = true
                            controls.current?.launch(x, y)
                            collect(i)
                        }}
                    >
                        <Decal src={stickers[i]} />
                    </button>
                ))}
            </div>
            <p role="status" className={styles.score} data-complete={complete}>
                {complete ? t('allCaught') : `${caught.length} / ${stickers.length}`}
            </p>
        </div>
    )
}
