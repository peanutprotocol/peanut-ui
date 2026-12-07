/**
 * @jest-environment node
 *
 * each rewards-v3-invite-prompt capture opens the invite prompt on home on its first load with its own
 * trigger, and the cooldown capture keeps home clear.
 */
import { FIXTURES } from '../registry'
import { formatUnits } from 'viem'
import { DEMO_BALANCE_UNITS, DEMO_HISTORY_ENTRIES } from '@/constants/demo-data'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/wallet-token.consts'
import { applyCatalogue, asCatalogue, CATALOGUE_VERSION } from '@/features/attention/catalogue'
import { decide } from '@/features/attention/decide'
import { ASKS } from '@/features/attention/registry'
import type { Ledger } from '@/features/attention/types'
import { baseSession, state } from '@/features/attention/__tests__/legacy-manager.fixture'
import { inviteTriggerFact } from '@/features/rewards/v3/inviteTrigger'
import { isRewardsV3Fixture } from '@/features/rewards/v3/useRewardsV3Screen'

const response = (fixture: string, key: string): any => FIXTURES[fixture].responses?.[key]

/** the trigger and the decision the capture's first home load reaches */
function firstLoad(fixture: string) {
    const now = Date.parse(FIXTURES[fixture].now!)
    const page = response(fixture, 'GET /users/history') ?? { entries: DEMO_HISTORY_ENTRIES, hasMore: false }
    const history = page.entries
    const trigger = inviteTriggerFact({
        flagOn: isRewardsV3Fixture(fixture),
        rewards: response(fixture, 'GET /rewards').rewards,
        history,
        // the same rule journeyState applies to Home's 50-row page
        historyComplete: !page.hasMore && history.length < 50,
        now,
    })
    const attention = response(fixture, 'GET /users/me/attention')
    expect(attention.catalogueVersion).toBe(CATALOGUE_VERSION)
    // reads the catalogue rows the way serverAttention does; importing serverAttention keeps jest from exiting
    const catalogue = asCatalogue(attention.catalogue) ?? []
    const asks = ASKS.map((ask) => {
        const row = catalogue.find((entry) => entry.id === ask.id)
        return row ? applyCatalogue(ask, row) : ask
    })
    const ledger: Ledger = response(fixture, 'GET /users/me')?.attention ?? {}
    // the demo user has no passkey count, so the fixture's balance alone decides "High balance"
    const balance = {
        loaded: true,
        usd: Number(FIXTURES[fixture].balance ?? formatUnits(DEMO_BALANCE_UNITS, PEANUT_WALLET_TOKEN_DECIMALS)),
    }
    const session = { ...baseSession, count: 1, settleDeadlinePassed: true }
    const at = (referralInviteTrigger: typeof trigger) =>
        decide(state({ now, referralInviteTrigger, balance, passkeyCount: null }), asks, ledger, session).interrupt
    // a slow history read can outlast the settle deadline: nothing else may open meanwhile, or it holds the session
    return { trigger, whileLoading: at(null), interrupt: at(trigger) }
}

describe('referral invite prompt fixtures', () => {
    it.each([
        ['rewards-v3-invite-prompt', 'friend-reward'],
        ['rewards-v3-invite-prompt-deposit', 'deposit'],
        ['rewards-v3-invite-prompt-third-payment', 'third-payment'],
        ['rewards-v3-invite-prompt-friend-step', 'friend-step'],
    ])('%s opens the prompt on a %s', (fixture, trigger) => {
        expect(firstLoad(fixture)).toEqual({ trigger, whileLoading: null, interrupt: 'referral-invite' })
    })

    it('rewards-v3-invite-prompt-cooldown has a deposit but the weekly cap holds the prompt', () => {
        expect(firstLoad('rewards-v3-invite-prompt-cooldown')).toEqual({
            trigger: 'deposit',
            whileLoading: null,
            interrupt: null,
        })
    })
})
