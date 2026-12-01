/** @jest-environment jsdom */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { ApiError } from '@/services/api-error'
import { ContributePotPageWrapper } from '../ContributePotPageWrapper'

const mockGet = jest.fn()
jest.mock('@/services/requests', () => ({ requestsApi: { get: (...args: unknown[]) => mockGet(...args) } }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
// the payable flow itself is out of scope here: its presence is what is asserted
jest.mock('../ContributePotPage', () => ({ ContributePotPage: () => <div data-testid="pay-flow" /> }))

const request = (fields: Record<string, unknown>) => ({ uuid: 'req-1', tokenAmount: '2', paidAt: null, ...fields })

describe('ContributePotPageWrapper', () => {
    beforeEach(() => mockGet.mockReset())

    it('renders the pay flow for an open request', async () => {
        mockGet.mockResolvedValue(request({ status: 'OPEN' }))
        renderWithIntl(<ContributePotPageWrapper requestId="req-1" />)
        expect(await screen.findByTestId('pay-flow')).toBeInTheDocument()
    })

    it('blocks payment on a request the requester closed', async () => {
        mockGet.mockResolvedValue(request({ status: 'CLOSED' }))
        renderWithIntl(<ContributePotPageWrapper requestId="req-1" />)
        expect(await screen.findByText('This request is closed')).toBeInTheDocument()
        expect(screen.queryByTestId('pay-flow')).toBeNull()
    })

    it('blocks payment on any status other than OPEN', async () => {
        mockGet.mockResolvedValue(request({ status: 'EXPIRED' }))
        renderWithIntl(<ContributePotPageWrapper requestId="req-1" />)
        expect(await screen.findByText('This request is closed')).toBeInTheDocument()
        expect(screen.queryByTestId('pay-flow')).toBeNull()
    })

    it('blocks payment on a closed, paid request', async () => {
        mockGet.mockResolvedValue(request({ status: 'CLOSED', paidAt: '2026-10-19T00:00:00Z' }))
        renderWithIntl(<ContributePotPageWrapper requestId="req-1" />)
        expect(await screen.findByText('This request is closed')).toBeInTheDocument()
        expect(screen.queryByTestId('pay-flow')).toBeNull()
    })

    it('a 404 says the request does not exist', async () => {
        mockGet.mockRejectedValue(new ApiError('Not found', { status: 404 }))
        renderWithIntl(<ContributePotPageWrapper requestId="req-1" />)
        expect(await screen.findByText(en.payment.errors.requestNotFoundTitle)).toBeInTheDocument()
        expect(screen.queryByTestId('request-read-retry')).toBeNull()
    })

    // Release 171 chaos test: a 500 said "Request not found" and an empty body said "This request is closed"
    it.each([
        ['a 500', () => mockGet.mockRejectedValueOnce(new ApiError('Internal Server Error', { status: 500 }))],
        ['no connection', () => mockGet.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
        ['an empty body', () => mockGet.mockResolvedValueOnce({})],
        ['a body with a null status', () => mockGet.mockResolvedValueOnce(request({ status: null }))],
    ])('%s shows an error with a retry, never not-found or closed', async (_, answer) => {
        answer()
        mockGet.mockResolvedValueOnce(request({ status: 'OPEN' }))
        renderWithIntl(<ContributePotPageWrapper requestId="req-1" />)

        expect(await screen.findByText(en.payment.errorPage.title)).toBeInTheDocument()
        expect(screen.queryByText(en.payment.errors.requestNotFoundTitle)).toBeNull()
        expect(screen.queryByText(en.payment.errors.requestClosedTitle)).toBeNull()

        fireEvent.click(screen.getByTestId('request-read-retry'))
        expect(await screen.findByTestId('pay-flow')).toBeInTheDocument()
    })
})
