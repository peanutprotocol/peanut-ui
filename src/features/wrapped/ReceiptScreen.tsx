import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import PeanutMascot from '@/components/Global/PeanutMascot'
import { shootStarConfetti } from '@/utils/confetti'
import { Decal } from './Artwork'
import type { WrappedFacts } from './facts'
import type { Journey } from './journey'
import { click, ding } from './printerSounds'
import { ReceiptSheet } from './ReceiptSheet'
import {
    MOVES_PER_BANANA,
    planReceipt,
    poseAt,
    poses,
    receiptAt,
    rideAt,
    sheetAt,
    sheetLength,
    type Page,
    type Pose,
    type Receipt,
} from './receiptRoute'
import styles from './wrapped.module.css'

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// The paper runs over the whole page of the story, so everything is measured from that page's corner.
function measure(slot: HTMLElement, mascot: HTMLElement): Page {
    const page = slot.closest('section')!
    const box = (el: Element) => {
        const { left, top, width, height } = el.getBoundingClientRect()
        const from = page.getBoundingClientRect()
        return { left: left - from.left - page.clientLeft, top: top - from.top - page.clientTop, width, height }
    }
    const bar = box(slot)
    const buttons = box(page.lastElementChild!)
    const peanut = box(mascot)
    return {
        width: page.clientWidth,
        height: page.clientHeight,
        top: box(slot.closest('[data-scene]')!).top,
        number: page.clientHeight * 0.62,
        slot: bar.top + bar.height / 2,
        turn: buttons.top + buttons.height / 2,
        home: { x: peanut.left + peanut.width * 0.528, y: bar.top + 4 },
        rider: peanut.height * 0.92,
    }
}

