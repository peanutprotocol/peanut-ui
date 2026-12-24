import { addressCountryAlpha2 } from '@/components/AddWithdraw/bank-corridors'
import type { IUserProfile } from '@/interfaces/interfaces'
import {
    dedupeHistoryEntriesByUuid,
    EHistoryUserRole,
    isTestTransaction,
    type HistoryEntry,
} from '@/utils/history.utils'

/** The signed-in user's 2026 recap. Counts only: no amounts, names or ids leave this module. */
export interface WrappedFacts {
    total: number
    months: number[]
    activeDays: number
    purchaseDays: number
    countries: string[]
    cards: number
    qr: number
    bankIn: number
    bankOut: number
    cryptoIn: number
    peers: number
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
export const YEAR_END = Date.UTC(2027, 0, 1)

/** Statuses where the money moved for good. Pending, failed, cancelled, refunded and returned rows stay out. */
const COMPLETED = new Set<string>(['COMPLETED', 'completed', 'CLAIMED', 'PAYMENT_PROCESSED', 'approved'])

/** Person-to-person kinds. A request pot rollup is a link, not a payment, and is skipped before this. */
const PEER_KINDS = new Set(['DIRECT_TRANSFER', 'P2P_SEND', 'P2P_REQUEST_FULFILL', 'SEND_LINK', 'SEND_LINK_CLAIM'])
const CARD_KINDS = new Set(['CARD_SPEND_AUTH', 'CARD_SPEND_CLEAR'])

/** QR rails whose currency belongs to one country. EUR and USD do not, so they give no country. */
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

/** The strongest identity a history account carries: a Peanut user's id (a user account's identifier is the user id). */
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
        return code && /^[A-Z]{2}$/.test(code) ? code : null
    }
    if (entry.extraData?.paymentMethod === 'PIX') return 'BR'
    return QR_CURRENCY_COUNTRY[entry.currency?.code?.toUpperCase() ?? ''] ?? null
}

/** A row's role in the recap, or null when it is no completed transaction of the viewer's own. */
type Row =
    | { type: 'peer'; peer: string | null; outgoing: boolean }
    | { type: 'card' | 'qr'; country: string | null; key: string }
    | { type: 'pixSend' | 'bankIn' | 'bankOut' | 'cryptoIn' | 'cryptoOut' }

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
    // a peer or crypto move whose other side is the viewer's own Peanut account (a reclaimed link) moved nothing.
    // Bank ramps are left alone: their other side is the user's own bank account by design.
    const self = other === viewerId

    if (PEER_KINDS.has(kind)) return self ? null : { type: 'peer', peer: other, outgoing }
    if (CARD_KINDS.has(kind)) {
        if (!outgoing) return null
        // a settled spend can show its authorization and its clearing; both carry the same Rain transaction
        const key = x?.parentRainTxId || x?.rainTransactionId || entry.uuid
        return { type: 'card', country: purchaseCountry(entry, kind), key: `card:${key}` }
    }
    if (kind === 'QR_PAY') {
        if (!outgoing) return null
        // a looked-up Pix key names its owner: money sent to a person, not a purchase
        if (entry.recipientAccount?.fullName) return { type: 'pixSend' }
        return { type: 'qr', country: purchaseCountry(entry, kind), key: entry.uuid }
    }
    // a verification micro-deposit or a below-minimum deposit credits nothing of its own
    if (kind === 'ONRAMP') return !outgoing && !x?.depositKind ? { type: 'bankIn' } : null
    if (kind === 'OFFRAMP') return outgoing ? { type: 'bankOut' } : null
    if (kind === 'CRYPTO_DEPOSIT') return outgoing || self ? null : { type: 'cryptoIn' }
    if (kind === 'CRYPTO_WITHDRAW') return self ? null : { type: outgoing ? 'cryptoOut' : 'cryptoIn' }
    // card funding, rewards, refunds, chargebacks, reversals and unknown kinds are no activity of the user
    return null
}

/**
 * The 2026 recap from the viewer's history rows and profile. Pure: the caller decides the rows cover the year.
 * Every count is of completed transactions in UTC 2026; a signal the data cannot prove stays 0 or false.
 */
export function computeWrappedFacts(entries: HistoryEntry[], profile: WrappedProfile): WrappedFacts {
    const viewerId = profile.user.userId
    const months = Array<number>(12).fill(0)
    const days = new Set<string>()
    const purchaseDays = new Set<string>()
    const countries = new Set<string>()
    const seen = new Set<string>()
    const sentTo = new Set<string>()
    const receivedFrom = new Set<string>()
    const counts = { cards: 0, qr: 0, bankIn: 0, bankOut: 0, cryptoIn: 0 }
    let total = 0

    for (const entry of dedupeHistoryEntriesByUuid(entries)) {
        if (!inYear(entry.timestamp)) continue
        const row = classify(entry, viewerId)
        if (!row) continue
        if ('key' in row) {
            if (seen.has(row.key)) continue
            seen.add(row.key)
        }
        const date = new Date(entry.timestamp)
        const day = date.toISOString().slice(0, 10)
        total++
        months[date.getUTCMonth()]++
        days.add(day)
        switch (row.type) {
            case 'peer':
                if (row.peer) (row.outgoing ? sentTo : receivedFrom).add(row.peer)
                break
            case 'card':
            case 'qr':
                counts[row.type === 'card' ? 'cards' : 'qr']++
                purchaseDays.add(day)
                if (row.country) countries.add(row.country)
                break
            case 'bankIn':
            case 'bankOut':
            case 'cryptoIn':
                counts[row.type]++
                break
        }
    }

    const peers = new Set([...sentTo, ...receivedFrom])
    const joinedThisYear = inYear(profile.user.createdAt)
    // invitesSent has no join dates: every invitee of a 2026 account joined in 2026, older accounts stay unknown (0)
    const joins = joinedThisYear ? profile.invitesSent.filter((invite) => !!invite.inviteeUsername).length : 0

    return {
        total,
        months,
        activeDays: days.size,
        purchaseDays: purchaseDays.size,
        countries: [...countries].sort(),
        ...counts,
        peers: peers.size,
        mutual: [...sentTo].some((peer) => receivedFrom.has(peer)),
        joins,
        // the api sends invitedBy only for a personal invite, never for a system code
        invited: !!profile.invitedBy,
        badges: (profile.user.badges ?? []).filter((b) => b.isVisible !== false && b.code !== BETA_BADGE).length,
        joinedThisYear,
    }
}

/**
 * Whether the loaded pages reach back past 2026-01-01. Pages arrive newest first; open request links repeat on
 * every page whatever their age, so they never prove the year is covered.
 */
export function historyCoversYear(pages: { entries: HistoryEntry[]; hasMore: boolean }[]): boolean {
    if (pages.length === 0) return false
    if (!pages[pages.length - 1].hasMore) return true
    return pages.some((page) =>
        page.entries.some((entry) => !entry.isRequestLink && timeOf(entry.timestamp) < YEAR_START)
    )
}
