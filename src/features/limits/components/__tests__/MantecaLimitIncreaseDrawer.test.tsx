/** @jest-environment jsdom */
import React from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { MantecaLimitIncreaseDrawer } from '../MantecaLimitIncreaseDrawer'
import type {
    MantecaLimitIncreaseStatusResponse,
    MantecaLimitIncreaseSubmitOutcome,
} from '@/services/manteca-limit-increase'

const mockOpenSupport = jest.fn()
const mockInvalidateLimits = jest.fn()
const mockSubmit = jest.fn<Promise<MantecaLimitIncreaseSubmitOutcome>, [unknown]>()
let mockHookState: {
    data: MantecaLimitIncreaseStatusResponse | null
    request: MantecaLimitIncreaseStatusResponse['request']
    featureEnabled: boolean
    eligible: boolean
    inProgress: boolean
    canRequest: boolean
    isLoading: boolean
    isError: boolean
    refetch: jest.Mock
    invalidateLimits: jest.Mock
    submit: typeof mockSubmit
    isSubmitting: boolean
}

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-123' } } }),
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }),
    useModalsContextOptional: () => ({ openSupportWithMessage: mockOpenSupport }),
}))
jest.mock('@/hooks/useMantecaLimitIncrease', () => ({
    useMantecaLimitIncrease: () => mockHookState,
}))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))

function setStatus(overrides: Partial<MantecaLimitIncreaseStatusResponse> = {}, opts?: { isLoading?: boolean }) {
    const data: MantecaLimitIncreaseStatusResponse = {
        featureEnabled: true,
        eligible: true,
        geo: 'AR',
        limits: {
            currency: 'ARS',
            monthlyLimit: '6000000',
            availableMonthlyLimit: '1725000',
            yearlyLimit: '24000000',
            availableYearlyLimit: '18000000',
        },
        closeToLimit: false,
        closeToLimitTimeframe: null,
        request: null,
        ...overrides,
    }
    const status = data.request?.status
    const inProgress = status === 'SENDING' || status === 'UNCONFIRMED' || status === 'PENDING_REVIEW'
    mockHookState = {
        data: opts?.isLoading ? null : data,
        request: opts?.isLoading ? null : data.request,
        featureEnabled: data.featureEnabled,
        eligible: data.eligible,
        inProgress,
        canRequest: data.featureEnabled && data.eligible && !inProgress,
        isLoading: !!opts?.isLoading,
        isError: false,
        refetch: jest.fn(),
        invalidateLimits: mockInvalidateLimits,
        submit: mockSubmit,
        isSubmitting: false,
    }
}

beforeEach(() => {
    window.sessionStorage.clear()
    mockOpenSupport.mockReset()
    mockInvalidateLimits.mockReset()
    mockSubmit.mockReset()
    mockSubmit.mockResolvedValue({ ok: true, data: { id: 'req-1', status: 'PENDING_REVIEW' } })
    setStatus()
})

