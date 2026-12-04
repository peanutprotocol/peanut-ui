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
})
