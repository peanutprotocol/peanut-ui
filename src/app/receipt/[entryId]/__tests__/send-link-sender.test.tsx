/**
 * Who may cancel a sent link from its receipt (TASK-26228).
 *
 * A device keeps a link's password after its sender signs out, and the API
 * gives a viewer who is not a participant the sender's side of the receipt. So
 * the next account on that device holds everything a cancel needs, and a cancel
 * pays whoever is signed in. Both receipt pages run here with the real password
 * store, transformer and receipt; only the network and the wallet are faked.
 */
import React from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { IntlWrapper } from '@/test-utils/intl'

const SENDER = 'user-sender'
const OTHER = 'user-other'
const PUB_KEY = '0x00000000000000000000000000000000000000a1'
const OTHER_PUB_KEY = '0x00000000000000000000000000000000000000b2'

let mockUserId: string | undefined
let mockEntryId = PUB_KEY
const mockCancelLinkAndClaim = jest.fn()
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        userId: mockUserId,
        user: mockUserId
            ? { user: { userId: mockUserId }, accounts: [{ type: 'peanut-wallet', identifier: '0xwallet' }] }
            : null,
        isFetchingUser: false,
        userFetchError: null,
        invitedUsernamesSet: new Set(),
    }),
    useOptionalAuth: () => null,
}))
jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn(), serverFetch: jest.fn() }))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn() }),
    useSearchParams: () => new URLSearchParams({ id: mockEntryId, kind: 'SEND_LINK' }),
}))
jest.mock('@/hooks/usePrimaryNameServer', () => ({ usePrimaryNameServer: () => ({ primaryName: undefined }) }))
jest.mock('@/hooks/useActivationStatus', () => ({ useActivationStatus: () => ({ isActivated: false }) }))
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ fetchBalance: jest.fn() }) }))
jest.mock('@/components/Claim/useClaimLink', () => ({
    __esModule: true,
    default: () => ({ cancelLinkAndClaim: mockCancelLinkAndClaim }),
}))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('@/components/Global/QRCodeWrapper', () => ({
    __esModule: true,
    default: ({ url }: { url: string }) => <div data-testid="link-qr">{url}</div>,
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/0_Bruddle/PageContainer', () => ({
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

import NativeReceiptPage from '@/app/(mobile-ui)/receipt/page'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import { apiFetch } from '@/utils/api-fetch'
import type { HistoryEntry } from '@/utils/history.utils'
import { keepSendLinkPassword } from '@/utils/send-link-password'
import { OwnerReceiptView } from '../OwnerReceiptView'

/** GET /history/:id: the sender's side carries their user id, and only their own read has it. */
const linkEntry = (senderIdentifier: string, pubKey = PUB_KEY) => ({
    uuid: pubKey,
    type: 'TRANSACTION_INTENT',
    status: 'pending',
    amount: '20.00',
    tokenSymbol: 'USDC',
    tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    chainId: '42161',
    userRole: 'SENDER',
    timestamp: '2026-08-01T10:00:00.000Z',
    senderAccount: { identifier: senderIdentifier, type: 'peanut-wallet', isUser: true },
    recipientAccount: { identifier: '', type: 'address', isUser: false },
    extraData: { kind: 'SEND_LINK', parentSendLinkPubKey: pubKey, contractVersion: 'v4.4', depositIdx: 7 },
})

const PAGES = [
    [
        'web',
        () => (
            <OwnerReceiptView
                entryId={PUB_KEY}
                kind="SEND_LINK"
                serverDetails={mapTransactionDataForDrawer(linkEntry('') as unknown as HistoryEntry).transactionDetails}
            />
        ),
    ],
    ['app', () => <NativeReceiptPage />],
] as const

const open = (page: React.ReactElement) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const tree = (ui: React.ReactElement) => (
        <QueryClientProvider client={client}>
            <ToastProvider>{ui}</ToastProvider>
        </QueryClientProvider>
    )
    const view = render(tree(page), { wrapper: IntlWrapper })
    return { ...view, show: (ui: React.ReactElement) => view.rerender(tree(ui)) }
}

const DEVICE_NOTE = /device where you created it/i

beforeEach(() => {
    jest.clearAllMocks()
    mockEntryId = PUB_KEY
    keepSendLinkPassword(PUB_KEY, 'link-password')
    keepSendLinkPassword(OTHER_PUB_KEY, 'other-password')
    // the API answers by viewer: anyone but the sender gets the public side
    jest.mocked(apiFetch).mockImplementation(
        async (path) =>
            ({
                ok: true,
                status: 200,
                json: async () =>
                    linkEntry(
                        mockUserId === SENDER ? SENDER : '0xSenderWallet',
                        String(path).includes(OTHER_PUB_KEY) ? OTHER_PUB_KEY : PUB_KEY
                    ),
            }) as Response
    )
})

describe.each(PAGES)('a pending sent link on the %s receipt', (_name, page) => {
    it('the sender can share and cancel it', async () => {
        mockUserId = SENDER
        open(page())

        expect(await screen.findByRole('button', { name: /cancel link/i })).toBeEnabled()
        expect(screen.getByRole('button', { name: /share link/i })).toBeInTheDocument()
        expect(screen.getByTestId('link-qr')).toHaveTextContent('#p=link-password')
        expect(screen.queryByText(DEVICE_NOTE)).toBeNull()
    })

    it('another account on the same device gets no link, and no way to take the money', async () => {
        mockUserId = OTHER
        const { container } = open(page())

        await waitFor(() => expect(screen.getByText(DEVICE_NOTE)).toBeInTheDocument())
        expect(screen.queryByRole('button', { name: /cancel link/i })).toBeNull()
        expect(screen.queryByRole('button', { name: /share link/i })).toBeNull()
        expect(container.innerHTML).not.toContain('link-password')
    })
})

it('on the web, a link claimed since the last visit never comes back as pending from the cache', async () => {
    mockUserId = SENDER
    const claimed = { ...linkEntry(''), status: 'CLAIMED' }
    const page = (entry: ReturnType<typeof linkEntry>) => (
        <OwnerReceiptView
            entryId={PUB_KEY}
            kind="SEND_LINK"
            serverDetails={mapTransactionDataForDrawer(entry as unknown as HistoryEntry).transactionDetails}
        />
    )
    const { show } = open(page(linkEntry('')))
    expect(await screen.findByRole('button', { name: /cancel link/i })).toBeEnabled()
    show(<></>)

    // the second visit: the server knows, and this browser's own read has not landed yet
    let land!: (response: Response) => void
    jest.mocked(apiFetch).mockReturnValue(new Promise((resolve) => (land = resolve)))
    show(page(claimed))
    expect(screen.queryByRole('button', { name: /cancel link/i })).toBeNull()
    expect(screen.queryByTestId('link-qr')).toBeNull()

    // and it does read again, instead of trusting the cached entry
    expect(apiFetch).toHaveBeenCalledTimes(2)
    await act(async () =>
        land({ ok: true, status: 200, json: async () => ({ ...linkEntry(SENDER), status: 'CLAIMED' }) } as Response)
    )
    expect(screen.queryByRole('button', { name: /cancel link/i })).toBeNull()
})

it('in the app, going back from a cancelled link to another one still offers its cancel', async () => {
    mockUserId = SENDER
    mockCancelLinkAndClaim.mockResolvedValue('0xhash')
    const linkShown = (password: string) =>
        waitFor(() => expect(screen.getByTestId('link-qr')).toHaveTextContent(`#p=${password}`))

    // the first receipt has to be loaded already: a loading state would remount it
    mockEntryId = OTHER_PUB_KEY
    const { show } = open(<NativeReceiptPage />)
    await linkShown('other-password')

    mockEntryId = PUB_KEY
    show(<NativeReceiptPage />)
    await linkShown('link-password')
    fireEvent.click(screen.getByRole('button', { name: /cancel link/i }))
    const confirm = await screen.findByRole('dialog')
    fireEvent.click(within(confirm).getByRole('button', { name: /cancel/i }))
    expect(await screen.findByRole('button', { name: /^cancelled$/i, hidden: true })).toBeDisabled()

    // back changes the query only, so the page itself stays mounted
    mockEntryId = OTHER_PUB_KEY
    show(<NativeReceiptPage />)
    await linkShown('other-password')
    expect(screen.getByRole('button', { name: /cancel link/i, hidden: true })).toBeEnabled()
})
