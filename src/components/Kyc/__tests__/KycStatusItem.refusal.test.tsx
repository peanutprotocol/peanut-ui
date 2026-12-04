/**
 * The ID check's Activity row after a final rejection (TASK-25133 item 8): its state line is the one rule's
 * title for a duplicate ID, and "The documents were not accepted" for any other reason.
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { UseIdentityVerificationResult } from '@/hooks/useIdentityVerification'
import type { IdentityVerification } from '@/types/capabilities'
import { KycStatusItem } from '../KycStatusItem'

let mockIdentity: IdentityVerification
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: (): Partial<UseIdentityVerificationResult> => ({
        identity: mockIdentity,
        status: 'failed',
        isTerminalFailure: true,
    }),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('../KycStatusDrawer', () => ({ KycStatusDrawer: () => null }))

it('a duplicate ID reads "Duplicate account"', () => {
    mockIdentity = {
        status: 'failed',
        canRetry: false,
        rejectType: 'FINAL',
        rejectLabels: ['DUPLICATE', 'REGULATIONS_VIOLATIONS'],
        reason: { code: 'duplicate_account', userMessage: 'On another account.' },
    }
    renderWithIntl(<KycStatusItem position="solo" />)
    expect(screen.getByText('Duplicate account')).toBeInTheDocument()
    expect(screen.queryByText('The documents were not accepted')).toBeNull()
})

it('any other final rejection keeps "The documents were not accepted"', () => {
    mockIdentity = { status: 'failed', canRetry: false, rejectLabels: ['FORGERY'] }
    renderWithIntl(<KycStatusItem position="solo" />)
    expect(screen.getByText('The documents were not accepted')).toBeInTheDocument()
    expect(screen.queryByText('Duplicate account')).toBeNull()
})
