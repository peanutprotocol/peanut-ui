import { useTranslations } from 'next-intl'
import { ArrowDown } from 'lucide-react'
import { Decal } from './Artwork'
import type { WrappedFacts } from './facts'
import styles from './wrapped.module.css'

export function ReceiptScreen({
    scene,
    facts,
    advance,
}: {
    scene: 'receipt' | 'printing' | 'scale'
    facts: WrappedFacts
    advance: () => void
}) {
    const t = useTranslations('wrapped')
    if (scene === 'receipt')
        return (
            <>
                <h2>{t('receipt')}</h2>
                <button
                    className={styles.receipt}
                    onClick={() => advance()}
                    onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId)
                        e.currentTarget.dataset.start = String(e.clientY)
                    }}
                    onPointerMove={(e) => {
                        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                        const drag = Math.max(0, Math.min(70, e.clientY - Number(e.currentTarget.dataset.start)))
                        e.currentTarget.style.translate = '0 ' + drag + 'px'
                    }}
                    onLostPointerCapture={(e) => {
                        e.currentTarget.style.translate = ''
                    }}
                >
                    <b>{t('year')}</b>
                    {!!facts.cards && <span>{t('cardCount', { count: facts.cards })}</span>}
                    {!!facts.qr && <span>{t('qrCount', { count: facts.qr })}</span>}
                    <span>
                        {t('count')} · {facts.total}
                    </span>
                    <ArrowDown aria-hidden />
                    {t('print')}
                </button>
                <p>{t('receiptLine')}</p>
            </>
        )
    if (scene === 'printing')
        return (
            <>
                <div className={styles.paper} aria-hidden>
                    {Array.from({ length: 36 }, (_, i) => (
                        <span key={i}>
                            {(i % 18) + 1}
                            {' ·'.repeat(14)}
                        </span>
                    ))}
                </div>
                <h2 className={styles.printing}>{t('printing')}</h2>
            </>
        )
    return (
        <>
            <h2>{t('scale')}</h2>
            <div className={styles.measure}>
                <div>
                    {Array.from({ length: 18 }, (_, i) => (
                        <span key={i}>{i + 1}</span>
                    ))}
                </div>
                <Decal src="/wrapped/banana.webp" />
            </div>
        </>
    )
}
