import { fillIn, resolveCardStrings } from '../strings'
import { cardName, cut, formatAmount, formatCardDate, TITLE_MAX } from '../format'
import type { CardLocale, CardResult, SubjectOf } from '../types'
import { defaultCard } from './default'

// the payments a receipt card names both people for; withdrawals, deposits and the rest get the site default
const PAYMENT_VERBS: ReadonlySet<SubjectOf<'receipt'>['verb']> = new Set(['send', 'request_payment', 'qr_payment'])

/**
 * A receipt (/receipt/<id>): T2, the paper slip with From, To, Date and the
 * total, once the payment is done and both people have a name. A QR payment
 * leaves the payer out: its payee can be a Pix key owner's real name, and the
 * card must not tie that person to a Peanut user in a chat. Anything else
 * (a pending or failed payment, a withdrawal, no amount, no date) gets the site
 * default. The card speaks the payer's language (ruling 2) and shows the date
 * only, because the backend stores no time zone (ruling 6).
 */
export function receiptCard(subject: SubjectOf<'receipt'>, locale: CardLocale): CardResult {
    const showsPayer = subject.verb !== 'qr_payment'
    const from = subject.from && cardName(subject.from)
    const to = subject.to && cardName(subject.to)
    if (
        subject.status !== 'done' ||
        !PAYMENT_VERBS.has(subject.verb) ||
        (showsPayer && !from) ||
        !to ||
        !subject.amount
    ) {
        return defaultCard({ kind: 'default' }, locale)
    }
    const { locale: cardLocale, strings } = resolveCardStrings('receipt', locale)
    const day = subject.date ? formatCardDate(subject.date, strings.common.monthsShort) : null
    if (!day) return defaultCard({ kind: 'default' }, locale)

    const { card } = strings
    const amount = formatAmount(subject.amount, cardLocale)
    const title = cut(
        showsPayer && from ? fillIn(card.title, { from, to, amount }) : fillIn(card.titleNoPayer, { to, amount }),
        TITLE_MAX
    )
    return {
        spec: {
            v: 1,
            audience: 'card',
            locale: cardLocale,
            alt: title,
            t: 'receipt',
            rows: [
                ...(showsPayer && from ? [{ label: card.from, value: from }] : []),
                { label: card.to, value: to },
                { label: card.date, value: day },
            ],
            totalLabel: card.total,
            total: amount,
            paid: card.paid,
        },
        title,
        description: fillIn(card.description, { day }),
        ogType: 'website',
    }
}
