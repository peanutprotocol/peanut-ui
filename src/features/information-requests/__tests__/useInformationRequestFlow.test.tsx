import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import type { ReactNode } from 'react'
import type { InformationRequest, ItemAnswer } from '@/services/information-requests.types'
import { useInformationRequestFlow } from '../useInformationRequestFlow'

const mockFetchUser = jest.fn()
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ userId: 'user-1', fetchUser: mockFetchUser }),
}))

const mockFetchRequest = jest.fn()
const mockSendAnswers = jest.fn()
jest.mock('@/services/information-requests', () => ({
    fetchInformationRequest: (id: string) => mockFetchRequest(id),
    sendInformationRequestAnswers: (request: unknown, answers: unknown) => mockSendAnswers(request, answers),
}))

/** Made-up request: one typed answer and one document. */
const REQUEST: InformationRequest = {
    id: 'req-1',
    provider: 'bridge',
    state: 'open',
    deadline: '2027-01-04T00:00:00.000Z',
    onExpiry: 'close_request',
    itemCount: 2,
    version: 'v1',
    submission: null,
    items: [
        { id: 'funds', template: 'source_of_funds', question: 'Where?', answerKinds: ['text'] },
        { id: 'address', template: 'proof_of_address', question: 'Add a bill.', answerKinds: ['document'] },
    ],
}

const DRAFT_KEY = 'peanut:informationRequestDraft:user-1:req-1'
const pdf = (name: string) => new File(['%PDF'], name, { type: 'application/pdf' })

function setup(search = '?request=req-1') {
    const urls: UrlUpdateEvent[] = []
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
            <NuqsTestingAdapter searchParams={search} onUrlUpdate={(event) => urls.push(event)} hasMemory>
                {children}
            </NuqsTestingAdapter>
        </QueryClientProvider>
    )
    return { ...renderHook(() => useInformationRequestFlow(), { wrapper }), urls }
}

beforeEach(() => {
    jest.clearAllMocks()
    window.sessionStorage.clear()
    mockFetchRequest.mockResolvedValue(REQUEST)
})

describe('useInformationRequestFlow', () => {
    it('opens the first item of the request the URL names', async () => {
        const { result } = setup()
        await waitFor(() => expect(result.current.request).toBeDefined())
        expect(mockFetchRequest).toHaveBeenCalledWith('req-1')
        expect(result.current.step).toEqual({ kind: 'item', index: 0 })
        expect(result.current.items.map((item) => item.id)).toEqual(['funds', 'address'])
    })

    it('keeps the typed answer in session storage and the step alone in the URL', async () => {
        const { result, urls } = setup()
        await waitFor(() => expect(result.current.request).toBeDefined())
        act(() => result.current.setText('funds', 'From my salary'))
        act(() => result.current.goTo({ kind: 'item', index: 1 }))
        expect(JSON.parse(window.sessionStorage.getItem(DRAFT_KEY)!).texts).toEqual({ funds: 'From my salary' })
        await waitFor(() => expect(urls.length).toBeGreaterThan(0))
        for (const { queryString } of urls) expect(queryString).not.toContain('salary')
        expect(urls.at(-1)!.searchParams.get('step')).toBe('2')
    })

    it('restores the typed answer after a reload of the session', async () => {
        window.sessionStorage.setItem(
            DRAFT_KEY,
            JSON.stringify({ texts: { funds: 'From my sister' }, updatedAt: Date.now() })
        )
        const { result } = setup()
        await waitFor(() => expect(result.current.texts).toEqual({ funds: 'From my sister' }))
    })

    it('refuses a file the provider does not take and holds three files an item', async () => {
        const { result } = setup()
        await waitFor(() => expect(result.current.request).toBeDefined())
        act(() => result.current.addFiles('address', [new File(['x'], 'notes.docx', { type: 'application/msword' })]))
        expect(result.current.fileError).toEqual({ itemId: 'address', problem: 'wrong_type' })
        expect(result.current.files.address).toBeUndefined()
        act(() => result.current.addFiles('address', [pdf('1.pdf'), pdf('2.pdf'), pdf('3.pdf'), pdf('4.pdf')]))
        expect(result.current.fileError).toBeNull()
        expect(result.current.files.address.map((file) => file.name)).toEqual(['1.pdf', '2.pdf', '3.pdf'])
        act(() => result.current.removeFile('address', 0))
        expect(result.current.files.address.map((file) => file.name)).toEqual(['2.pdf', '3.pdf'])
    })

    it('sends every answer once, then forgets the draft and shows the result', async () => {
        mockSendAnswers.mockResolvedValue({ kind: 'sent' })
        const { result, urls } = setup('?request=req-1&step=send')
        await waitFor(() => expect(result.current.request).toBeDefined())
        const statement = pdf('statement.pdf')
        act(() => result.current.setText('funds', 'from my sister'))
        act(() => result.current.addFiles('address', [statement]))
        await act(async () => {
            await result.current.send.mutateAsync()
        })
        expect(mockSendAnswers).toHaveBeenCalledTimes(1)
        const [request, answers] = mockSendAnswers.mock.calls[0] as [InformationRequest, Record<string, ItemAnswer>]
        expect(request.version).toBe('v1')
        expect(answers).toEqual({ funds: { text: 'from my sister' }, address: { files: [statement] } })
        expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull()
        expect(mockFetchUser).toHaveBeenCalled()
        await waitFor(() => expect(urls.at(-1)!.searchParams.get('step')).toBe('sent'))
        expect(result.current.step).toEqual({ kind: 'sent' })
    })

    it('keeps the answers and the step when the send fails', async () => {
        mockSendAnswers.mockResolvedValue({ kind: 'failed' })
        const { result } = setup('?request=req-1&step=send')
        await waitFor(() => expect(result.current.request).toBeDefined())
        act(() => result.current.setText('funds', 'from my sister'))
        await act(async () => {
            await result.current.send.mutateAsync()
        })
        expect(result.current.step).toEqual({ kind: 'send' })
        expect(result.current.texts).toEqual({ funds: 'from my sister' })
        expect(mockFetchUser).not.toHaveBeenCalled()
    })
})
