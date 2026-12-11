import React from 'react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import type { FeatureReport } from '@/types/capabilities'
import { BankReadyToastHost } from '../BankReadyToastHost'

const mockToastSuccess = jest.fn()
jest.mock('@/components/0_Bruddle/Toast', () => ({
    useToast: () => ({ success: mockToastSuccess }),
}))

let mockUserId: string | undefined = 'u1'
let mockFetchingUser = false
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: mockUserId ? { user: { userId: mockUserId } } : null,
        isFetchingUser: mockFetchingUser,
    }),
}))

let mockFeatures: FeatureReport | undefined
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ capabilities: { features: mockFeatures } }),
}))

const makeReport = (
    usdState: FeatureReport['bank']['state'],
    arsState: FeatureReport['local']['state'] = 'refused'
): FeatureReport => ({
    qr: { state: 'on' },
    card: { state: 'ready' },
    bank: {
        state: usdState,
        ...(usdState === 'setting_up' ? { inReview: true } : {}),
        accounts: {
            USD: { state: usdState, ...(usdState === 'setting_up' ? { inReview: true } : {}) },
            EUR: { state: usdState, ...(usdState === 'setting_up' ? { inReview: true } : {}) },
        },
    },
    local: {
        state: arsState,
        accounts: { ARS: { state: arsState } },
    },
})

describe('BankReadyToastHost', () => {
    beforeEach(() => {
        mockToastSuccess.mockClear()
        mockUserId = 'u1'
        mockFetchingUser = false
        mockFeatures = undefined
    })

    it('does not toast on initial load when accounts are already ready', () => {
        mockFeatures = makeReport('on')
        renderWithIntl(<BankReadyToastHost />)
        expect(mockToastSuccess).not.toHaveBeenCalled()
    })

    it('announces once when bank accounts transition live from Under review to Available', () => {
        mockFeatures = makeReport('setting_up')
        const { rerender } = renderWithIntl(<BankReadyToastHost />)
        expect(mockToastSuccess).not.toHaveBeenCalled()

        mockFeatures = makeReport('on')
        rerender(<BankReadyToastHost />)
        expect(mockToastSuccess).toHaveBeenCalledTimes(1)
        expect(mockToastSuccess).toHaveBeenCalledWith(messages.verification.bankReadyToast, {
            id: 'bank-accounts-ready',
        })

        // Subsequent polls with the same ready accounts do not re-toast
        rerender(<BankReadyToastHost />)
        expect(mockToastSuccess).toHaveBeenCalledTimes(1)
    })

    it('announces when a local transfer transitions from setting_up to Available', () => {
        mockFeatures = makeReport('ready', 'setting_up')
        const { rerender } = renderWithIntl(<BankReadyToastHost />)
        expect(mockToastSuccess).not.toHaveBeenCalled()

        mockFeatures = makeReport('ready', 'on')
        rerender(<BankReadyToastHost />)
        expect(mockToastSuccess).toHaveBeenCalledWith('Your ARS transfers are ready.', {
            id: 'local-account-ready-ARS',
        })
    })

    it('announces both bank and local transitions when both turn Available on the same refresh', () => {
        mockFeatures = makeReport('setting_up', 'setting_up')
        const { rerender } = renderWithIntl(<BankReadyToastHost />)
        expect(mockToastSuccess).not.toHaveBeenCalled()

        mockFeatures = makeReport('on', 'on')
        rerender(<BankReadyToastHost />)
        expect(mockToastSuccess).toHaveBeenCalledTimes(2)
        expect(mockToastSuccess).toHaveBeenCalledWith(messages.verification.bankReadyToast, {
            id: 'bank-accounts-ready',
        })
        expect(mockToastSuccess).toHaveBeenCalledWith('Your ARS transfers are ready.', {
            id: 'local-account-ready-ARS',
        })
    })

    it('does not false-announce when switching to a second account whose bank is already ready', () => {
        mockFeatures = makeReport('setting_up')
        const { rerender } = renderWithIntl(<BankReadyToastHost />)

        mockUserId = 'u2'
        mockFeatures = makeReport('on')
        rerender(<BankReadyToastHost />)
        expect(mockToastSuccess).not.toHaveBeenCalled()
    })
})
