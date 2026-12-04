import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { IntlWrapper } from '@/test-utils/intl'
import { serverFetch } from '@/utils/api-fetch'
import { captureMessage } from '@/utils/sentry-lazy'

// Release 171 chaos test: GET /users/username/:username answering 200 with
// `{}`, no `accounts` or a non-list `accounts` crashed the send screen on
// `accounts.find`. The real usePerson and usersApi run here over those bodies:
// the screen shows its "user not found" card.

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn(), captureException: jest.fn() }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('../DirectSendPage', () => ({ DirectSendPage: () => <span>send-flow</span> }))

import { DirectSendPageWrapper } from '../DirectSendPageWrapper'

const mockServerFetch = serverFetch as jest.MockedFunction<typeof serverFetch>
const jsonResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response

const renderWrapper = () => {
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
            <IntlWrapper>{children}</IntlWrapper>
        </QueryClientProvider>
    )
    render(<DirectSendPageWrapper username="alice" />, { wrapper })
}

beforeEach(() => jest.clearAllMocks())

it.each([
    ['an empty object', {}],
    ['no accounts', { userId: 'u1', username: 'alice' }],
    ['accounts that are not a list', { userId: 'u1', username: 'alice', accounts: {} }],
])(
    'shows "user not found" for %s',
    async (_, body) => {
        mockServerFetch.mockResolvedValue(jsonResponse(body))
        renderWrapper()
        // the person query retries a failed read twice before it settles
        expect(await screen.findByText('User not found', {}, { timeout: 6000 })).toBeInTheDocument()
        expect(screen.queryByText('send-flow')).not.toBeInTheDocument()
        expect(captureMessage).toHaveBeenCalledWith(
            'API contract error',
            expect.objectContaining({
                level: 'warning',
                extra: expect.objectContaining({ route: '/users/username/{username}', method: 'GET' }),
            })
        )
    },
    10_000
)

it('opens the send flow for a valid profile', async () => {
    mockServerFetch.mockResolvedValue(
        jsonResponse({ userId: 'u1', username: 'alice', accounts: [{ identifier: '0xa11ce', type: 'peanut-wallet' }] })
    )
    renderWrapper()
    expect(await screen.findByText('send-flow')).toBeInTheDocument()
})
