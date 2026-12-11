/**
 * The screen a request ends on. The API stops serving a request once the provider holds none of the user's
 * accounts on it, so the read after a send can answer 404 (TASK-25775): the flow's own send still ends on
 * Answers sent, and only a request this flow did not send reads as closed. Made-up data only.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { renderWithIntl } from '@/test-utils/intl'
import type { InformationRequest } from '@/services/information-requests.types'
import { InformationRequestFlow } from '../components/InformationRequestFlow'
import { INFORMATION_REQUEST_QUERY_KEY } from '../useInformationRequestFlow'

jest.mock('@/context/authContext', () => ({ useAuth: () => ({ userId: 'user-1', fetchUser: jest.fn() }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: jest.fn() }) }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title }: { title: string }) => <h1>{title}</h1>,
}))

const mockFetchRequest = jest.fn()
const mockSendAnswers = jest.fn()
jest.mock('@/services/information-requests', () => ({
    fetchInformationRequest: (id: string) => mockFetchRequest(id),
    sendInformationRequestAnswers: (request: unknown, answers: unknown) => mockSendAnswers(request, answers),
}))

const REQUEST: InformationRequest = {
    id: 'req-1',
    provider: 'bridge',
    state: 'open',
    deadline: '2027-01-04T00:00:00.000Z',
    onExpiry: 'close_request',
    itemCount: 1,
    version: 'v1',
    submission: null,
    items: [{ id: 'funds', template: 'source_of_funds', question: 'Where?', answerKinds: ['text'] }],
}

function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithIntl(
        <QueryClientProvider client={client}>
            <NuqsTestingAdapter searchParams="?request=req-1&step=send" hasMemory>
                <InformationRequestFlow />
            </NuqsTestingAdapter>
        </QueryClientProvider>
    )
    return client
}

beforeEach(() => {
    jest.clearAllMocks()
    window.sessionStorage.clear()
    window.sessionStorage.setItem(
        'peanut:informationRequestDraft:user-1:req-1',
        JSON.stringify({ version: REQUEST.version, texts: { funds: 'From my salary' }, updatedAt: Date.now() })
    )
})

it('ends on Answers sent when the request is gone on the read after its send', async () => {
    mockFetchRequest.mockResolvedValue(REQUEST)
    mockSendAnswers.mockResolvedValue({ kind: 'sent' })
    const client = setup()

    fireEvent.click(await screen.findByTestId('information-request-send'))
    await screen.findByTestId('information-request-sent')

    // fetchInformationRequest answers null for a 404
    mockFetchRequest.mockResolvedValue(null)
    await act(() => client.refetchQueries({ queryKey: [INFORMATION_REQUEST_QUERY_KEY] }))
    await waitFor(() => expect(mockFetchRequest).toHaveBeenCalledTimes(2))
    expect(screen.getByTestId('information-request-sent')).toBeInTheDocument()
    expect(screen.queryByTestId('information-request-status-closed')).not.toBeInTheDocument()
})

it('reads as closed when the request is gone and this flow sent nothing', async () => {
    mockFetchRequest.mockResolvedValue(null)
    setup()
    expect(await screen.findByTestId('information-request-status-closed')).toBeInTheDocument()
})
