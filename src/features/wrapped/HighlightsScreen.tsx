import type { CSSProperties } from 'react'
import { useProof } from './AlbumScreen'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { addressCountryAlpha3 } from '@/components/AddWithdraw/bank-corridors'
import { Decal, Portrait, Stamps } from './Artwork'
import type { WrappedFacts } from './facts'
import { countryArt, countryOptions, dualWeeks, isMoment, stamp, type Scene } from './story'
import styles from './wrapped.module.css'

export function Bananas({ count }: { count: number }) {
    const t = useTranslations('wrapped')
    return (
        <div className={styles.bunch}>
            <div className={styles.bananas}>
                {Array.from({ length: Math.min(count, 12) }, (_, i) => (
                    <Decal src="/wrapped/banana.webp" key={i} />
                ))}
            </div>
            <strong>{t('fruitCount', { count })}</strong>
        </div>
    )
}

// With more weeks than this, the weeks without a country stay out.
const MOST_WEEKS = 30

function Weeks({ facts }: { facts: WrappedFacts }) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
    const dual = dualWeeks(facts) >= 3
    const all = (facts.weeks ?? []).filter((w) => !dual || w.dual)
    const weeks = dual || all.length <= MOST_WEEKS ? all : all.filter((w) => w.countries.length)
    // At most nine rows, so that the stickers stay large enough on a small phone.
    const columns = Math.max(5, Math.ceil(weeks.length / 9))
    const grid = { '--columns': columns, '--rows': Math.ceil(weeks.length / columns) } as CSSProperties
    return (
        <>
            <h2>{t('weeks')}</h2>
            {dual && <p>{t('dualWeeks', { count: dualWeeks(facts) })}</p>}
            <div className={styles.weeks} style={grid}>
                {weeks.map((w) => (
                    <div key={w.start}>
                        <span style={{ '--lines': Math.ceil(w.countries.length / 2) } as CSSProperties}>
                            {w.countries.length
                                ? w.countries.map((country) => {
                                      const path = countryArt(country)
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
    if (scene === 'class') {
        return (
            <>
                <h2>{t('welcome')}</h2>
                <Portrait moment="class" />
                <p>{t('welcomeLine')}</p>
            </>
        )
    }
    if (scene === 'debut' && facts.total === 1) {
        const country = facts.countries[0]
        const art = country && stamp(country)
        const month = facts.months.findIndex(Boolean)
        const date = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(
            Date.UTC(2026, month, 1)
        )
        // a private code has no name: the line then shows the month only
        const place =
            country && addressCountryAlpha3(country) && new Intl.DisplayNames(locale, { type: 'region' }).of(country)
        return (
            <>
                <h2>{facts.joinedThisYear ? t('firstPayment') : t('title.debut')}</h2>
                {art ? (
                    <div className={styles.portrait}>
                        <Decal src={art} className={styles.hero} />
                    </div>
                ) : (
                    <Portrait moment="debut" />
                )}
                <p>{[place, date].filter(Boolean).join(' · ')}</p>
            </>
        )
    }
    if (isMoment(scene)) {
        const joke = t(`line.${scene}`)
        // A passport count here would answer the quiz.
        const fact = scene === 'passport' ? joke : proof(scene)
        // The currencies page already told the dual joke.
        const punchline = fact !== joke && scene !== 'dual'
        return (
            <>
                <h2>{t(`title.${scene}`)}</h2>
                <Portrait moment={scene} />
                <div className="flex flex-col gap-2">
                    <p>{fact}</p>
                    {punchline && <p>{joke}</p>}
                </div>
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
                        <Button
                            key={n}
                            shape="square"
                            variant="secondary"
                            onClick={() => advance(n === facts.countries.length)}
                        >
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
                <p>{t('peak', { month: label, count: peak })}</p>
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
