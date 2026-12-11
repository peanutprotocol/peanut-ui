import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import type { ReactNode } from 'react'
import type { InformationRequest, ItemAnswer } from '@/services/information-requests.types'
import { forgetAllInformationRequestDrafts, sweepExpiredInformationRequestDrafts } from '../answerTextDraft'
import { useInformationRequestFlow } from '../useInformationRequestFlow'

const mockFetchUser = jest.fn()
let mockUserId: string | undefined = 'user-1'
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ userId: mockUserId, fetchUser: mockFetchUser }),
}))

const mockFetchRequest = jest.fn()
const mockSendAnswers = jest.fn()
const mockImageSize = jest.fn()
jest.mock('../imageSize', () => ({ imageSize: (file: Blob) => mockImageSize(file) }))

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
const FIELDS_DRAFT_KEY = 'peanut:informationRequestFieldsDraft:user-1:req-1'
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
    mockUserId = 'user-1'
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

    it('restores the typed answer after a reload of the session when version matches and discards stale versions', async () => {
        window.sessionStorage.setItem(
            DRAFT_KEY,
            JSON.stringify({ version: 'v1', texts: { funds: 'From my sister' }, updatedAt: Date.now() })
        )
        const { result, unmount } = setup()
        await waitFor(() => expect(result.current.texts).toEqual({ funds: 'From my sister' }))
        unmount()

        window.sessionStorage.setItem(
            DRAFT_KEY,
            JSON.stringify({ version: 'v0', texts: { funds: 'Stale draft' }, updatedAt: Date.now() })
        )
        const { result: staleResult } = setup()
        await waitFor(() => expect(staleResult.current.request).toBeDefined())
        expect(staleResult.current.texts).toEqual({})
        expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull()
    })

    it('honors per-item maxFiles cap when adding files', async () => {
        mockFetchRequest.mockResolvedValue({
            ...REQUEST,
            items: [{ ...REQUEST.items[1], maxFiles: 2 }],
        })
        const { result } = setup()
        await waitFor(() => expect(result.current.request).toBeDefined())
        await act(() => result.current.addFiles('address', [pdf('1.pdf'), pdf('2.pdf'), pdf('3.pdf')]))
        expect(result.current.files.address.map((file) => file.name)).toEqual(['1.pdf', '2.pdf'])
    })

    it('refuses a file the provider does not take and holds three files an item', async () => {
        const { result } = setup()
        await waitFor(() => expect(result.current.request).toBeDefined())
        await act(() =>
            result.current.addFiles('address', [new File(['x'], 'notes.docx', { type: 'application/msword' })])
        )
        expect(result.current.fileError).toEqual({ itemId: 'address', problem: 'wrong_type' })
        expect(result.current.files.address).toBeUndefined()
        await act(() => result.current.addFiles('address', [pdf('1.pdf'), pdf('2.pdf'), pdf('3.pdf'), pdf('4.pdf')]))
        expect(result.current.fileError).toBeNull()
        expect(result.current.files.address.map((file) => file.name)).toEqual(['1.pdf', '2.pdf', '3.pdf'])
        act(() => result.current.removeFile('address', 0))
        expect(result.current.files.address.map((file) => file.name)).toEqual(['2.pdf', '3.pdf'])
    })

    it('refuses a JPG or PNG too small to read when it is picked; HEIC goes to the API', async () => {
        const { result } = setup()
        await waitFor(() => expect(result.current.request).toBeDefined())
        mockImageSize.mockResolvedValueOnce({ width: 120, height: 400 })
        await act(() => result.current.addFiles('address', [new File(['x'], 'scan.png', { type: 'image/png' })]))
        expect(result.current.fileError).toEqual({ itemId: 'address', problem: 'image_too_small' })
        expect(result.current.files.address).toBeUndefined()
        mockImageSize.mockResolvedValueOnce({ width: 1200, height: 1600 })
        await act(() => result.current.addFiles('address', [new File(['x'], 'scan.jpg', { type: 'image/jpeg' })]))
        expect(result.current.files.address.map((file) => file.name)).toEqual(['scan.jpg'])
        await act(() => result.current.addFiles('address', [new File(['x'], 'IMG_1.heic', { type: 'image/heic' })]))
        expect(mockImageSize).toHaveBeenCalledTimes(2)
        expect(result.current.files.address).toHaveLength(2)
    })

    it('sends every answer once, then forgets the draft and shows the result', async () => {
        mockSendAnswers.mockResolvedValue({ kind: 'sent' })
        const { result, urls } = setup('?request=req-1&step=send')
        await waitFor(() => expect(result.current.request).toBeDefined())
        const statement = pdf('statement.pdf')
        act(() => result.current.setText('funds', 'from my sister'))
        await act(() => result.current.addFiles('address', [statement]))
        await act(async () => {
            await Promise.all([result.current.send(), result.current.send()])
        })
        expect(mockSendAnswers).toHaveBeenCalledTimes(1)
        const [request, answers] = mockSendAnswers.mock.calls[0] as [InformationRequest, Record<string, ItemAnswer>]
        expect(request.version).toBe('v1')
        expect(answers).toEqual({ funds: { text: 'from my sister' }, address: { files: [statement] } })
        expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull()
        expect(mockFetchUser).toHaveBeenCalled()
        await waitFor(() => expect(urls.at(-1)!.searchParams.get('step')).toBe('sent'))
        expect(result.current.status).toEqual({ kind: 'sent' })
    })

    it('keeps the answers and offers another send when nothing reached the provider', async () => {
        mockSendAnswers.mockResolvedValue({ kind: 'failed' })
        const { result } = setup('?request=req-1&step=send')
        await waitFor(() => expect(result.current.request).toBeDefined())
        act(() => result.current.setText('funds', 'from my sister'))
        await act(() => result.current.send())
        expect(result.current.status).toEqual({ kind: 'failed' })
        expect(result.current.step).toEqual({ kind: 'send' })
        expect(result.current.texts).toEqual({ funds: 'from my sister' })
        expect(mockFetchUser).not.toHaveBeenCalled()
    })

    it('after an unknown outcome reads the request before anything else, and shows what arrived', async () => {
        mockSendAnswers.mockResolvedValue({ kind: 'unknown' })
        const { result } = setup('?request=req-1&step=send')
        await waitFor(() => expect(result.current.request).toBeDefined())
        mockFetchRequest.mockResolvedValue({
            ...REQUEST,
            submission: { status: 'unconfirmed', at: '2026-12-02T10:00:00.000Z' },
        })
        await act(() => result.current.send())
        expect(mockSendAnswers).toHaveBeenCalledTimes(1)
        expect(mockFetchRequest).toHaveBeenCalledTimes(2)
        expect(result.current.status).toEqual({ kind: 'sent' })
    })

    it('after an unknown outcome offers another send only once nothing arrived', async () => {
        mockSendAnswers.mockResolvedValue({ kind: 'unknown' })
        const { result } = setup('?request=req-1&step=send')
        await waitFor(() => expect(result.current.request).toBeDefined())
        mockFetchRequest.mockRejectedValueOnce(new Error('offline'))
        await act(() => result.current.send())
        expect(result.current.status).toEqual({ kind: 'check_failed', after: 'unknown' })
        // checking again reads, it never sends
        await act(async () => {
            result.current.checkAgain()
        })
        await waitFor(() => expect(result.current.status).toEqual({ kind: 'failed' }))
        expect(mockSendAnswers).toHaveBeenCalledTimes(1)
    })

    it("keeps the provider's refusal after a reload, so the user cannot send again", async () => {
        mockFetchRequest.mockResolvedValue({
            ...REQUEST,
            submission: { status: 'rejected', reason: 'refused', at: '2026-12-02T10:00:00.000Z' },
        })
        const { result } = setup('?request=req-1&step=send')
        await waitFor(() => expect(result.current.request).toBeDefined())
        expect(result.current.status).toEqual({ kind: 'refused' })
    })

    it('shows a file the API refused on its own step', async () => {
        mockSendAnswers.mockResolvedValue({ kind: 'invalid', itemId: 'address', problem: 'image_too_small' })
        const { result, urls } = setup('?request=req-1&step=send')
        await waitFor(() => expect(result.current.request).toBeDefined())
        await act(() => result.current.send())
        expect(result.current.fileError).toEqual({ itemId: 'address', problem: 'image_too_small' })
        await waitFor(() => expect(urls.at(-1)!.searchParams.get('step')).toBe('2'))
    })

    describe('structured fields', () => {
        const STRUCTURED_REQUEST: InformationRequest = {
            ...REQUEST,
            residence: 'DE',
            items: [
                {
                    id: 'work',
                    template: 'occupation',
                    question: 'Work?',
                    answerKinds: ['fields'],
                    fields: [
                        {
                            key: 'employmentStatus',
                            kind: 'choice',
                            required: true,
                            options: ['employed', 'retired'],
                            value: 'employed',
                        },
                        {
                            key: 'occupation',
                            kind: 'occupation',
                            required: true,
                            options: ['lawyer', 'retired'],
                            everyStatus: false,
                            value: null,
                        },
                    ],
                },
                {
                    id: 'tax',
                    template: 'tax_id',
                    question: 'Tax?',
                    answerKinds: ['fields'],
                    fields: [{ key: 'taxId', kind: 'taxId', required: true, format: null, value: null }],
                },
            ],
        }

        beforeEach(() => {
            mockFetchRequest.mockResolvedValue(STRUCTURED_REQUEST)
        })

        it('seeds defaults, excludes taxId/foreignTaxId from storage, preserves cleared fields, and clears on send', async () => {
            mockSendAnswers.mockResolvedValue({ kind: 'sent' })
            const { result, urls } = setup('?request=req-1')
            await waitFor(() => expect(result.current.request).toBeDefined())
            expect(result.current.fields.work.employmentStatus).toBe('employed')

            act(() => result.current.setField('work', 'employmentStatus', 'retired'))
            expect(result.current.fields.work.occupation).toBe('retired')
            act(() => result.current.setField('tax', 'taxId', 'DE987654321'))
            act(() => result.current.setField('tax', 'foreignTaxId', 'FR112233'))

            const stored = JSON.parse(window.sessionStorage.getItem(FIELDS_DRAFT_KEY)!)
            expect(stored.version).toBe('v1')
            expect(stored.fields.work).toEqual({ employmentStatus: 'retired', occupation: 'retired' })
            expect(stored.fields.tax).toBeUndefined()
            for (const { queryString } of urls) expect(queryString).not.toContain('DE987654321')

            await act(() => result.current.send())
            expect(mockSendAnswers).toHaveBeenCalledWith(STRUCTURED_REQUEST, {
                work: { fields: { employmentStatus: 'retired', occupation: 'retired' } },
                tax: { fields: { taxId: 'DE987654321' } },
            })
            expect(window.sessionStorage.getItem(FIELDS_DRAFT_KEY)).toBeNull()
            expect(result.current.texts).toEqual({})
            expect(result.current.fileError).toBeNull()
        })

        it('preserves explicitly cleared prefilled field values across reload and supports draft cleanup helpers', async () => {
            window.sessionStorage.setItem(
                FIELDS_DRAFT_KEY,
                JSON.stringify({
                    version: 'v1',
                    fields: { work: { employmentStatus: '' } },
                    updatedAt: Date.now(),
                })
            )
            const { result } = setup('?request=req-1')
            await waitFor(() => expect(result.current.request).toBeDefined())
            expect(result.current.fields.work.employmentStatus).toBe('')

            window.sessionStorage.setItem(
                DRAFT_KEY,
                JSON.stringify({ version: 'v1', texts: { funds: 'expired' }, updatedAt: Date.now() - 8 * 86400_000 })
            )
            sweepExpiredInformationRequestDrafts()
            expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull()

            window.sessionStorage.setItem(
                DRAFT_KEY,
                JSON.stringify({ version: 'v1', texts: { funds: 'active' }, updatedAt: Date.now() })
            )
            forgetAllInformationRequestDrafts()
            expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull()
            expect(window.sessionStorage.getItem(FIELDS_DRAFT_KEY)).toBeNull()
        })

        it('routes back to the item and clears a field error when the user edits that field', async () => {
            mockSendAnswers.mockResolvedValue({
                kind: 'invalid',
                itemId: 'tax',
                problem: 'invalid_field',
                fieldErrors: { taxId: 'invalid_tax_id' },
            })
            const { result, urls } = setup('?request=req-1&step=send')
            await waitFor(() => expect(result.current.request).toBeDefined())
            await act(() => result.current.send())

            expect(result.current.fieldErrors.tax).toEqual({ taxId: 'invalid_tax_id' })
            await waitFor(() => expect(urls.at(-1)!.searchParams.get('step')).toBe('2'))

            act(() => result.current.setField('tax', 'taxId', 'DE111'))
            expect(result.current.fieldErrors.tax).toEqual({})
        })
    })
})
