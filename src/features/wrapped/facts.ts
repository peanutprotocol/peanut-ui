import { validatePixKey } from '@/utils/withdraw.utils'
import { addressCountryAlpha2 } from '@/components/AddWithdraw/bank-corridors'
import { WRAPPED_BADGE } from '@/constants/badges.consts'
import type { IUserProfile } from '@/interfaces/interfaces'
import {
    dedupeHistoryEntriesByUuid,
    EHistoryUserRole,
    isTestTransaction,
    type HistoryEntry,
} from '@/utils/history.utils'
import { ENTRY_END, YEAR_END } from './season'

/** The signed-in user's 2026 recap. No amounts, names or ids leave this module. */
export interface WrappedFacts {
    total: number
    months: number[]
    weeks?: { start: string; countries: string[]; dual: boolean }[]
    activeDays: number
    purchaseDays: number
    repeatVisits?: number
    countries: string[]
    cards: number
    qr: number
    bankIn: number
    bankOut: number
    cryptoIn: number
    peers: number
    sent?: number
    received?: number
    mutual: boolean
    joins: number
    invited: boolean
    badges: number
    joinedThisYear: boolean
}

export type WrappedProfile = Pick<IUserProfile, 'invitedBy' | 'invitesSent'> & {
    user: Pick<IUserProfile['user'], 'userId' | 'createdAt' | 'badges'>
}

export const YEAR_START = Date.UTC(2026, 0, 1)
export const LAST_DAY = Date.UTC(2026, 11, 31)

const COMPLETED = new Set<string>([
    'COMPLETED',
    'completed',
    'CLAIMED',
    'PAYMENT_PROCESSED',
    'payment_processed',
    'approved',
])

/** The requester sees the individual payments inside the request's rollup instead. */
const PEER_KINDS = new Set(['DIRECT_TRANSFER', 'P2P_SEND', 'P2P_REQUEST_FULFILL', 'SEND_LINK', 'SEND_LINK_CLAIM'])
const CARD_KINDS = new Set(['CARD_SPEND_AUTH', 'CARD_SPEND_CLEAR'])

// Only infer a country from an unambiguous QR currency.
const QR_CURRENCY_COUNTRY: Record<string, string> = { ARS: 'AR', BRL: 'BR', COP: 'CO', MXN: 'MX', CLP: 'CL', PEN: 'PE' }

const BETA_BADGE = 'BETA_TESTER'

function timeOf(value: Date | string | undefined): number {
    return value === undefined ? NaN : new Date(value).getTime()
}

export function inYear(value: Date | string | undefined): boolean {
    const t = timeOf(value)
    return t >= YEAR_START && t < YEAR_END
}

type Account = HistoryEntry['recipientAccount'] | undefined

function peerId(account: Account): string | null {
    if (!account?.isUser) return null
    return account.userId || account.identifier || (account.username ? `@${account.username.toLowerCase()}` : null)
}

function isTestRow(account: Account): boolean {
    return [account?.username, account?.fullName, account?.identifier].some(isTestTransaction)
}

function purchaseCountry(entry: HistoryEntry, kind: string): string | null {
    if (CARD_KINDS.has(kind)) {
        const code = addressCountryAlpha2(entry.extraData?.merchantCountry)
        return code && code !== 'XX' && code !== 'ZZ' && /^[A-Z]{2}$/.test(code) ? code : null
    }
    if (entry.extraData?.paymentMethod === 'PIX') return 'BR'
    return QR_CURRENCY_COUNTRY[entry.currency?.code?.toUpperCase() ?? ''] ?? null
}

type Row =
    | { type: 'peer'; peer: string | null; outgoing: boolean }
    | { type: 'card' | 'qr'; country: string | null; key: string }
    | { type: 'pixSend' | 'bankIn' | 'bankOut' | 'cryptoIn' | 'cryptoOut' }

function monday(date: Date) {
    const start = new Date(date)
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7))
    return start.toISOString().slice(0, 10)
}

