import { mapTransactionDataForDrawer } from '../../transactionTransformer'
import { getAvatarUrl } from '@/utils/history.utils'
import { hasUserProfile, sendAgainUsername } from '../../transaction-predicates'
import { KYC_GATE_FIXTURES } from '@/dev/fixtures/kyc-gate'
import type { HistoryEntry } from '@/hooks/useTransactionHistory'

const { entries } = KYC_GATE_FIXTURES['activity-account-unlock'].responses!['GET /users/history'] as {
    entries: HistoryEntry[]
}

describe('the account unlock payment and its refund in Activity', () => {
    test.each([
        ['refund', entries[0], 'name.accountUnlockRefund'],
        ['payment', entries[1], 'name.accountUnlock'],
    ])('%s: its own title, the Peanut logo, no profile and no send again', (_name, entry, nameKey) => {
        const { transactionDetails } = mapTransactionDataForDrawer(entry)
        expect(transactionDetails).toMatchObject({
            userName: 'Peanut',
            nameKey,
            nameDetail: 'Peanut',
            isPeerActuallyUser: false,
            peer: null,
        })
        expect(transactionDetails.memo).toBeUndefined()
        expect(getAvatarUrl(transactionDetails)).toBeTruthy()
        expect(hasUserProfile(transactionDetails)).toBe(false)
        expect(sendAgainUsername(transactionDetails)).toBeFalsy()
    })

    test.each([
        ['bank_account', entries[1], 'name.bankAccountPayment'],
        ['bank_account_refund', entries[0], 'name.bankAccountRefund'],
    ] as const)('a paid bank account reads as its own payment: %s', (companyCharge, entry, nameKey) => {
        const paid = { ...entry, extraData: { ...entry.extraData, companyCharge } } as HistoryEntry
        const { transactionDetails } = mapTransactionDataForDrawer(paid)
        expect(transactionDetails).toMatchObject({ userName: 'Peanut', nameKey, isPeerActuallyUser: false })
        expect(getAvatarUrl(transactionDetails)).toBeTruthy()
    })

    test('an app that does not know the marker still reads "Peanut" with no profile', () => {
        const entry = { ...entries[1], extraData: { ...entries[1].extraData, companyCharge: undefined } }
        const { transactionDetails } = mapTransactionDataForDrawer(entry as HistoryEntry)
        expect(transactionDetails).toMatchObject({ userName: 'Peanut', isPeerActuallyUser: false, peer: null })
        expect(hasUserProfile(transactionDetails)).toBe(false)
    })
})
