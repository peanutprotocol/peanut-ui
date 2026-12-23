/**
 * A saved bank account and a saved crypto address are renamed and deleted
 * through different routes. This pins the account ones, so a drawer wired to the wrong
 * adapter fails here rather than in production.
 */
import { accountsApi } from '../accounts'
import { apiFetch } from '@/utils/api-fetch'

jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn() }))

const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>

const response = (status: number, body: unknown): Response =>
    ({ ok: status >= 200 && status < 300, status, json: jest.fn().mockResolvedValue(body) }) as unknown as Response

beforeEach(() => jest.clearAllMocks())

it('PATCHes the account route with the label', async () => {
    mockApiFetch.mockResolvedValue(
        response(200, {
            account: {
                id: 'account-1',
                userId: 'user-1',
                bridgeAccountId: 'ext-1',
                type: 'iban',
                identifier: 'DE89370400440532013000',
                details: {
                    bankName: 'N26',
                    accountOwnerName: 'Alice',
                    countryCode: 'DE',
                    countryName: 'Germany',
                },
                label: 'Payroll',
                lastUsedAt: null,
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                chainId: null,
                connector: null,
                bic: null,
                routingNumber: null,
                sortCode: null,
                isActive: true,
                deactivationReason: null,
                isPixRecipient: false,
            },
        })
    )

    const account = await accountsApi.rename('account-1', 'Payroll')

    expect(mockApiFetch).toHaveBeenCalledWith('/users/accounts/account-1', {
        method: 'PATCH',
        body: JSON.stringify({ label: 'Payroll' }),
    })
    expect(account.label).toBe('Payroll')
})

it('throws on a rejected label rather than reporting success', async () => {
    mockApiFetch.mockResolvedValue(response(400, { message: 'too long' }))

    await expect(accountsApi.rename('account-1', 'x'.repeat(16))).rejects.toBeDefined()
})

it('DELETEs the account route', async () => {
    mockApiFetch.mockResolvedValue(response(200, { deleted: true }))

    await accountsApi.remove('account-1')

    expect(mockApiFetch).toHaveBeenCalledWith('/users/accounts/account-1', { method: 'DELETE', idempotent: true })
})

it('throws when the account was not removed', async () => {
    mockApiFetch.mockResolvedValue(response(404, { error: 'Account not found' }))

    await expect(accountsApi.remove('account-1')).rejects.toBeDefined()
})
