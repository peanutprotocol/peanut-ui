/**
 * Home Activity after onboarding (TASK-25133 smoke, Aleks 30 Nov 2026): a verification row sits at its
 * own time among the payments, as the ID check's row does on production. A newer payment shows above
 * it; nothing pins it to the top.
 */
import React from 'react'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl as render } from '@/test-utils/intl'
import type { HistoryEntry } from '@/hooks/useTransactionHistory'
import type { ActivityStatusRow } from '@/features/home/homeVerification'
import { HomeMotion } from '@/components/Global/AppShell/motion'
import HomeHistory from '../HomeHistory'

let mockHistory: {
    refetch?: typeof mockRefetch
    dataUpdatedAt?: number
    data: { entries: HistoryEntry[] }
    isLoading: false
    isError: boolean
    error: Error | null
}
const mockRefetch = jest.fn()
let mockRows: ActivityStatusRow[] = []
let mockLiveEntries: HistoryEntry[] = []
let mockOnHistoryEntry: (entry: HistoryEntry) => void
const mockCompleteEntry = jest.fn(async (entry: HistoryEntry) => entry)
const mockInteractions = {}
// no ID check row here: its own placement is production's and is not under test
const mockAuth = {
    user: {
        user: { userId: 'user-1', username: 'me', isActivated: true, badges: [] },
        identityVerification: { status: 'not_started' },
    },
    fetchUser: jest.fn(),
}

jest.mock('@/hooks/useTransactionHistory', () => ({ useTransactionHistory: () => mockHistory }))
jest.mock('@/features/home/useVerificationActivityRows', () => ({ useVerificationActivityRows: () => mockRows }))
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))
jest.mock('@/utils/history.utils', () => ({
    ...jest.requireActual('@/utils/history.utils'),
    completeHistoryEntry: (entry: HistoryEntry) => mockCompleteEntry(entry),
}))
jest.mock('@/hooks/useWebSocket', () => ({
    useWebSocket: ({ onHistoryEntry }: { onHistoryEntry: (entry: HistoryEntry) => void }) => {
        mockOnHistoryEntry = onHistoryEntry
        return { historyEntries: mockLiveEntries }
    },
}))
jest.mock('@/hooks/useUserInteractions', () => ({ useUserInteractions: () => ({ interactions: mockInteractions }) }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/hooks/useTransactionDetailsDrawer', () => ({
    useTransactionDetailsDrawer: () => ({
        isTransactionSelected: () => false,
        openTransactionDetails: jest.fn(),
        closeTransactionDetails: jest.fn(),
    }),
}))
jest.mock('@/components/TransactionDetails/transactionTransformer', () => ({
    mapTransactionDataForDrawer: (entry: HistoryEntry) => ({
        transactionDetails: { id: entry.uuid, userName: entry.uuid, amount: 1, status: entry.status?.toLowerCase() },
        transactionCardType: 'send',
    }),
}))
jest.mock('@/components/TransactionDetails/TransactionCard', () => ({
    __esModule: true,
    default: ({ transaction, arriving }: { transaction: { id: string; status: string }; arriving?: boolean }) => (
        <div data-testid="activity" data-status={transaction.status} data-arriving={arriving}>
            {transaction.id}
        </div>
    ),
}))
jest.mock('@/features/home/components/VerificationActivityRow', () => ({
    VerificationActivityRow: ({ row }: { row: ActivityStatusRow }) => (
        <div data-testid="activity">{row.kind === 'card' ? 'card' : row.account.currency}</div>
    ),
}))

const payment = (uuid: string, timestamp: string) =>
    ({
        uuid,
        timestamp,
        type: 'DIRECT_SEND',
        userRole: 'SENDER',
        recipientAccount: { userId: 'user-2' },
        status: 'COMPLETED',
        amount: '1.06',
        extraData: {},
    }) as unknown as HistoryEntry

const BRL_REFUSED = { kind: 'account', account: { currency: 'BRL', transfer: true }, word: 'not_approved' } as const
const CARD_REFUSED = { kind: 'card', word: 'not_approved' } as const