// Activity may default currency.code to USD for display. Only a local card charge
// or an explicit bank leg can prove dollars. Crypto valuations never qualify.
function fiatCurrency(type: Row['type'], entry: HistoryEntry) {
    const x = entry.extraData
    if (type === 'card') {
        return Number(x?.cardLocalAmount) > 0 ? x?.cardLocalCurrency?.toUpperCase() : undefined
    }
    if (type !== 'bankIn' && type !== 'bankOut' && type !== 'qr') return
    const code = entry.currency?.code?.toUpperCase()
    // Bridge projects the actual fiat source on deposits and the destination on withdrawals.
    const bank =
        (type === 'bankIn' && x?.bridgeFlow === 'ONRAMP') || (type === 'bankOut' && x?.bridgeFlow === 'OFFRAMP')
    return Number(entry.currency?.amount) > 0 && (code === 'ARS' || bank) ? code : undefined
}

function classify(entry: HistoryEntry, viewerId: string): Row | null {
    const kind = entry.extraData?.kind ?? ''
    const x = entry.extraData
    if (!COMPLETED.has(entry.status) || entry.cancelledAt) return null
    if (x?.isRefund || x?.refundInFlight || x?.pixReturned || x?.isRequestPotRollup || entry.isRequestLink) return null
    if (Number(entry.amount) < 0) return null
    const outgoing = entry.userRole === EHistoryUserRole.SENDER
    if (!outgoing && entry.userRole !== EHistoryUserRole.RECIPIENT) return null
    const counterparty = outgoing ? entry.recipientAccount : entry.senderAccount
    if (isTestRow(counterparty)) return null
    const other = peerId(counterparty)
    // Reclaimed links are self-transfers. A deposit from your own bank still counts.
    const self = other === viewerId

    // On the sender's row COMPLETED only confirms escrow. Match Activity's claim check.
    if (kind === 'SEND_LINK' && outgoing && entry.status !== 'CLAIMED' && !entry.claimedAt) return null
    if (PEER_KINDS.has(kind)) return self ? null : { type: 'peer', peer: other, outgoing }
    if (CARD_KINDS.has(kind)) {
        // Rain settles the original auth in place. Approval alone is still a hold.
        if (!outgoing || entry.status.toUpperCase() !== 'COMPLETED') return null
        if (x?.intentStatus && x.intentStatus !== 'COMPLETED') return null
        // Both legs of a card spend share the same Rain id.
        const key = x?.parentRainTxId || x?.rainTransactionId || entry.uuid
        return { type: 'card', country: purchaseCountry(entry, kind), key: `card:${key}` }
    }
    if (kind === 'QR_PAY') {
        // A PEANUT QR_PAY funds the provider's payment. Only the provider row counts.
        if (!outgoing || x?.provider === 'PEANUT') return null
        // Without a lookup the recipient can instead be the key itself, truncated to 25 chars.
        const payee = entry.recipientAccount
        const name = payee?.identifier?.trim() ?? ''
        if (
            payee?.fullName ||
            (x?.paymentMethod === 'PIX' && (validatePixKey(name).valid || /\S@|^\S{25}$/.test(name)))
        )
            return { type: 'pixSend' }
        return { type: 'qr', country: purchaseCountry(entry, kind), key: entry.uuid }
    }
    // Exclude non-crediting micro-deposits.
    if (kind === 'ONRAMP') return !outgoing && !x?.depositKind ? { type: 'bankIn' } : null
    if (kind === 'OFFRAMP') return outgoing ? { type: 'bankOut' } : null
    if (kind === 'CRYPTO_DEPOSIT') {
        // Activity marks zero-value test deposits even when the sender has a regular name.
        if (String(entry.amount) === '0' || x?.usdAmount === '0') return null
        return outgoing || self ? null : { type: 'cryptoIn' }
    }
    if (kind === 'CRYPTO_WITHDRAW') return self ? null : { type: outgoing ? 'cryptoOut' : 'cryptoIn' }
    return null
}

