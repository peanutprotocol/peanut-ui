/**
 * @jest-environment node
 *
 * the history-perk-reward-receipt fixture reaches the perk reward receipt, so captures can show it.
 */
import { FIXTURES } from '../registry'

describe('perk reward receipt fixture', () => {
    it('opens the drawer on a perk reward entry with the data its receipt reads', () => {
        const fixture = FIXTURES['history-perk-reward-receipt']
        const entry = fixture.responses?.['GET /history/fixture-perk-reward'] as any

        expect(fixture.route).toBe('/history?tx=fixture-perk-reward')
        expect(entry.uuid).toBe('fixture-perk-reward')
        // TransactionDetailsReceipt renders PerkRewardReceipt for this kind when perkReward is present
        expect(entry.extraData.kind).toBe('PERK_REWARD')
        expect(entry.extraData.perkReward.reason).toBeTruthy()
    })
})