async function activityOrder(entries: HistoryEntry[], rows: ActivityStatusRow[]): Promise<string[]> {
    mockHistory = { data: { entries }, isLoading: false, isError: false, error: null }
    mockRows = rows
    render(
        <QueryClientProvider client={new QueryClient()}>
            <HomeHistory />
        </QueryClientProvider>
    )
    await waitFor(() => expect(screen.getAllByTestId('activity')).toHaveLength(entries.length + rows.length))
    return screen.getAllByTestId('activity').map((row) => row.textContent ?? '')
}

describe('a verification row in Home Activity', () => {
    it('a payment newer than the row shows above it', async () => {
        const order = await activityOrder(
            [payment('payment', '2026-11-30T12:00:00.000Z')],
            [{ ...BRL_REFUSED, since: '2026-11-29T10:00:00.000Z' }]
        )
        expect(order).toEqual(['payment', 'BRL'])
    })

    it('a row newer than the payment shows above it', async () => {
        const order = await activityOrder(
            [payment('payment', '2026-11-30T12:00:00.000Z')],
            [{ ...BRL_REFUSED, since: '2026-11-30T13:00:00.000Z' }]
        )
        expect(order).toEqual(['BRL', 'payment'])
    })

    it('a row the API sends without a time never sits above newer activity', async () => {
        const order = await activityOrder([payment('payment', '2026-11-30T12:00:00.000Z')], [BRL_REFUSED, CARD_REFUSED])
        expect(order).toEqual(['payment', 'BRL', 'card'])
    })
})

function activityFeed(client = new QueryClient()) {
    const memory = {}
    return function feed(
        entries: HistoryEntry[],
        {
            rows = [],
            error = null,
            onHome = true,
            read,
            balance,
        }: { balance?: bigint; read?: number; rows?: ActivityStatusRow[]; error?: Error | null; onHome?: boolean } = {}
    ) {
        mockHistory = {
            refetch: mockRefetch,
            dataUpdatedAt: read,
            data: { entries },
            isLoading: false,
            isError: !!error,
            error,
        }
        mockRows = rows
        return (
            <QueryClientProvider client={client}>
                <HomeMotion.Provider value={memory}>
                    <HomeHistory username="me" onHome={onHome} settledBalance={balance} />
                </HomeMotion.Provider>
            </QueryClientProvider>
        )
    }
}

it('checks Activity once if the regular wallet read finds a change without a recent Activity update', async () => {
    const feed = activityFeed()
    const read = Date.now() - 30_000
    const old = payment('earlier', '2026-11-30T12:00:00.000Z')
    mockRefetch.mockClear()
    const view = render(feed([old], { read, balance: 100n }))
    await screen.findByText('earlier')
    view.rerender(feed([old], { read }))
    view.rerender(feed([old], { read, balance: 100n }))
    expect(mockRefetch).not.toHaveBeenCalled()
    view.rerender(feed([old], { read, balance: 120n }))
    expect(mockRefetch).toHaveBeenCalledTimes(1)
    view.rerender(feed([old], { read, balance: 120n }))
    view.rerender(feed([old], { read: Date.now(), balance: 121n }))
    expect(mockRefetch).toHaveBeenCalledTimes(1)
})

it('does not call an older row a new arrival when another row leaves the list', async () => {
    const feed = activityFeed()
    const gone = payment('gone', '2026-11-30T14:00:00.000Z')
    const stays = payment('stays', '2026-11-30T13:00:00.000Z')
    const tail = payment('old', '2026-11-30T12:00:00.000Z')
    const view = render(feed([gone, stays]))
    await screen.findByText('stays')
    view.rerender(feed([stays, tail]))
    expect(await screen.findByText('old')).toHaveAttribute('data-arriving', 'false')
})

it('emphasizes just the latest settled row even for consecutive arrivals on an empty Home', async () => {
    const feed = activityFeed()
    const first = payment('deposit', '2026-11-30T12:00:00.000Z')
    const second = payment('charge', '2026-11-30T13:00:00.000Z')
    const third = payment('newer', '2026-11-30T14:00:00.000Z')
    const view = render(feed([]))
    view.rerender(feed([first]))
    expect(await screen.findByText('deposit')).toHaveAttribute('data-arriving', 'true')
    view.rerender(feed([third, second, first]))
    expect(await screen.findByText('newer')).toHaveAttribute('data-arriving', 'true')
    expect(screen.getByText('charge')).toHaveAttribute('data-arriving', 'false')
    expect(screen.getByText('deposit')).toHaveAttribute('data-arriving', 'false')
})