export function ReceiptScreen({
    facts: { total, activeDays },
    print,
    onPrinted,
    synth,
}: {
    facts: WrappedFacts
    print: Journey['print']
    onPrinted: () => void
    synth: (sound: (ctx: AudioContext) => void) => void
}) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    const printed = print === 'done'
    const slot = useRef<HTMLDivElement>(null)
    const mascot = useRef<HTMLDivElement>(null)
    const bill = useRef<HTMLDivElement>(null)
    const count = useRef<HTMLElement>(null)
    const sheets = useRef<(HTMLDivElement | null)[]>([])
    const printing = useRef(!printed)
    const sound = useRef(synth)
    const held = useRef(false)
    const [receipt, setReceipt] = useState<Receipt>()
    const [pose, setPose] = useState<Pose>('pointing-down')
    const [lifted, setLifted] = useState(false)
    useEffect(() => {
        sound.current = synth
        held.current = print === 'held'
    }, [synth, print])

    useLayoutEffect(() => {
        if (printed) return
        if (calm()) onPrinted()
        else setReceipt(planReceipt(total, measure(slot.current!, mascot.current!)))
    }, [printed, onPrinted, total])

    useLayoutEffect(() => {
        if (printed || !receipt) return
        const rider = mascot.current!
        const printer = slot.current!
        const number = new Intl.NumberFormat(locale)
        let elapsed = -150
        let shown = -1
        let nextClick = 0
        let last = { now: performance.now(), out: 0 }
        let frame = 0
        const step = (now: number) => {
            // In the background the app gets no frames, so a long gap must not skip the print.
            if (!held.current) elapsed += Math.min(now - last.now, 100)
            const state = receiptAt(receipt, Math.max(0, elapsed))
            const { phase, share, out } = state
            receipt.runs.forEach((run, i) => {
                const sheet = sheets.current[i]!
                const far = sheetAt(receipt, i, out)
                sheet.style.visibility = far === null ? 'hidden' : 'visible'
                if (far === null) return
                // The first lane is cut off at the printer, so it starts there.
                const y = i ? run.y : 0
                const back = sheetLength(run, receipt.line) - far
                sheet.style.transform = `translate(${run.x}px, ${y}px) rotate(${run.angle}deg) translate(-50%, ${-back}px)`
            })
            const ride = rideAt(receipt, out)
            rider.style.transform = `translate(${ride.x}px, ${ride.y}px) rotate(${ride.tilt}deg)`
            setPose(poseAt(receipt, state))
            if (out > receipt.grab) setLifted(true)
            const moves = Math.floor(share * total + 1e-6)
            if (moves !== shown) {
                shown = moves
                count.current!.textContent = number.format(moves)
                if (moves && now >= nextClick) {
                    sound.current((ctx) => click(ctx, share))
                    nextClick = now + 100 - 64 * share
                }
            }
            count.current!.dataset.phase = phase
            // Above 27 lines a second the printer shakes.
            printer.dataset.fast = String(out - last.out > (now - last.now) * 0.027 * receipt.line)
            last = { now, out }
            if (phase === 'done') onPrinted()
            else frame = requestAnimationFrame(step)
        }
        step(last.now)
        return () => {
            cancelAnimationFrame(frame)
            rider.style.transform = ''
            printer.dataset.fast = 'false'
        }
    }, [printed, receipt, total, locale, onPrinted])

    // On a short phone the card shrinks, so that its lower corner and shadow (16 px) end above the joke.
    useLayoutEffect(() => {
        const card = bill.current
        if (!card) return
        const room = card.parentElement!.clientHeight - (card.offsetTop - mascot.current!.offsetTop)
        card.style.scale = String(Math.min(1, (room - 16) / card.offsetHeight))
    }, [printed, total, locale])

    useEffect(() => {
        if (!printed || !printing.current) return
        printing.current = false
        sound.current(ding)
        if (!calm()) shootStarConfetti({ origin: { x: 0.5, y: 0.5 } })
    }, [printed])

    const written = total.toLocaleString(locale)
    const bananas = Math.min(150, Math.ceil(total / MOVES_PER_BANANA))
    const card = { '--per-row': Math.max(3, Math.ceil(Math.sqrt(bananas * 1.7))) } as CSSProperties
    const digits = { '--digits': written.length } as CSSProperties
    const face = printed ? 'cheering' : pose
    return (
        <>
            <h2 key={String(printed)} className={printed ? styles.landed : lifted ? styles.pushed : undefined}>
                {t(printed ? 'title.banana' : 'receipt')}
            </h2>
            <div className={styles.printer} data-printed={printed}>
                <div ref={mascot} className={styles.rider}>
                    <div className={lifted ? styles.lift : undefined}>
                        {poses.map((name) => (
                            <PeanutMascot
                                key={name}
                                pose={name}
                                fit="canvas"
                                className={`absolute inset-0 overflow-visible ${name === face ? '' : 'hidden'}`}
                            />
                        ))}
                    </div>
                </div>
                <div ref={slot} className={styles.slot} />
                {printed && (
                    <div ref={bill} className={styles.bill} style={digits}>
                        <div style={card}>
                            {Array.from({ length: bananas }, (_, i) => (
                                <Decal src="/wrapped/banana.webp" key={i} />
                            ))}
                        </div>
                        <strong>{written}</strong>
                        <small>
                            {t('count')}
                            <br />
                            {t('days', { count: activeDays })}
                        </small>
                        <b>{t('bananasLong', { count: Number((total / MOVES_PER_BANANA).toFixed(1)) })}</b>
                    </div>
                )}
            </div>
            {printed && <p>{t('line.banana')}</p>}
            {!printed && receipt && (
                <div aria-hidden>
                    {receipt.runs.map((run, i) => (
                        <div key={i} className={styles.lane} style={i ? undefined : { top: run.y }}>
                            <ReceiptSheet
                                run={run}
                                line={receipt.line}
                                ref={(el) => {
                                    sheets.current[i] = el
                                }}
                            />
                        </div>
                    ))}
                    <strong ref={count} className={styles.count} style={digits} />
                </div>
            )}
        </>
    )
}