describe('MantecaLimitIncreaseDrawer', () => {
    it('renders AR upload checklist, non-bank-statement warning, replay masking, and submits picked files + sessionStorage draft', async () => {
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        expect(screen.getByTestId('manteca-limit-increase-drawer')).toHaveAttribute('data-view', 'upload')
        expect(screen.getByText(/Employee: last 3 payslips/i)).toBeInTheDocument()
        expect(screen.getByText(/Monotributista/i)).toBeInTheDocument()
        expect(screen.getByText(/Autónomo/i)).toBeInTheDocument()
        expect(screen.getByTestId('manteca-limit-ar-warning')).toHaveTextContent(
            'Bank statements or ID documents alone are not accepted.'
        )
        // Never names "Manteca" in user-facing copy
        expect(screen.queryByText(/Manteca/i)).not.toBeInTheDocument()

        const submitBtn = screen.getByTestId('manteca-limit-increase-submit')
        expect(submitBtn).toBeDisabled()

        // Pick a valid PDF file via reused DocumentPicker
        const file = new File(['%PDF-1.4'], 'payslip-nov.pdf', { type: 'application/pdf' })
        const input = screen.getByTestId('information-request-file-input')
        fireEvent.change(input, { target: { files: [file] } })

        expect(screen.getByText('payslip-nov.pdf')).toBeInTheDocument()
        expect(submitBtn).not.toBeDisabled()

        // Optional note carries replay masking and persists draft in sessionStorage (never URL)
        const note = screen.getByTestId('manteca-limit-increase-comment')
        expect(note.className).toContain('ph-mask')
        expect(note.className).toContain('ph-sensitive')
        fireEvent.change(note, { target: { value: 'Foreign contractor invoices attached' } })
        expect(window.sessionStorage.getItem('peanut:mantecaLimitIncreaseComment:user-123:AR')).toContain(
            'Foreign contractor invoices attached'
        )

        fireEvent.click(submitBtn)
        await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1))
        expect(mockSubmit).toHaveBeenCalledWith({
            geo: 'AR',
            triggerSource: 'user_initiated',
            userComment: 'Foreign contractor invoices attached',
            files: [file],
        })

        // Transitions to under_review confirmation and clears sessionStorage draft
        expect(await screen.findByTestId('manteca-limit-increase-under-review')).toBeInTheDocument()
        expect(window.sessionStorage.getItem('peanut:mantecaLimitIncreaseComment:user-123:AR')).toBeNull()
    })

    it('renders BR checklist without the AR bank-statement warning', () => {
        setStatus({ geo: 'BR' })
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="BR" onClose={jest.fn()} />)

        expect(screen.getByText(/holerite/i)).toBeInTheDocument()
        expect(screen.getByText(/IRPF/i)).toBeInTheDocument()
        expect(screen.queryByTestId('manteca-limit-ar-warning')).not.toBeInTheDocument()
    })

    it.each(['SENDING', 'UNCONFIRMED', 'PENDING_REVIEW'] as const)(
        'renders under_review state when request status is %s',
        (status) => {
            setStatus({
                request: {
                    id: 'req-1',
                    status,
                    createdAt: '2026-12-18T12:00:00.000Z',
                    decidedAt: null,
                    approvedAmount: null,
                    approvedCurrency: null,
                    failureCode: null,
                    rejectionComment: null,
                },
            })
            const onClose = jest.fn()
            renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={onClose} />)

            expect(screen.getByTestId('manteca-limit-increase-under-review')).toBeInTheDocument()
            expect(screen.getByText('Document under review')).toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
            expect(onClose).toHaveBeenCalledTimes(1)
        }
    )

    it('renders approved state, formats updated limits, and refetches useLimits', () => {
        setStatus({
            request: {
                id: 'req-2',
                status: 'APPROVED',
                createdAt: '2026-12-18T12:00:00.000Z',
                decidedAt: '2026-12-18T14:00:00.000Z',
                approvedAmount: '15000000',
                approvedCurrency: 'ARS',
                failureCode: null,
                rejectionComment: null,
            },
        })
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        expect(screen.getByTestId('manteca-limit-increase-approved')).toBeInTheDocument()
        expect(screen.getByText('Limit increase approved')).toBeInTheDocument()
        expect(mockInvalidateLimits).toHaveBeenCalledTimes(1)
    })

    it('renders rejected state with masked partner feedback, re-upload CTA, and Crisp fallback', () => {
        setStatus({
            request: {
                id: 'req-3',
                status: 'REJECTED',
                createdAt: '2026-12-18T12:00:00.000Z',
                decidedAt: '2026-12-18T14:00:00.000Z',
                approvedAmount: null,
                approvedCurrency: null,
                failureCode: 'provider_rejected',
                rejectionComment: 'The document does not show your full name.',
            },
        })
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        expect(screen.getByTestId('manteca-limit-increase-rejected')).toBeInTheDocument()
        const feedback = screen.getByTestId('manteca-limit-increase-rejection-comment')
        expect(feedback).toHaveTextContent('The document does not show your full name.')
        expect(feedback.className).toContain('ph-mask')

        fireEvent.click(screen.getByTestId('manteca-limit-increase-reupload'))
        expect(screen.getByTestId('manteca-limit-increase-drawer')).toHaveAttribute('data-view', 'upload')
    })

    it('renders upload_failed state with retry prompt and transitions back to upload form on tap', () => {
        setStatus({
            request: {
                id: 'req-4',
                status: 'UPLOAD_FAILED',
                createdAt: '2026-12-18T12:00:00.000Z',
                decidedAt: '2026-12-18T12:05:00.000Z',
                approvedAmount: null,
                approvedCurrency: null,
                failureCode: 'silently_dropped',
                rejectionComment: null,
            },
        })
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        expect(screen.getByTestId('manteca-limit-increase-upload-failed')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('manteca-limit-increase-retry'))
        expect(screen.getByTestId('manteca-limit-increase-drawer')).toHaveAttribute('data-view', 'upload')
    })

    it('surfaces API validation errors inline without losing picked files', async () => {
        mockSubmit.mockResolvedValue({
            ok: false,
            kind: 'validation',
            error: 'unreadable_pdf',
            message: 'PDF is encrypted',
        })
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        const file = new File(['%PDF-1.4'], 'locked.pdf', { type: 'application/pdf' })
        fireEvent.change(screen.getByTestId('information-request-file-input'), { target: { files: [file] } })
        fireEvent.click(screen.getByTestId('manteca-limit-increase-submit'))

        expect(await screen.findByTestId('manteca-limit-increase-error')).toHaveTextContent(/password-protected/i)
        expect(screen.getByText('locked.pdf')).toBeInTheDocument()
    })

    it('renders ineligible state with support link when user is not eligible (e.g. PEP support-only)', () => {
        setStatus({ eligible: false, ineligibleReason: 'pep_support_only' })
        const onClose = jest.fn()
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={onClose} />)

        expect(screen.getByTestId('manteca-limit-increase-ineligible')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Need help? Contact support' }))
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(mockOpenSupport).toHaveBeenCalledTimes(1)
    })

    it('lets an already-approved eligible user request another higher limit (R2-F20)', () => {
        setStatus({
            request: {
                id: 'req-approved',
                status: 'APPROVED',
                createdAt: '2026-12-18T12:00:00.000Z',
                decidedAt: '2026-12-18T14:00:00.000Z',
                approvedAmount: '15000000',
                approvedCurrency: 'ARS',
                failureCode: null,
                rejectionComment: null,
            },
        })
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        expect(screen.getByTestId('manteca-limit-increase-approved')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('manteca-limit-increase-request-more'))
        expect(screen.getByTestId('manteca-limit-increase-drawer')).toHaveAttribute('data-view', 'upload')
    })

    it('transitions out of under_review immediately when the submitted request reaches a live terminal status (R2-F21)', async () => {
        mockSubmit.mockResolvedValueOnce({ ok: true, data: { id: 'req-live-1', status: 'PENDING_REVIEW' } })
        const { rerender } = renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        const file = new File(['%PDF-1.4'], 'payslip.pdf', { type: 'application/pdf' })
        fireEvent.change(screen.getByTestId('information-request-file-input'), { target: { files: [file] } })
        fireEvent.click(screen.getByTestId('manteca-limit-increase-submit'))

        expect(await screen.findByTestId('manteca-limit-increase-under-review')).toBeInTheDocument()

        // WebSocket/poll delivers APPROVED for req-live-1 while the drawer is still open
        setStatus({
            request: {
                id: 'req-live-1',
                status: 'APPROVED',
                createdAt: '2026-12-18T12:00:00.000Z',
                decidedAt: '2026-12-18T12:02:00.000Z',
                approvedAmount: '20000000',
                approvedCurrency: 'ARS',
                failureCode: null,
                rejectionComment: null,
            },
        })
        rerender(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)
        expect(screen.getByTestId('manteca-limit-increase-approved')).toBeInTheDocument()
    })

    it('renders load_error with Try again retry instead of ineligible when status fetch errors (R2-F24)', () => {
        const refetch = jest.fn()
        mockHookState = {
            data: null,
            request: null,
            featureEnabled: false,
            eligible: false,
            inProgress: false,
            canRequest: false,
            isLoading: false,
            isError: true,
            refetch,
            invalidateLimits: mockInvalidateLimits,
            submit: mockSubmit,
            isSubmitting: false,
        }
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        expect(screen.getByTestId('manteca-limit-increase-load-error')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('manteca-limit-increase-load-retry'))
        expect(refetch).toHaveBeenCalledTimes(1)
    })

    it('hides dead re-upload button on rejected/upload_failed when user is ineligible (R2-F23)', () => {
        setStatus({
            eligible: false,
            request: {
                id: 'req-rej',
                status: 'REJECTED',
                createdAt: '2026-12-18T12:00:00.000Z',
                decidedAt: '2026-12-18T12:05:00.000Z',
                approvedAmount: null,
                approvedCurrency: null,
                failureCode: 'provider_rejected',
                rejectionComment: null,
            },
        })
        renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        expect(screen.getByTestId('manteca-limit-increase-rejected')).toBeInTheDocument()
        expect(screen.queryByTestId('manteca-limit-increase-reupload')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Need help? Contact support' })).toBeInTheDocument()
    })

    it('resets picked files when geo switches and shows explicit error when picking >8 files (R2-F22, R2-F28)', () => {
        const { rerender } = renderWithIntl(<MantecaLimitIncreaseDrawer open geo="AR" onClose={jest.fn()} />)

        const nineFiles = Array.from(
            { length: 9 },
            (_, i) => new File(['%PDF-1.4'], `doc-${i + 1}.pdf`, { type: 'application/pdf' })
        )
        fireEvent.change(screen.getByTestId('information-request-file-input'), { target: { files: nineFiles } })
        expect(screen.getByText('You can attach up to 8 files.')).toBeInTheDocument()
        expect(screen.getByText('doc-1.pdf')).toBeInTheDocument()

        rerender(<MantecaLimitIncreaseDrawer open geo="BR" onClose={jest.fn()} />)
        expect(screen.queryByText('doc-1.pdf')).not.toBeInTheDocument()
    })
})
