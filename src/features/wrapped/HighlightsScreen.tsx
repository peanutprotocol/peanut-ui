import { useLocale, useTranslations } from 'next-intl'
import { Decal, Stamps } from './Artwork'
import type { WrappedFacts } from './facts'
import type { Scene } from './story'
import styles from './wrapped.module.css'

export function Bananas({ total }: { total: number }) {
    const t = useTranslations('wrapped')
    const n = Math.floor(total / 18)
    return (
        <div>
            <div className={styles.bananas}>
                {Array.from({ length: Math.min(n, 12) }, (_, i) => (
                    <Decal src="/wrapped/banana.webp" key={i} />
                ))}
            </div>
            <strong>{t('bananas', { count: n })}</strong>
        </div>
    )
}

export function HighlightsScreen({ scene, facts }: { scene: Scene; facts: WrappedFacts }) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    if (scene === 'count')
        return (
            <>
                <h2>{t('count')}</h2>
                <strong className={styles.number}>{facts.total.toLocaleString(locale)}</strong>
                <p>{t('days', { count: facts.activeDays })}</p>
            </>
        )
    if (scene === 'months') {
        const peak = Math.max(...facts.months)
        const label = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(
            Date.UTC(2026, facts.months.indexOf(peak), 1)
        )
        return (
            <>
                <h2>{t('months')}</h2>
                <div className={styles.bars} aria-hidden>
                    {facts.months.map((v, i) => (
                        <span key={i} style={{ height: `${Math.max(1, (100 * v) / peak)}%` }} data-peak={v === peak} />
                    ))}
                </div>
                <p>
                    {label} · {peak}
                </p>
            </>
        )
    }
    return (
        <>
            <h2>{t('stamps')}</h2>
            <Stamps countries={facts.countries} />
            <p>{t('merchants')}</p>
        </>
    )
}
