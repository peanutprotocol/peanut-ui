import type { HistoryEntry } from '@/utils/history.utils'
import type { WrappedProfile, WrappedFacts } from './facts'

export const ME = 'user-me'
let seq = 0

export type Overrides = Omit<Partial<HistoryEntry>, 'extraData'> & { extraData?: HistoryEntry['extraData'] }

export function row(kind: string, overrides: Overrides = {}): HistoryEntry {
    seq++
    return {
        uuid: `row-${seq}`,
        type: 'TRANSACTION_INTENT',
        timestamp: new Date('2026-03-10T12:00:00Z'),
        amount: '10',
        chainId: '42161',
        tokenSymbol: 'USDC',
        tokenAddress: '0x0',
        status: 'COMPLETED',
        userRole: 'SENDER',
        senderAccount: { identifier: 'outside', type: 'bank', isUser: false },
        recipientAccount: { identifier: 'merchant', type: 'merchant', isUser: false },
        ...overrides,
        extraData: { kind, ...overrides.extraData },
    }
}

export const profile = (
    overrides: Partial<WrappedProfile> = {},
    createdAt = '2025-05-01T00:00:00Z'
): WrappedProfile => ({
    invitedBy: null,
    invitesSent: [],
    ...overrides,
    user: { userId: ME, createdAt, badges: [], ...overrides.user },
})

export const quiet: WrappedFacts = {
    total: 0,
    months: Array(12).fill(0),
    weeks: [],
    activeDays: 0,
    purchaseDays: 0,
    repeatVisits: 0,
    countries: [],
    cards: 0,
    qr: 0,
    bankIn: 0,
    bankOut: 0,
    cryptoIn: 0,
    peers: 0,
    sent: 0,
    received: 0,
    mutual: false,
    joins: 0,
    invited: false,
    badges: 0,
    joinedThisYear: false,
}
