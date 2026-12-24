import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { ArrowDown } from 'lucide-react'
import { Decal, Portrait, Stamps } from './Artwork'
import type { WrappedFacts } from './facts'
import { countryOptions, dualWeeks, isMoment, stamp, type Moment, type Scene, type Keepsake } from './story'
import styles from './wrapped.module.css'

export function Bananas({ count }: { count: number }) {
    const t = useTranslations('wrapped')
    return (
        <div>
            <div className={styles.bananas}>
                {Array.from({ length: Math.min(count, 12) }, (_, i) => (
                    <Decal src="/wrapped/banana.webp" key={i} />
                ))}
            </div>
            <strong>{t('fruitCount', { count })}</strong>
        </div>
    )
}

function useProof(facts: WrappedFacts) {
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

function Weeks({ facts }: { facts: WrappedFacts }) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
    const weeks = facts.weeks ?? []
    const dual = dualWeeks(facts) >= 3
    return (
        <>
            <h2>{t('weeks')}</h2>
            {dual && <p>{t('dualWeeks', { count: dualWeeks(facts) })}</p>}
            <div className={styles.weeks}>
                {weeks
                    .filter((w) => !dual || w.dual)
                    .map((w) => (
                        <div key={w.start}>
                            <span>
                                {w.countries.length
                                    ? w.countries.map((country) => {
                                          const path = stamp(country)
                                          return path ? (
                                              <span key={country} role="img" aria-label={country}>
                                                  <Decal src={path} />
                                              </span>
                                          ) : (
                                              <b key={country}>{country}</b>
                                          )
                                      })
                                    : '–'}
                            </span>
                            {date.format(new Date(w.start))}
                        </div>
                    ))}
            </div>
            <p>{t('weekLine')}</p>
        </>
    )
}

export function HighlightsScreen({
    scene,
    facts,
    advance,
    guessed,
}: {
    scene: Scene
    facts: WrappedFacts
    advance: (correct?: boolean) => void
    guessed: boolean
}) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    const proof = useProof(facts)
    if (isMoment(scene)) {
        return (
            <>
                <h2>{t(`title.${scene}`)}</h2>
                {scene === 'banana' ? <Bananas count={Math.floor(facts.total / 18)} /> : <Portrait moment={scene} />}
                <p>{scene === 'banana' ? t('scale') : scene === 'passport' ? t('line.passport') : proof(scene)}</p>
            </>
        )
    }
    if (scene === 'currencies')
        return (
            <>
                <h2>{t('currencies')}</h2>
                <strong className={styles.answer}>{t('both')}</strong>
                <Decal src="/residence-stickers/ar-mate.webp" className={styles.inlineArt} />
            </>
        )
    if (scene === 'weeks') return <Weeks facts={facts} />
    if (scene === 'quiz')
        return (
            <>
                <Decal src="/wrapped/world.webp" className={styles.inlineArt} />
                <h2>{t('quiz')}</h2>
                <p>{t('quizLine')}</p>
                <div className={styles.tools}>
                    {countryOptions(facts.countries.length).map((n) => (
                        <Button key={n} variant="secondary" onClick={() => advance(n === facts.countries.length)}>
                            {n}
                        </Button>
                    ))}
                </div>
            </>
        )
    if (scene === 'transfers')
        return (
            <>
                <h2>
                    {t('sent')} · {facts.sent}
                </h2>
                <Decal src="/wrapped/splitter.webp" className={styles.inlineArt} />
                <h2>
                    {t('received')} · {facts.received}
                </h2>
            </>
        )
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
    if (scene === 'scale')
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
                        <span key={i} style={{ height: Math.max(1, (100 * v) / peak) + '%' }} data-peak={v === peak} />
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
            <p>
                {guessed && t('correct') + ' '}
                {t('countries', { count: facts.countries.length })}
            </p>
        </>
    )
}
