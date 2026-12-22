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
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { IntlWrapper } from '@/test-utils/intl'

const SENDER = 'user-sender'
const OTHER = 'user-other'
const PUB_KEY = '0x00000000000000000000000000000000000000a1'

let mockUserId: string | undefined
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        userId: mockUserId,
        user: mockUserId ? { user: { userId: mockUserId }, accounts: [] } : null,
        isFetchingUser: false,
        userFetchError: null,
        invitedUsernamesSet: new Set(),
    }),
    useOptionalAuth: () => null,
}))
jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn(), serverFetch: jest.fn() }))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn() }),
    useSearchParams: () => new URLSearchParams({ id: PUB_KEY, kind: 'SEND_LINK' }),
}))
jest.mock('@/hooks/usePrimaryNameServer', () => ({ usePrimaryNameServer: () => ({ primaryName: undefined }) }))
jest.mock('@/hooks/useActivationStatus', () => ({ useActivationStatus: () => ({ isActivated: false }) }))
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ fetchBalance: jest.fn() }) }))
jest.mock('@/components/Claim/useClaimLink', () => ({ __esModule: true, default: () => ({}) }))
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
const linkEntry = (senderIdentifier: string) => ({
    uuid: PUB_KEY,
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
    extraData: { kind: 'SEND_LINK', parentSendLinkPubKey: PUB_KEY, contractVersion: 'v4.4', depositIdx: 7 },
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

const open = (page: React.ReactElement) =>
    render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <ToastProvider>{page}</ToastProvider>
        </QueryClientProvider>,
        { wrapper: IntlWrapper }
    )

const DEVICE_NOTE = /device where you created it/i

beforeEach(() => {
    jest.clearAllMocks()
    keepSendLinkPassword(PUB_KEY, 'link-password')
    // the API answers by viewer: anyone but the sender gets the public side
    jest.mocked(apiFetch).mockImplementation(
        async () =>
            ({
                ok: true,
                status: 200,
                json: async () => linkEntry(mockUserId === SENDER ? SENDER : '0xSenderWallet'),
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