// Requires a complete feed. Count only completed activity in 2026, by UTC day.
export function computeWrappedFacts(entries: HistoryEntry[], profile: WrappedProfile, asOf = Date.now()): WrappedFacts {
    const viewerId = profile.user.userId
    const months = Array<number>(12).fill(0)
    const days = new Set<string>()
    const purchaseDays = new Set<string>()
    const weeks = new Map<string, { countries: Set<string>; currencies: Set<string> }>()
    const merchantDays = new Map<string, Set<string>>()
    const countries = new Set<string>()
    const seen = new Set<string>()
    const sentTo = new Set<string>()
    const receivedFrom = new Set<string>()
    const counts = { cards: 0, qr: 0, bankIn: 0, bankOut: 0, cryptoIn: 0, sent: 0, received: 0 }
    let total = 0

    function record(timestamp: string | Date, row: Row, entry?: HistoryEntry) {
        if (!inYear(timestamp)) return
        if ('key' in row) {
            if (seen.has(row.key)) return
            seen.add(row.key)
        }
        // The hours between UTC midnight and YEAR_END belong to December 31.
        const date = new Date(Math.min(timeOf(timestamp), LAST_DAY))
        const day = date.toISOString().slice(0, 10)
        total++
        months[date.getUTCMonth()]++
        days.add(day)
        const start = monday(date)
        const week = weeks.get(start) ?? { countries: new Set<string>(), currencies: new Set<string>() }
        weeks.set(start, week)
        const currency = entry && fiatCurrency(row.type, entry)
        if (currency) week.currencies.add(currency)
        if (row.type === 'card') {
            const name = entry?.extraData?.merchantName?.trim().toLowerCase()
            if (name) {
                const visits = merchantDays.get(name) ?? new Set<string>()
                visits.add(day)
                merchantDays.set(name, visits)
            }
        }
        switch (row.type) {
            case 'peer':
                counts[row.outgoing ? 'sent' : 'received']++
                if (row.peer) (row.outgoing ? sentTo : receivedFrom).add(row.peer)
                break
            case 'card':
            case 'qr':
                counts[row.type === 'card' ? 'cards' : 'qr']++
                purchaseDays.add(day)
                if (row.country) {
                    countries.add(row.country)
                    week.countries.add(row.country)
                }
                break
            case 'bankIn':
            case 'bankOut':
            case 'cryptoIn':
                counts[row.type]++
                break
        }
    }

    // A pot can span pages. Deduplicate payments, not their parent link.
    const charges = entries.flatMap((entry) =>
        entry.userRole === EHistoryUserRole.RECIPIENT &&
        entry.extraData?.kind === 'P2P_REQUEST_FULFILL' &&
        (entry.isRequestLink || entry.extraData.isRequestPotRollup)
            ? (entry.charges ?? [])
            : []
    )
    for (const charge of dedupeHistoryEntriesByUuid(charges)) {
        if (charge.status !== 'COMPLETED') continue
        const payment = charge.payments?.find((p) => p.status === 'SUCCESSFUL')
        if (!payment) continue
        const payer = payment.payerAccount
        if (payer?.userId === viewerId || isTestTransaction(payer?.user?.username)) continue
        record(payment.createdAt, { type: 'peer', peer: payer?.userId ?? null, outgoing: false })
    }

    for (const entry of dedupeHistoryEntriesByUuid(entries)) {
        const row = classify(entry, viewerId)
        if (row) record(entry.timestamp, row, entry)
    }

    const peers = new Set([...sentTo, ...receivedFrom])
    const joinedThisYear = inYear(profile.user.createdAt)
    // invitesSent has no join dates, so only a 2026 member's friends count, and a few who join in January count too.
    const joins =
        joinedThisYear && asOf >= YEAR_START && asOf < ENTRY_END
            ? profile.invitesSent.filter((invite) => !!invite.inviteeUsername).length
            : 0

    return {
        total,
        months,
        weeks: [...weeks]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([start, week]) => ({
                start,
                countries: [...week.countries].sort(),
                dual: week.currencies.has('ARS') && week.currencies.has('USD'),
            })),
        repeatVisits: Math.max(0, ...Array.from(merchantDays.values(), (visits) => visits.size)),
        activeDays: days.size,
        purchaseDays: purchaseDays.size,
        countries: [...countries].sort(),
        ...counts,
        peers: peers.size,
        mutual: [...sentTo].some((peer) => receivedFrom.has(peer)),
        joins,
        // the api sends invitedBy only for a personal invite, never for a system code
        invited: !!profile.invitedBy,
        // a Wrapped badge comes out of these facts, so it must not change them
        badges: (profile.user.badges ?? []).filter(
            (b) =>
                b.isVisible !== false &&
                b.code !== BETA_BADGE &&
                !b.code.startsWith(WRAPPED_BADGE) &&
                inYear(b.earnedAt)
        ).length,
        joinedThisYear,
    }
}