it('shows a cached payment on the first frame back without replaying its arrival', () => {
    const feed = activityFeed()
    const cached = payment('cached', '2026-11-30T12:00:00.000Z')
    const first = render(feed([cached]))
    first.unmount()
    const commits: (string | null | undefined)[] = []
    render(
        <React.Profiler
            id="return"
            onRender={() => commits.push(screen.queryByText('cached')?.getAttribute('data-arriving'))}
        >
            {feed([cached])}
        </React.Profiler>
    )
    expect(commits[0]).toBe('false')
})

it('highlights only a newly settled payment even when a more recent one is first', async () => {
    const newer = payment('newer', '2026-11-30T13:00:00.000Z')
    const older = payment('older', '2026-11-30T12:00:00.000Z')
    const feed = activityFeed()
    const home = render(feed([newer, { ...older, status: 'PENDING' }]))
    await waitFor(() => expect(screen.getAllByTestId('activity')).toHaveLength(2))
    expect(screen.getByText('older')).toHaveAttribute('data-arriving', 'false')
    home.rerender(feed([newer, older]))
    await waitFor(() => expect(screen.getByText('older')).toHaveAttribute('data-arriving', 'true'))
    expect(screen.getByText('newer')).toHaveAttribute('data-arriving', 'false')
    fireEvent(
        screen.getByText('older'),
        Object.assign(new Event('animationend', { bubbles: true }), { animationName: 'app-arrival' })
    )
    expect(screen.getByText('older')).toHaveAttribute('data-arriving', 'false')
    home.rerender(feed([newer]))
    await waitFor(() => expect(screen.queryByText('older')).toBeNull())
    home.rerender(feed([newer, older]))
    expect(await screen.findByText('older')).toHaveAttribute('data-arriving', 'false')
})

it('does not animate an old payment exposed by a verification row leaving the five-row preview', async () => {
    const entries = Array.from({ length: 5 }, (_, i) => payment('payment-' + i, `2026-11-30T12:0${i}:00.000Z`))
    const feed = activityFeed()
    const home = render(feed(entries, { rows: [{ ...BRL_REFUSED, since: '2026-11-30T13:00:00.000Z' }] }))
    expect(await screen.findAllByTestId('activity')).toHaveLength(5)
    expect(screen.queryByText('payment-0')).toBeNull()
    home.rerender(feed(entries))
    expect(await screen.findByText('payment-0')).toHaveAttribute('data-arriving', 'false')
    expect(screen.getAllByTestId('activity')).toHaveLength(5)
})

it('does not consume Home’s new payment on the signed-in user’s public profile', async () => {
    const feed = activityFeed()
    const existing = payment('existing', '2026-11-30T12:00:00.000Z')
    const next = [payment('new', '2026-11-30T13:00:00.000Z'), existing]
    const home = render(feed([existing]))
    await screen.findByText('existing')
    home.unmount()
    const profile = render(feed(next, { onHome: false }))
    expect(await screen.findByText('new')).toHaveAttribute('data-arriving', 'false')
    profile.unmount()
    render(feed(next))
    expect(await screen.findByText('new')).toHaveAttribute('data-arriving', 'true')
})

it('does not replay an interrupted arrival when a failed refresh recovers', async () => {
    const feed = activityFeed()
    const existing = payment('existing', '2026-11-30T12:00:00.000Z')
    const next = [payment('new', '2026-11-30T13:00:00.000Z'), existing]
    const home = render(feed([existing]))
    await screen.findByText('existing')
    home.rerender(feed(next))
    expect(await screen.findByText('new')).toHaveAttribute('data-arriving', 'true')
    home.rerender(feed(next, { error: Object.assign(new Error('timeout'), { name: 'ConnectionTimeoutError' }) }))
    expect(screen.queryByTestId('activity')).toBeNull()
    home.rerender(feed(next))
    expect(await screen.findByText('new')).toHaveAttribute('data-arriving', 'false')
})

