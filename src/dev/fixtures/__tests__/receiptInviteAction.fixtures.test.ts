/**
 * @jest-environment node
 *
 * the receipt's Invite friends row shows only on the viewer's own completed outbound payment, for an
 * activated user with a username (useReceiptReferralAction). this fixture meets each condition, and
 * its capture opens More actions and waits for the row.
 */
import { answer } from '../../../../scripts/screens/adapter'
import { FIXTURES } from '../registry'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import { hasReferralNudge } from '@/components/TransactionDetails/transaction-predicates'
import type { HistoryEntry } from '@/utils/history.utils'

describe('history-receipt-invite-action fixture', () => {
    const name = 'history-receipt-invite-action'

    it('opens a receipt whose entry earns the invite row', async () => {
        expect(FIXTURES[name].route).toBe('/history?tx=fixture-public-receipt-send')
        const entry = (await (await answer(name, '/history/fixture-public-receipt-send', 'GET')).json()) as HistoryEntry
        const { transactionDetails } = mapTransactionDataForDrawer(entry)

        expect(transactionDetails.status).toBe('completed')
        expect(hasReferralNudge(transactionDetails)).toBe(true)
    })

    it('signs in an activated user with a username', async () => {
        const me = await (await answer(name, '/users/me', 'GET')).json()
        expect(me.user.isActivated).toBe(true)
        expect(me.user.username).toBeTruthy()
    })

    it('opens More actions and waits for the invite row', () => {
        expect(FIXTURES[name].capture).toEqual({
            actions: [{ clickSelector: '[data-testid="more-actions-trigger"]' }],
            expectSelector: '[data-testid="more-action-invite"]',
        })
    })
})
