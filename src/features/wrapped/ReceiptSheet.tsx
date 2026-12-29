import type { CSSProperties, Ref } from 'react'
import { Decal } from './Artwork'
import { MOVES_PER_BANANA, PAPER_WIDTH, sheetLength, type Receipt, type Run } from './receiptRoute'
import styles from './wrapped.module.css'

const SHADOW = 5

/** One straight run of the receipt: ruled paper with a banana beside every 18 lines, counted from its loose end. */
export function ReceiptSheet({ run, line, ref }: { run: Run; line: Receipt['line']; ref: Ref<HTMLDivElement> }) {
    const height = sheetLength(run, line)
    const banana = MOVES_PER_BANANA * line
    const angle = (run.angle * Math.PI) / 180
    // The sheet turns, its shadow must not.
    const x = SHADOW * (Math.cos(angle) + Math.sin(angle))
    const y = SHADOW * (Math.cos(angle) - Math.sin(angle))
    const style = {
        width: PAPER_WIDTH * 100 + '%',
        height,
        boxShadow: `${x}px ${y}px var(--color-border-default)`,
        '--line': line + 'px',
        '--banana': banana + 'px',
        '--shadow': Math.min(0, x) + 'px',
    } as CSSProperties
    return (
        <div ref={ref} className={styles.sheet} style={style}>
            {Array.from({ length: Math.ceil(height / banana) }, (_, i) => (
                <span key={i} style={{ bottom: i * banana }}>
                    <Decal src="/wrapped/banana.webp" />
                </span>
            ))}
        </div>
    )
}
