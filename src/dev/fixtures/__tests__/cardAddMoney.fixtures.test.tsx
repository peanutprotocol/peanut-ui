/**
 * The card add-money drawer fixtures (TASK-25169) reach the state they name: each fixture's own
 * `/users/me` and `/users/deposit-accounts` answers run through the real `useAddMoneyReadiness` and
 * `drawerBankPlan`, and the crypto fixtures answer the deposit and balance they promise.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { formatUnits } from 'viem'
import type { ReactNode } from 'react'
import { FIXTURES } from '@/dev/fixtures/registry'
import { fixtureRespond } from '@/dev/fixtures/respond'
import { useAddMoneyReadiness } from '@/features/add-money/useAddMoneyReadiness'
import {
    addMoneyGapUsd,
    cryptoAskUsd,
    drawerBankPlan,
    estimatedTargetUsd,
    type DrawerBankPlan,
} from '@/features/add-money/drawer/addMoneyDrawerPlan'
import { CARD_MIN_BALANCE_USD } from '@/features/card/cardAddMoney'
import { addMoneyTargetUsd } from '@/features/payments/flows/qr-pay/quote-gap'
import { selectQrKycGate } from '@/features/payments/flows/qr-pay/qrKycGate.utils'
import { QrKycState } from '@/constants/kyc.consts'
import { getCountryFromPath } from '@/utils/bridge.utils'
import { DEMO_ADDRESS } from '@/constants/demo-data'
import { getDemoBalanceUnits } from '@/utils/demo-balance'

let mockAuthUser: { user?: { userId?: string } } | null = null

jest.mock('@/constants/dev-tools.consts', () => ({ DEV_TOOLS_ENABLED: true }))
jest.mock('@/app/actions/clients', () => ({}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockAuthUser, userId: mockAuthUser?.user?.userId, isFetchingUser: false }),
}))
jest.mock('@/utils/native-platform', () => ({ useHydrationSnapshot: () => null }))
jest.mock('@/utils/api-fetch', () => ({
    apiFetch: (path: string, options?: RequestInit) =>
        jest.requireActual('@/dev/fixtures/respond').fixtureRespond(path, options),
}))

class TestResponse {
    status: number
    constructor(
        private body: unknown,
        init?: { status?: number }
    ) {
        this.status = init?.status ?? 200
    }
    headers = { get: () => 'application/json' }
    get ok() {
        return this.status >= 200 && this.status < 300
    }
    json() {
        return Promise.resolve(typeof this.body === 'string' ? JSON.parse(this.body) : this.body)
    }
    static json(body: unknown, init?: { status?: number }) {
        return new TestResponse(body, init)
    }
}

const originalResponse = global.Response
beforeAll(() => {
    global.Response = TestResponse as unknown as typeof Response
})
afterAll(() => {
    global.Response = originalResponse
})
afterEach(() => {
    window.sessionStorage.clear()
    window.history.replaceState({}, '', '/')
})

function activate(name: string) {
    window.history.replaceState({}, '', `${FIXTURES[name].route}&__fixture=${name}`)
    window.sessionStorage.setItem('peanut_fixture', name)
}

const RHINO_STATUS_KEY = `GET /rhino/status/${DEMO_ADDRESS}`
const read = async (path: string, method = 'GET') => (await fixtureRespond(path, { method })).json()

async function bankPlanOf(name: string): Promise<DrawerBankPlan> {
    activate(name)
    mockAuthUser = await read('/users/me')
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useAddMoneyReadiness(true), { wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    return drawerBankPlan(result.current)
}

const spendableUsd = () => Number(formatUnits(getDemoBalanceUnits(), 6))

describe('card add-money drawer fixtures', () => {
    const names = Object.keys(FIXTURES).filter((name) => name.startsWith('card-add-money-'))

    it('all open the funding step with no card collateral in the balance', () => {
        expect(names.length).toBe(17)
        for (const name of names) {
            expect(FIXTURES[name].route).toBe('/card?card_step=funding')
            expect((FIXTURES[name].responses?.['GET /rain/cards'] as { balance: unknown }).balance).toBeNull()
        }
    })

    it.each([
        ['card-add-money-crypto', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
        ['card-add-money-bank-one', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['card-add-money-bank-opened', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        [
            'card-add-money-bank-two',
            {
                kind: 'rows',
                rows: [
                    { kind: 'account', corridor: 'SEPA_EU' },
                    { kind: 'account', corridor: 'ACH_US' },
                ],
            },
        ],
        ['card-add-money-bank-ars', { kind: 'rows', rows: [{ kind: 'page', corridor: 'BANK_TRANSFER_AR' }] }],
        ['card-add-money-bank-setting-up', { kind: 'setting-up', corridor: 'ACH_US' }],
        ['card-add-money-not-verified', { kind: 'not-verified' }],
        ['card-add-money-under-review', { kind: 'under-review' }],
        ['card-add-money-bank-not-offered', { kind: 'not-offered' }],
        // TASK-25444's fixtures: one bank way each, so Bank opens that page
        ['card-funding-ars', { kind: 'rows', rows: [{ kind: 'page', corridor: 'BANK_TRANSFER_AR' }] }],
        ['card-funding-pix', { kind: 'rows', rows: [{ kind: 'page', corridor: 'PIX_BR' }] }],
        [
            'card-add-money-bank-ars-two',
            {
                kind: 'rows',
                rows: [
                    { kind: 'page', corridor: 'BANK_TRANSFER_AR' },
                    { kind: 'account', corridor: 'ACH_US' },
                ],
            },
        ],
        [
            'card-add-money-bank-pix-two',
            {
                kind: 'rows',
                rows: [
                    { kind: 'page', corridor: 'PIX_BR' },
                    { kind: 'account', corridor: 'ACH_US' },
                ],
            },
        ],
    ])('%s: the bank view is %j', async (name, expected) => {
        expect(await bankPlanOf(name)).toEqual(expected)
    })

    it.each([
        ['card-add-money-crypto', 3.2, 6.8, { askUsd: 10, raisedToMinimum: true }],
        ['card-add-money-crypto-min', 3.2, 6.8, { askUsd: 10, raisedToMinimum: true }],
        ['card-add-money-crypto-gap-above-min', 0, 10, { askUsd: 10, raisedToMinimum: false }],
    ])('%s: $%s spendable, a $%s gap, and the ask %j', async (name, balance, gap, ask) => {
        activate(name)
        const deposit = await read('/rhino/deposit', 'POST')
        expect(deposit.depositAddress).toBe(DEMO_ADDRESS)
        expect(spendableUsd()).toBe(balance)
        expect(addMoneyGapUsd(CARD_MIN_BALANCE_USD, spendableUsd())).toBe(gap)
        expect(cryptoAskUsd(gap, deposit.minDepositLimitUsd)).toEqual(ask)
    })

    it.each([
        ['card-add-money-crypto-short', 4, 7.2],
        ['card-add-money-funded', 10, 13.2],
    ])('%s: the deposit lands as $%s and the balance then reads $%s', async (name, amount, after) => {
        activate(name)
        await read('/users/me')
        expect(spendableUsd()).toBe(3.2)
        // the read at open sees nothing sent yet, so the drawer shows the address first
        expect(await read(`/rhino/status/${DEMO_ADDRESS}`)).toEqual({ status: 'not_started' })
        // then it is on its way, so the processing view shows
        expect(await read(`/rhino/status/${DEMO_ADDRESS}`)).toEqual({ status: 'pending' })
        expect(spendableUsd()).toBe(3.2)
        expect(await read(`/rhino/status/${DEMO_ADDRESS}`)).toEqual({ status: 'completed', amount })
        expect(spendableUsd()).toBe(after)
        // and it stays credited on every later answer
        await read('/users/me')
        expect(spendableUsd()).toBe(after)
        // a clear works as Rhino's does: nothing is on its way after it, and the balance stays credited
        expect((await fixtureRespond(`/rhino/reset-status/${DEMO_ADDRESS}`, { method: 'POST' })).status).toBe(200)
        expect(await read(`/rhino/status/${DEMO_ADDRESS}`)).toEqual({ status: 'not_started' })
        await read('/users/me')
        expect(spendableUsd()).toBe(after)
    })

    it.each(['card-add-money-crypto-short', 'card-add-money-funded'])(
        '%s: credits no deposit below the network minimum, as Rhino would not',
        async (name) => {
            activate(name)
            const { minDepositLimitUsd } = await read('/rhino/deposit', 'POST')
            const { amount } = FIXTURES[name].responses?.[RHINO_STATUS_KEY] as { amount: number }
            expect(amount).toBeGreaterThanOrEqual(minDepositLimitUsd)
        }
    )

    it('still landing: the status reads completed at open and the balance does not move', async () => {
        activate('card-add-money-crypto-still-landing')
        expect(await read(`/rhino/status/${DEMO_ADDRESS}`)).toMatchObject({ status: 'completed', amount: 6.8 })
        expect(await read(`/rhino/status/${DEMO_ADDRESS}`)).toMatchObject({ status: 'completed' })
        expect(spendableUsd()).toBe(3.2)
    })

    it('with nothing sent, the status reads not_started and the balance stays as it was', async () => {
        activate('card-add-money-crypto')
        expect(await read(`/rhino/status/${DEMO_ADDRESS}`)).toEqual({ status: 'not_started' })
        expect(spendableUsd()).toBe(3.2)
    })
})

// TASK-25467: the same drawer on Send, $10 to alice with the card fixtures' $3.20
describe('send add-money drawer fixtures', () => {
    it.each([
        ['send-add-money', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
        ['send-add-money-bank-details', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['send-add-money-bank-sent', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['send-add-money-funded', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
    ])('%s: Send short by $6.80, and the bank choice is %j', async (name, expected) => {
        expect(FIXTURES[name].route).toBe('/send?recipient=alice&amount=10')
        expect(await bankPlanOf(name)).toEqual(expected)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(6.8)
    })

    it('funded: a $10 deposit lands and the balance then covers the $10 send', async () => {
        activate('send-add-money-funded')
        for (let i = 0; i < 3; i++) await read(`/rhino/status/${DEMO_ADDRESS}`)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(0)
    })
})

// TASK-25467: the same drawer on Send a link, a $10 link with the card fixtures' $3.20
describe('send-link add-money drawer fixtures', () => {
    it.each([
        ['send-link-add-money', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
        ['send-link-add-money-bank-details', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['send-link-add-money-bank-sent', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['send-link-add-money-funded', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
    ])('%s: the link short by $6.80, and the bank choice is %j', async (name, expected) => {
        expect(FIXTURES[name].route).toBe('/send?view=link&amount=10')
        expect(await bankPlanOf(name)).toEqual(expected)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(6.8)
    })

    it('funded: a $10 deposit lands and the balance then covers the $10 link', async () => {
        activate('send-link-add-money-funded')
        for (let i = 0; i < 3; i++) await read(`/rhino/status/${DEMO_ADDRESS}`)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(0)
    })
})

// TASK-25467: the same drawer on QR pay, a $10 Pix code (R$55) with the card fixtures' $3.20
describe('qr-pay add-money drawer fixtures', () => {
    it.each([
        ['qr-pay-add-money', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
        ['qr-pay-add-money-bank-sent', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['qr-pay-add-money-funded', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
    ])('%s: short by $6.90 (the $10 plus 1%), and the bank choice is %j', async (name, expected) => {
        expect(FIXTURES[name].route).toMatch(/^\/qr-pay\?qrCode=/)
        expect(await bankPlanOf(name)).toEqual(expected)
        expect(addMoneyGapUsd(addMoneyTargetUsd('10'), spendableUsd())).toBe(6.9)
        activate(name)
        expect(await read('/manteca/qr-payment/init', 'POST')).toMatchObject({ paymentAgainstAmount: '10' })
        // the ID check would cover the payment and its button
        const { capabilities } = await read('/users/me')
        expect(selectQrKycGate({ isLoading: false, ...capabilities }).kycGateState).toBe(QrKycState.PROCEED_TO_PAY)
    })

    it('funded: a $10 deposit lands and the balance then covers the $10.10 target', async () => {
        activate('qr-pay-add-money-funded')
        for (let i = 0; i < 3; i++) await read(`/rhino/status/${DEMO_ADDRESS}`)
        expect(addMoneyGapUsd(addMoneyTargetUsd('10'), spendableUsd())).toBe(0)
    })
})

// TASK-25467: the same drawer on Pay a request, $10 typed on an open-amount request with $3.20
describe('request-pay add-money drawer fixtures', () => {
    it.each([
        ['request-pay-add-money', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
        ['request-pay-add-money-bank-details', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['request-pay-add-money-bank-sent', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['request-pay-add-money-funded', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
    ])('%s: the request short by $6.80, and the bank choice is %j', async (name, expected) => {
        expect(FIXTURES[name].route).toBe('/pay-request?chargeId=fixture-request-add-money&amount=10')
        expect(await bankPlanOf(name)).toEqual(expected)
        expect(await read('/request-charges/fixture-request-add-money')).toMatchObject({ openAmount: true })
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(6.8)
    })

    it('funded: a $10 deposit lands and the balance then covers the $10 payment', async () => {
        activate('request-pay-add-money-funded')
        for (let i = 0; i < 3; i++) await read(`/rhino/status/${DEMO_ADDRESS}`)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(0)
    })
})

// TASK-25467: the same drawer on Contribute to a pot, $10 into a $30 pot with the card fixtures' $3.20
describe('pot add-money drawer fixtures', () => {
    it.each([
        ['pot-add-money', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
        ['pot-add-money-bank-sent', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['pot-add-money-funded', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
    ])('%s: the contribution short by $6.80, and the bank choice is %j', async (name, expected) => {
        expect(FIXTURES[name].route).toBe('/pay-request?id=demo-request&amount=10')
        expect(await bankPlanOf(name)).toEqual(expected)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(6.8)
    })

    it('funded: a $10 deposit lands and the balance then covers the $10 contribution', async () => {
        activate('pot-add-money-funded')
        for (let i = 0; i < 3; i++) await read(`/rhino/status/${DEMO_ADDRESS}`)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(0)
    })
})

// TASK-25467: the same drawer on withdraw, a $10 withdrawal with the card fixtures' $3.20
describe('withdraw add-money drawer fixtures', () => {
    it.each([
        ['withdraw-add-money', '/withdraw?', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
        [
            'withdraw-add-money-bank-sent',
            '/withdraw?',
            { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] },
        ],
        ['withdraw-add-money-funded', '/withdraw?', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
        [
            'withdraw-crypto-add-money',
            '/withdraw/crypto?',
            { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] },
        ],
        [
            'withdraw-crypto-add-money-funded',
            '/withdraw/crypto?',
            { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] },
        ],
    ])('%s: the step short by $6.80, its memory in session storage only', async (name, path, expected) => {
        const fixture = FIXTURES[name]
        expect(fixture.route.startsWith(path)).toBe(true)
        expect(fixture.route).toContain('amount=10')
        expect(fixture.route).toContain('addMoneyReturn=1')
        // the account or the destination address never rides in the URL
        expect(fixture.route).not.toMatch(/0x1111|938636999398030/)
        expect(JSON.parse(fixture.sessionStorage!['withdraw-add-money-return'])).toBeTruthy()
        expect(await bankPlanOf(name)).toEqual(expected)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(6.8)
    })

    it('funded: a $10 deposit lands and the balance then covers the $10 withdrawal', async () => {
        activate('withdraw-crypto-add-money-funded')
        for (let i = 0; i < 3; i++) await read(`/rhino/status/${DEMO_ADDRESS}`)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(0)
    })
})

// TASK-25467: the same drawer on a bank withdrawal's review, $10 with the card fixtures' $3.20
describe('withdraw-bank add-money drawer fixtures', () => {
    it.each([
        ['withdraw-bank-add-money', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
        ['withdraw-bank-add-money-bank-sent', { kind: 'rows', rows: [{ kind: 'account', corridor: 'ACH_US' }] }],
        ['withdraw-bank-add-money-funded', { kind: 'rows', rows: [{ kind: 'page', corridor: 'ACH_US' }] }],
    ])('%s: the withdrawal short by $6.80, and the bank choice is %j', async (name, expected) => {
        const { route } = FIXTURES[name]
        expect(route).toBe('/withdraw/usa/bank?step=review&amount=10&account=fixture-us-1')
        // a path that names no country sends the page back to /withdraw
        expect(getCountryFromPath(route.split('/')[2])?.id).toBe('US')
        expect(await bankPlanOf(name)).toEqual(expected)
        // the review finds the account the URL names among the saved ones
        expect((mockAuthUser as { accounts?: Array<{ id: string }> }).accounts?.map((a) => a.id)).toContain(
            'fixture-us-1'
        )
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(6.8)
    })

    it('funded: a $10 deposit lands and the balance then covers the $10 withdrawal', async () => {
        activate('withdraw-bank-add-money-funded')
        for (let i = 0; i < 3; i++) await read(`/rhino/status/${DEMO_ADDRESS}`)
        expect(addMoneyGapUsd(10, spendableUsd())).toBe(0)
    })
})

// TASK-25467: Argentina's amount step and the Pix form, short and then funded
describe('withdraw-ars and withdraw-pix add-money fixtures', () => {
    it.each([
        ['withdraw-ars-add-money', 10, 6.8],
        // R$503 debits $92.504310; plus 1% is $93.43
        ['pix-withdraw-add-money', estimatedTargetUsd(92.50431), 52.93],
    ])('%s: short by the gap the button names', async (name, targetUsd, gap) => {
        activate(name)
        // any answer the fixture serves applies its balance
        await read('/users/me')
        expect(addMoneyGapUsd(targetUsd, spendableUsd())).toBe(gap)
    })

    it('the Pix fixture offers Pix in the drawer', async () => {
        expect(await bankPlanOf('pix-withdraw-add-money')).toEqual({
            kind: 'rows',
            rows: [{ kind: 'page', corridor: 'PIX_BR' }],
        })
    })

    it.each([
        ['withdraw-ars-add-money-funded', 10],
        ['pix-withdraw-add-money-funded', estimatedTargetUsd(92.50431)],
    ])('%s: the deposit lands and the balance then covers it', async (name, targetUsd) => {
        activate(name)
        for (let i = 0; i < 3; i++) await read(`/rhino/status/${DEMO_ADDRESS}`)
        expect(addMoneyGapUsd(targetUsd, spendableUsd())).toBe(0)
    })
})

// "I've sent the transfer" closes the drawer; the step under it already shows the note while the drawer slides out
describe('bank-sent views', () => {
    const views = Object.entries(FIXTURES)
        .filter(([name]) => name.endsWith('-add-money-bank-sent'))
        .flatMap(([, fixture]) => fixture.views ?? [])

    it.each(views.map((view) => [view.id, view.expectSelector!]))(
        '%s waits for the drawer to leave',
        (id, selector) => {
            const note = `<div data-testid="${id.replace(/-view$/, '')}"></div>`
            document.body.innerHTML = `${note}<div data-vaul-drawer data-state="closed"></div>`
            expect(document.querySelector(selector)).toBeNull()
            document.body.innerHTML = note
            expect(document.querySelector(selector)).not.toBeNull()
        }
    )
})
