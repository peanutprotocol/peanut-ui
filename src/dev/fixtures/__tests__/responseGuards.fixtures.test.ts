/**
 * @jest-environment node
 *
 * The response guards (Release 171 chaos test) read a body of the wrong shape
 * as a failed read. Every fixture must still answer each guarded route in a
 * shape the guard accepts, or its screen would show the error state instead of
 * the state it was written for.
 */
import { answer } from '../../../../scripts/screens/adapter'
import { FIXTURES } from '@/dev/fixtures/registry'
import { parseUserProfile } from '@/services/user-profile'
import { parseRainCardOverview } from '@/services/rain-card-overview'
import { parseRainCardFunding } from '@/services/rain-card-funding'
import { parseDepositAccounts } from '@/services/deposit-accounts-response'
import { parsePublicProfile } from '@/services/public-profile'
import { parseMantecaDeposit } from '@/services/manteca-deposit'
import type { Narrowed } from '@/utils/json-shape'

const GUARDS: [string, string, (body: unknown) => Narrowed<unknown>][] = [
    // null is the logged-out answer, which the user query reads as no user
    ['GET', '/users/me', (body) => (body === null ? { ok: true, value: null } : parseUserProfile(body))],
    ['GET', '/rain/cards', parseRainCardOverview],
    ['GET', '/rain/cards/funding', parseRainCardFunding],
    ['GET', '/users/deposit-accounts', parseDepositAccounts],
    ['GET', '/users/username/alice', parsePublicProfile],
    ['GET', '/users/username/ana', parsePublicProfile],
    ['POST', '/manteca/deposit', parseMantecaDeposit],
    [
        'GET',
        '/manteca/deposit/open',
        (body) => {
            const order = (body as { data?: unknown }).data
            return order === null ? { ok: true, value: null } : parseMantecaDeposit(order)
        },
    ],
]

const cases = Object.keys(FIXTURES).flatMap((name) =>
    GUARDS.map(([method, path, parse]) => [name, method, path, parse] as const)
)

const checked = new Set<string>()

it.each(cases)('%s answers %s %s in a shape its guard accepts', async (name, method, path, parse) => {
    let response: Response
    try {
        response = await answer(name, path, method, method === 'POST' ? '{}' : undefined)
    } catch {
        return // a route this fixture's capture layer does not serve: no screen of it reads one
    }
    if (response.status !== 200) return // the fixture's own failure: the screen shows its error on purpose
    expect(parse(await response.json())).toMatchObject({ ok: true })
    checked.add(`${method} ${path}`)
})

// a capture layer that served nothing would pass every case above without checking a body
it('checked at least one fixture answer for every guarded route', () => {
    expect([...checked].sort()).toEqual(GUARDS.map(([method, path]) => `${method} ${path}`).sort())
})
