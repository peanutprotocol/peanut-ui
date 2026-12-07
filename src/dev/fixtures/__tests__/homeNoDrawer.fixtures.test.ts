/**
 * @jest-environment node
 *
 * the home top nav capture needs home with no drawer over it. the demo balance is over the high
 * balance line, so `home` opens that drawer; home-no-drawer's attention policy lets no ask interrupt.
 */
import { answer } from '../../../../scripts/screens/adapter'
import { FIXTURES } from '../registry'
import { decide } from '@/features/attention/decide'
import { ASKS } from '@/features/attention/registry'
import { applyServerRanking, asServerAttention } from '@/features/attention/serverAttention'
import { baseSession, state } from '@/features/attention/__tests__/legacy-manager.fixture'

const highBalance = state({ balance: { loaded: true, usd: 1250.75 }, activated: true })

describe('home-no-drawer fixture', () => {
    it('opens home with no drawer, so the Points chip shows', async () => {
        expect(FIXTURES['home-no-drawer'].route).toBe('/home')
        const server = asServerAttention(await (await answer('home-no-drawer', '/users/me/attention', 'GET')).json())
        expect(server?.catalogueVersion).toBeDefined()

        expect(decide(highBalance, applyServerRanking(ASKS, server), {}, baseSession).interrupt).toBeNull()
    })

    // HomeTopNav renders the chip only for an activated user
    it('signs in an activated user', async () => {
        const me = await (await answer('home-no-drawer', '/users/me', 'GET')).json()
        expect(me.user.isActivated).toBe(true)
    })

    it('without it, the high balance drawer opens', () => {
        expect(decide(highBalance, ASKS, {}, baseSession).interrupt).toBe('balance-backup')
    })
})
