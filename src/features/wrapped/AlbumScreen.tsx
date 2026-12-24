import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Decal } from './Artwork'
import type { WrappedFacts } from './facts'
import { dualWeeks, type Moment, type Keepsake } from './story'
import styles from './wrapped.module.css'

export function useProof(facts: WrappedFacts) {
    const t = useTranslations('wrapped')
    return (moment: Moment) => {
        switch (moment) {
            case 'tap':
                return t('cardCount', { count: facts.cards })
            case 'qr':
                return t('qrCount', { count: facts.qr })
            case 'host':
            case 'relay':
                return t('joinCount', { count: facts.joins })
            case 'dual':
                return t('dualWeeks', { count: dualWeeks(facts) })
            case 'regular':
                return t('visits', { count: facts.repeatVisits ?? 0 })
            case 'passport':
                return t('countries', { count: facts.countries.length })
            case 'crypto':
                return t('cryptoCount', { count: facts.cryptoIn })
            case 'collector':
                return t('badgeCount', { count: facts.badges })
            case 'banana':
                return t('fruitCount', { count: Math.floor(facts.total / 18) })
            default:
                return t(`line.${moment}`)
        }
    }
}

export function Album({ items, facts }: { items: Keepsake[]; facts: WrappedFacts }) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    const [selected, select] = useState(0)
    const proof = useProof(facts)
    const reason = (item: Keepsake) =>
        'country' in item
            ? t('countryReason', {
                  country: new Intl.DisplayNames(locale, { type: 'region' }).of(item.country) ?? item.country,
              })
            : proof(item.moment)
    return (
        <>
            <h2>{t('album')}</h2>
            <div className={styles.album}>
                {items.map((item, i) => (
                    <button
                        key={item.src}
                        aria-pressed={i === selected}
                        onClick={() => select(i)}
                        aria-label={reason(item)}
                    >
                        <Decal src={item.src} />
                    </button>
                ))}
            </div>
            <p aria-live="polite">{reason(items[selected])}</p>
        </>
    )
}