it('consumes an arrival when motion is reduced, even if motion is enabled again', async () => {
    const original = window.matchMedia
    const preference = new EventTarget()
    let reduced = false
    window.matchMedia = (query) =>
        Object.assign(original(query), {
            matches: reduced,
            addEventListener: preference.addEventListener.bind(preference),
            removeEventListener: preference.removeEventListener.bind(preference),
        })
    try {
        const feed = activityFeed()
        const existing = payment('existing', '2026-11-30T12:00:00.000Z')
        const next = [payment('new', '2026-11-30T13:00:00.000Z'), existing]
        const home = render(feed([existing]))
        await screen.findByText('existing')
        home.rerender(feed(next))
        expect(await screen.findByText('new')).toHaveAttribute('data-arriving', 'true')
        reduced = true
        act(() => {
            preference.dispatchEvent(new Event('change'))
        })
        expect(screen.getByText('new')).toHaveAttribute('data-arriving', 'false')
        const another = [payment('last', '2026-11-30T14:00:00.000Z'), ...next]
        home.rerender(feed(another))
        expect(await screen.findByText('last')).toHaveAttribute('data-arriving', 'false')
        reduced = false
        act(() => {
            preference.dispatchEvent(new Event('change'))
        })
        home.rerender(feed(another))
        expect(screen.getByText('last')).toHaveAttribute('data-arriving', 'false')
    } finally {
        window.matchMedia = original
    }
})

it('keeps the latest status when two updates for one payment carry its original timestamp', async () => {
    const completed = payment('new deposit', '2026-11-30T12:00:00.000Z')
    const pending = { ...completed, status: 'PENDING' } as HistoryEntry
    const feed = activityFeed()
    const view = render(feed([pending]))
    expect(await screen.findByText('new deposit')).toHaveAttribute('data-arriving', 'false')
    try {
        // useWebSocket prepends the newest message.
        mockLiveEntries = [completed, pending]
        view.rerender(feed([pending]))
        await waitFor(() => expect(screen.getByText('new deposit')).toHaveAttribute('data-arriving', 'true'))
        expect(screen.getAllByTestId('activity')).toHaveLength(1)
    } finally {
        mockLiveEntries = []
    }
})

it.each([
    ['PENDING', 'COMPLETED', 'true'],
    ['COMPLETED', 'REFUNDED', 'false'],
])('a newer server response replaces a %s push with %s', async (pushed, actual, arrive) => {
    const original = payment('card', '2026-11-30T12:00:00.000Z')
    const event = { ...original, status: pushed } as HistoryEntry
    const feed = activityFeed()
    const page = render(feed([], { read: 1 }))
    try {
        mockOnHistoryEntry(event)
        mockLiveEntries = [event]
        page.rerender(feed([], { read: 1 }))
        await waitFor(() => expect(screen.getByText('card')).toHaveAttribute('data-status', pushed.toLowerCase()))
        page.rerender(feed([{ ...original, status: actual } as HistoryEntry], { read: 2 }))
        await waitFor(() => expect(screen.getByText('card')).toHaveAttribute('data-status', actual.toLowerCase()))
        expect(screen.getByText('card')).toHaveAttribute('data-arriving', arrive)
        expect(screen.getAllByTestId('activity')).toHaveLength(1)
    } finally {
        mockLiveEntries = []
    }
})

it('never waits for a superseded deposit quote before showing another transfer', async () => {
    const stale = payment('old deposit', '2026-11-30T12:00:00.000Z')
    const refund = { ...stale, status: 'REFUNDED' } as HistoryEntry
    const fresh = payment('new transfer', '2026-11-30T12:01:00.000Z')
    const feed = activityFeed()
    const page = render(feed([], { read: 1 }))
    try {
        mockOnHistoryEntry(stale)
        mockLiveEntries = [stale]
        page.rerender(feed([], { read: 1 }))
        expect(await screen.findByText('old deposit')).toHaveAttribute('data-status', 'completed')
        mockCompleteEntry.mockImplementation((entry) =>
            entry === stale ? new Promise<HistoryEntry>(() => {}) : Promise.resolve(entry)
        )
        page.rerender(feed([refund], { read: 2 }))
        mockOnHistoryEntry(fresh)
        mockLiveEntries = [fresh, stale]
        page.rerender(feed([refund], { read: 2 }))
        expect(await screen.findByText('new transfer')).toHaveAttribute('data-arriving', 'true')
        expect(screen.getByText('old deposit')).toHaveAttribute('data-status', 'refunded')
    } finally {
        mockLiveEntries = []
        mockCompleteEntry.mockImplementation(async (entry) => entry)
    }
})
