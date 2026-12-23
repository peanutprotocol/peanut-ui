import { fillIn, resolveCardStrings } from '../strings'
import { cardName, cardNote, cut, formatAmount, TITLE_MAX } from '../format'
import type { CardLocale, CardResult, Money, SubjectOf } from '../types'
import { unreadableCard } from './default'
import { profileCard } from './profile'

type Request = SubjectOf<'request'>

/**
 * A request link (/<user>/<amount>, /pay/…, ?id=<request>, ?chargeId=<charge>),
 * in the requester's language (ruling 2). Plan section 3.2:
 * - closed before it was paid in full: the closed card, with the requester's
 *   name and no amount; paid in full (the API then closes it): M2 at 100 %;
 * - open, anything received: M2, the pot, with the goal and bar only when an
 *   amount was asked. A request shared in a group shows how far it got, and
 *   never names a payer (the API keeps payer names owner-only);
 * - open, an amount asked, nothing received: M1;
 * - open, no amount, nothing received: the requester's profile card (P).
 * A paid charge is a receipt: its loader returns a receipt subject.
 */
export function requestCard(subject: Request, locale: CardLocale): CardResult {
    const name = cardName(subject.requester)
    if (!name) return unreadableCard()
    const received = positive(subject.received)
    const asked = positive(subject.asked)
    // the API closes a request once it is paid off; paid in full still shows M2 at 100 % (plan 3.2)
    if (subject.status === 'closed' && !(received && asked && paidInFull(received, asked))) {
        return closedRequestCard(name, locale)
    }
    if (received) return potCard(subject, name, received, asked, locale)
    if (asked) return askCard(subject, name, asked, locale)
    return profileCard({ kind: 'profile', person: subject.requester, initiatorLocale: subject.initiatorLocale }, locale)
}

// under half a cent rounds to "USD 0", so it counts as no amount
const positive = (money?: Money): Money | undefined =>
    money && Math.round(Number(money.amount) * 100) > 0 ? money : undefined
const paidInFull = (received: Money, asked: Money): boolean =>
    received.currency === asked.currency && Number(received.amount) >= Number(asked.amount)

/** M1: one amount asked, nothing paid yet */
function askCard(subject: Request, name: string, asked: Money, locale: CardLocale): CardResult {
    const { locale: cardLocale, strings } = resolveCardStrings('request', locale)
    const { intro, cta, ctaSub, title: titleLine, description } = strings.card
    const amount = formatAmount(asked, cardLocale)
    const title = cut(fillIn(titleLine, { name, amount }), TITLE_MAX)
    const note = cardNote(subject.note)
    return {
        spec: {
            v: 1,
            audience: 'card',
            locale: cardLocale,
            alt: title,
            t: 'request',
            intro: fillIn(intro, { name }),
            amount,
            ...(note ? { note } : {}),
            cta,
            ctaSub,
        },
        title,
        description,
        ogType: 'website',
    }
}

/** M2: what came in so far, out of the amount asked when there is one */
function potCard(
    subject: Request,
    name: string,
    received: Money,
    asked: Money | undefined,
    locale: CardLocale
): CardResult {
    const { locale: cardLocale, strings } = resolveCardStrings('pot', locale)
    const { card, common } = strings
    // a paid-off request is closed: nobody can add a share any more
    const closed = subject.status === 'closed'
    const amount = formatAmount(received, cardLocale)
    // the loader gives both in one currency; a goal in another one could not fill a bar
    const goal = asked && asked.currency === received.currency ? formatAmount(asked, cardLocale) : undefined
    // anything received means someone paid, even when the API counts no payer (a bank transfer)
    const count = Math.max(1, subject.payers ?? 0)
    const payers = fillIn(count === 1 ? card.payersOne : card.payersOther, { count: String(count) })
    const title = cut(
        goal ? fillIn(card.title, { name, amount, goal }) : fillIn(card.titleNoGoal, { name, amount }),
        TITLE_MAX
    )
    return {
        spec: {
            v: 1,
            audience: 'card',
            locale: cardLocale,
            alt: title,
            t: 'pot',
            intro: fillIn(card.intro, { name }),
            amount,
            // a request paid in full shows a full bar, never a receipt (plan 3.2)
            ...(goal && asked
                ? {
                      goal: fillIn(card.goal, { goal }),
                      progress: Math.min(1, Number(received.amount) / Number(asked.amount)),
                  }
                : {}),
            payers,
            cta: closed ? common.openPeanut : card.cta,
        },
        title,
        description: closed ? `${payers}.` : fillIn(card.description, { payers }),
        ogType: 'website',
    }
}

/** A request the requester closed before it was paid in full: no amount, no payer */
function closedRequestCard(name: string, locale: CardLocale): CardResult {
    const { locale: cardLocale, strings } = resolveCardStrings('requestClosed', locale)
    const title = cut(strings.card.title, TITLE_MAX)
    const line = fillIn(strings.card.line, { name })
    return {
        spec: {
            v: 1,
            audience: 'card',
            locale: cardLocale,
            alt: title,
            t: 'closed',
            title,
            line,
            cta: strings.common.openPeanut,
        },
        title,
        description: line,
        ogType: 'website',
    }
}
