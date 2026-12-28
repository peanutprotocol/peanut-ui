/**
 * A gateway answers a 502 with the text `error code: 502`. Reading it as JSON
 * first showed the parser's own message to the user (TASK-22271).
 */
const mockServerFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ serverFetch: (...args: unknown[]) => mockServerFetch(...args) }))

import { friendlyError } from '@/utils/friendly-error.utils'
import { bankPayoutCreateError } from '@/utils/bank-payout-error.utils'
import { createOfframp, createOfframpForGuest } from '../offramp'

const notJson = async () => JSON.parse('error code: 502')

describe.each([
    ['createOfframp', createOfframp],
    ['createOfframpForGuest', createOfframpForGuest],
])('%s', (_name, create) => {
    it('turns a text 502 into the retry copy', async () => {
        mockServerFetch.mockResolvedValue({ ok: false, status: 502, json: notJson })

        const result = await create({ amount: '10' } as never)

        expect(result.status).toBe(502)
        expect(result.error).not.toMatch(/JSON|token/i)
        expect(friendlyError(bankPayoutCreateError(result))).toEqual({ kind: 'code', code: 'networkBusyTimeout' })
    })

    it('keeps the code of a refusal, which picks its copy', async () => {
        mockServerFetch.mockResolvedValue({
            ok: false,
            status: 422,
            json: async () => ({ error: 'Refused', code: 'BANK_PAYOUT_ACCOUNT_REFUSED' }),
        })

        const result = await create({ amount: '10' } as never)

        expect(result).toEqual({ error: 'Refused', code: 'BANK_PAYOUT_ACCOUNT_REFUSED', status: 422 })
        expect(friendlyError(bankPayoutCreateError(result))).toEqual({ kind: 'code', code: 'bankPayoutAccountRefused' })
    })

    it('leaves a message the API wrote for the user to the caller', async () => {
        mockServerFetch.mockResolvedValue({
            ok: false,
            status: 409,
            json: async () => ({ error: 'Paused', code: 'RAIL_PAUSED' }),
        })

        expect(bankPayoutCreateError(await create({ amount: '10' } as never))).toBeUndefined()
    })
})
