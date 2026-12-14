/**
 * @jest-environment node
 */
// The receipt pdf route calls serverFetch on the Next server, where no fixture
// session is visible. CI sent these synthetic ids to production (Nov 2026).
import { serverFetch } from '../api-fetch'
import { fetchWithSentry } from '@/utils/sentry.utils'

jest.mock('@/constants/dev-tools.consts', () => ({ DEV_TOOLS_ENABLED: true }))
jest.mock('@/utils/sentry.utils', () => ({ fetchWithSentry: jest.fn() }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

describe('serverFetch with dev tools on', () => {
    it('answers a fixture history id without a network call', async () => {
        const response = await serverFetch('/history/fixture-expired-ars-deposit?kind=ONRAMP', {
            headers: { Authorization: 'Bearer fixture' },
        })
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({ uuid: 'fixture-expired-ars-deposit' })
        expect(fetchWithSentry).not.toHaveBeenCalled()
    })

    it('skips the fixture server for non-fixture routes such as Manteca health checks (TASK-25931)', async () => {
        const ok = new Response(JSON.stringify({ buy: '1200', sell: '1190' }), { status: 200 })
        ;(fetchWithSentry as jest.Mock).mockResolvedValueOnce(ok)
        const response = await serverFetch('/manteca/prices?asset=USDC&against=ARS', { includeAuth: false })
        expect(response.status).toBe(200)
        expect(fetchWithSentry).toHaveBeenCalledTimes(1)
    })

    it('blocks a fixture session token on non-history server routes without calling the API', async () => {
        ;(fetchWithSentry as jest.Mock).mockClear()
        const response = await serverFetch('/users/me', {
            headers: { Authorization: 'Bearer fixture' },
        })
        expect(response.status).toBe(401)
        expect(fetchWithSentry).not.toHaveBeenCalled()
    })
})
