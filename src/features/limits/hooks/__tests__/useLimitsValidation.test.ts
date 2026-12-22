import { renderHook } from '@testing-library/react'
import { useLimitsValidation } from '../useLimitsValidation'
import { getLimitsWarningCardProps } from '../../utils'
import type { UserLimitsResponse } from '@/interfaces/interfaces'

let mockLimits: UserLimitsResponse
let mockRoutes: Array<{ operation: string; method: string; provider?: string; state: string }> = []
let mockRails: Array<Record<string, unknown>> = []

jest.mock('@/hooks/useLimits', () => ({
    useLimits: () => ({
        limits: mockLimits,
        mantecaLimits: mockLimits.manteca,
        bridgeLimits: mockLimits.bridge,
        aveniaLimits: mockLimits.avenia ?? null,
        isLoading: false,
        hasMantecaLimits: !!mockLimits.manteca && mockLimits.manteca.length > 0,
        hasBridgeLimits: !!mockLimits.bridge,
    }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: { rails: mockRails, nextActions: [], restrictions: [], routes: mockRoutes },
    }),
}))

// Manteca's Brazil EXCHANGE limit is denominated in USDT: $100 left this month
const MANTECA_BRA_USDT = {
    exchangeCountry: 'BRA',
    type: 'EXCHANGE' as const,
    asset: 'USDT',
    yearlyLimit: '12000',
    availableYearlyLimit: '1000',
    monthlyLimit: '1000',
    availableMonthlyLimit: '100',
}
const MANTECA_ARG_ARS = {
    exchangeCountry: 'ARG',
    type: 'EXCHANGE' as const,
    asset: 'ARS',
    yearlyLimit: '24000000',
    availableYearlyLimit: '10000000',
    monthlyLimit: '6000000',
    availableMonthlyLimit: '1725000',
}
const AVENIA = {
    currency: 'BRL' as const,
    deposit: { brlLeft: '120000.00', usdLeft: '18500.00', blocked: false },
    payout: { brlLeft: '2000.00', usdLeft: '370.00', blocked: false },
}
const pixRoutes = (provider: string) =>
    ['deposit', 'withdraw', 'pay'].map((operation) => ({ operation, method: 'PIX_BR', provider, state: 'ready' }))

const MANTECA_RAIL = {
    id: 'manteca.bank_transfer_ar',
    provider: 'manteca',
    method: 'BANK_TRANSFER_AR',
    channel: 'bank',
    country: 'AR',
    currency: 'ARS',
    status: 'enabled',
}

describe('useLimitsValidation: a BRL operation reads the limits of the provider its route names', () => {
    beforeEach(() => {
        mockLimits = { manteca: [MANTECA_BRA_USDT], bridge: null, avenia: AVENIA }
        mockRails = []
    })

    // API review 2 (8208ebba5): Manteca's failed read answers manteca: null, not a 500
    it('a Manteca user whose Manteca limits could not be read gets no limit check, never the foreign QR cap', () => {
        mockRoutes = pixRoutes('manteca')
        mockRails = [MANTECA_RAIL]
        mockLimits = { manteca: null, bridge: null, avenia: null, unavailable: ['manteca'] }
        const { result } = renderHook(() =>
            useLimitsValidation({ flowType: 'qr-payment', amount: '5000', currency: 'ARS' })
        )
        expect(result.current.isBlocking).toBe(false)
        expect(result.current.remainingLimit).toBeNull()
        expect(result.current.limitsUnavailable).toBe(true)
    })

    // review 2, finding 3: the API answers manteca: null for a user with only a Manteca QR pool rail too
    it('a Manteca rail whose limits the API does not list as unreadable has no Manteca limits: the foreign QR cap', () => {
        mockRoutes = pixRoutes('manteca')
        mockRails = [MANTECA_RAIL]
        mockLimits = { manteca: null, bridge: null, avenia: null, unavailable: [] }
        const { result } = renderHook(() =>
            useLimitsValidation({ flowType: 'qr-payment', amount: '5000', currency: 'ARS' })
        )
        expect(result.current.limitsUnavailable).toBe(false)
        expect(result.current.isBlocking).toBe(true)
    })

    it('an Avenia operation whose room the API could not read checks nothing here and says so', () => {
        mockRoutes = pixRoutes('avenia')
        mockLimits = { manteca: null, bridge: null, avenia: null, unavailable: ['avenia'] }
        const { result } = renderHook(() =>
            useLimitsValidation({ flowType: 'qr-payment', amount: '5000', currency: 'BRL' })
        )
        expect(result.current.isBlocking).toBe(false)
        expect(result.current.limitsUnavailable).toBe(true)
    })

    it('a user with no Manteca account keeps the foreign QR cap', () => {
        mockRoutes = []
        mockLimits = { manteca: null, bridge: null, avenia: null }
        const { result } = renderHook(() =>
            useLimitsValidation({ flowType: 'qr-payment', amount: '5000', currency: 'ARS' })
        )
        expect(result.current.limitsUnavailable).toBe(false)
        expect(result.current.isBlocking).toBe(true)
    })

    it('checks an Avenia QR payment against Avenia’s payout room, not Manteca’s smaller BRL limit', () => {
        mockRoutes = pixRoutes('avenia')
        const { result } = renderHook(() =>
            useLimitsValidation({ flowType: 'qr-payment', amount: '200', currency: 'BRL' })
        )
        expect(result.current.isBlocking).toBe(false)
        expect(result.current.remainingLimit).toBe(370)
        expect(result.current.limitCurrency).toBe('USD')
        expect(result.current.servedByAvenia).toBe(true)
    })

    it('blocks an Avenia withdrawal over the USD left this month, with the reset days', () => {
        mockRoutes = pixRoutes('avenia')
        const { result } = renderHook(() =>
            useLimitsValidation({ flowType: 'offramp', amount: '400', currency: 'BRL' })
        )
        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(370)
        expect(result.current.daysUntilReset).toBeGreaterThan(0)
    })

    it('reads Pix in for a deposit, and a blocked room blocks any amount', () => {
        mockRoutes = pixRoutes('avenia')
        mockLimits = {
            manteca: null,
            bridge: null,
            avenia: { ...AVENIA, deposit: { brlLeft: null, usdLeft: null, blocked: true } },
        }
        const { result } = renderHook(() => useLimitsValidation({ flowType: 'onramp', amount: '1', currency: 'BRL' }))
        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(0)
    })

    it('keeps Manteca’s limit when the route names Manteca', () => {
        mockRoutes = pixRoutes('manteca')
        const { result } = renderHook(() =>
            useLimitsValidation({ flowType: 'qr-payment', amount: '200', currency: 'BRL' })
        )
        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(100)
        expect(result.current.limitCurrency).toBe('USD')
        expect(result.current.servedByAvenia).toBe(false)
    })

    it('checks nothing locally while Avenia’s room is unread: the API’s refusal still holds', () => {
        mockRoutes = pixRoutes('avenia')
        mockLimits = { manteca: [MANTECA_BRA_USDT], bridge: null, avenia: null }
        const { result } = renderHook(() =>
            useLimitsValidation({ flowType: 'qr-payment', amount: '200', currency: 'BRL' })
        )
        expect(result.current.isBlocking).toBe(false)
        expect(result.current.remainingLimit).toBeNull()
    })

    it('leaves ARS on Manteca whatever the Pix routes say', () => {
        mockRoutes = pixRoutes('avenia')
        mockLimits = { manteca: [MANTECA_ARG_ARS], bridge: null }
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'qr-payment',
                amount: '1500',
                localAmount: '2580000',
                currency: 'ARS',
                exchangeRate: 1720,
            })
        )
        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(1725000)
        expect(result.current.limitCurrency).toBe('ARS')
    })
})

describe('useLimitsValidation: Manteca currency conversion (TASK-26136)', () => {
    beforeEach(() => {
        mockRoutes = []
        mockRails = [MANTECA_RAIL]
        mockLimits = { manteca: [MANTECA_ARG_ARS], bridge: null, avenia: null }
    })

    it('warns with real remaining ARS limit (never ARS 2,000) when AR user is below 30% monthly headroom', () => {
        // Michael Koh repro: 1,725,000 / 6,000,000 ARS left (~28.75%), withdrawing $500 / ARS 860,000
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '500',
                localAmount: '860000',
                currency: 'ARS',
                exchangeRate: 1720,
            })
        )

        expect(result.current.isBlocking).toBe(false)
        expect(result.current.isWarning).toBe(true)
        expect(result.current.remainingLimit).toBe(1725000)
        expect(result.current.totalLimit).toBe(6000000)
        expect(result.current.limitCurrency).toBe('ARS')
        expect(result.current.daysUntilReset).toBeGreaterThan(0)

        const cardProps = getLimitsWarningCardProps({
            validation: result.current,
            flowType: 'offramp',
            currency: result.current.currency,
        })
        expect(cardProps?.type).toBe('attention')
        expect(cardProps?.items[0]?.text).not.toContain('ARS 2,000')
        expect(cardProps?.items[0]?.text).toBe('You can withdraw up to ARS 1,725,000')
    })

    it('blocks when ARS amount exceeds availableMonthlyLimit even though USD amount < raw ARS number', () => {
        // $1,500 USD = ARS 2,580,000 > ARS 1,725,000 remaining (old bug compared 1500 < 1725000 and did not block)
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '1500',
                localAmount: '2580000',
                currency: 'ARS',
                exchangeRate: 1720,
            })
        )

        expect(result.current.isBlocking).toBe(true)
        expect(result.current.isWarning).toBe(false)
        expect(result.current.remainingLimit).toBe(1725000)
        expect(result.current.limitCurrency).toBe('ARS')
        expect(result.current.daysUntilReset).toBeGreaterThan(0)
    })

    it('converts USD amount via exchangeRate when localAmount is omitted (e.g. USD denomination mode)', () => {
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'onramp',
                amount: '1500',
                currency: 'ARS',
                exchangeRate: 1720,
            })
        )

        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(1725000)
        expect(result.current.limitCurrency).toBe('ARS')
    })

    it('blocks on $2,000 USD per-tx cap when monthly ARS headroom is larger than $2,000 USD', () => {
        mockLimits = {
            manteca: [{ ...MANTECA_ARG_ARS, availableMonthlyLimit: '6000000' }],
            bridge: null,
            avenia: null,
        }
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '2500',
                localAmount: '3625000',
                currency: 'ARS',
                exchangeRate: 1450,
            })
        )

        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(2000)
        expect(result.current.totalLimit).toBe(2000)
        expect(result.current.limitCurrency).toBe('USD')
        expect(result.current.daysUntilReset).toBeNull()

        const cardProps = getLimitsWarningCardProps({
            validation: result.current,
            flowType: 'offramp',
            currency: result.current.currency,
        })
        expect(cardProps?.type).toBe('error')
        expect(cardProps?.items[0]?.text).toBe('You can withdraw up to $2,000 per transaction')
    })

    it('blocks on the tighter monthly ARS cap when $2,500 exceeds both per-tx and remaining monthly room', () => {
        // 1,725,000 ARS at 1720 = ~$1,003 USD < $2,000 per-tx max, so monthly cap is tighter
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '2500',
                localAmount: '4300000',
                currency: 'ARS',
                exchangeRate: 1720,
            })
        )

        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(1725000)
        expect(result.current.limitCurrency).toBe('ARS')
        expect(result.current.daysUntilReset).toBeGreaterThan(0)
    })

    it('warns with real monthly ARS remaining even when availableMonthly exceeds $2,000 USD', () => {
        // 5,000,000 / 25,000,000 ARS left (20% < 30%), ~$3,448 USD > $2,000 USD
        mockLimits = {
            manteca: [
                {
                    ...MANTECA_ARG_ARS,
                    monthlyLimit: '25000000',
                    availableMonthlyLimit: '5000000',
                },
            ],
            bridge: null,
            avenia: null,
        }
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '500',
                localAmount: '725000',
                currency: 'ARS',
                exchangeRate: 1450,
            })
        )

        expect(result.current.isBlocking).toBe(false)
        expect(result.current.isWarning).toBe(true)
        expect(result.current.remainingLimit).toBe(5000000)
        expect(result.current.limitCurrency).toBe('ARS')
        expect(result.current.daysUntilReset).toBeGreaterThan(0)
    })

    it('uses localAmount directly so withdrawing exact remaining ARS is not blocked by USD rounding drift', () => {
        // 1,725,000 / 1450 = 1189.655... -> AmountInput rounds USD to 1189.66 (1189.66 * 1450 = 1,725,007)
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '1189.66',
                localAmount: '1725000',
                currency: 'ARS',
                exchangeRate: 1450,
            })
        )

        expect(result.current.isBlocking).toBe(false)
        expect(result.current.isWarning).toBe(true)
        expect(result.current.remainingLimit).toBe(1725000)
        expect(result.current.limitCurrency).toBe('ARS')
    })

    it('derives USD amount from localAmount + exchangeRate when usdAmount has not synced yet', () => {
        mockLimits = {
            manteca: [{ ...MANTECA_ARG_ARS, availableMonthlyLimit: '6000000' }],
            bridge: null,
            avenia: null,
        }
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'onramp',
                amount: '',
                localAmount: '3625000',
                currency: 'ARS',
                exchangeRate: 1450,
            })
        )

        // 3,625,000 / 1450 = $2,500 > $2,000 per-tx cap
        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(2000)
        expect(result.current.limitCurrency).toBe('USD')
    })

    it('fails safely on monthly check when exchangeRate is missing/loading, while still enforcing USD per-tx cap', () => {
        const { result: withinPerTx } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '1500',
                currency: 'ARS',
                exchangeRate: null,
            })
        )
        expect(withinPerTx.current.isBlocking).toBe(false)
        expect(withinPerTx.current.isWarning).toBe(false)
        expect(withinPerTx.current.remainingLimit).toBe(1725000)
        expect(withinPerTx.current.limitCurrency).toBe('ARS')

        const { result: overPerTx } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '2500',
                currency: 'ARS',
                exchangeRate: undefined,
            })
        )
        expect(overPerTx.current.isBlocking).toBe(true)
        expect(overPerTx.current.remainingLimit).toBe(2000)
        expect(overPerTx.current.limitCurrency).toBe('USD')
        expect(overPerTx.current.daysUntilReset).toBeNull()
    })

    it('blocks immediately when availableMonthlyLimit is 0 even without an exchangeRate, and stays quiet on empty amount', () => {
        mockLimits = {
            manteca: [{ ...MANTECA_ARG_ARS, availableMonthlyLimit: '0' }],
            bridge: null,
            avenia: null,
        }
        const { result: withAmount } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '10',
                currency: 'ARS',
                exchangeRate: null,
            })
        )
        expect(withAmount.current.isBlocking).toBe(true)
        expect(withAmount.current.remainingLimit).toBe(0)
        expect(withAmount.current.limitCurrency).toBe('ARS')

        const { result: emptyAmount } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '',
                currency: 'ARS',
                exchangeRate: null,
            })
        )
        expect(emptyAmount.current.isBlocking).toBe(false)
        expect(emptyAmount.current.isWarning).toBe(false)
    })

    it('validates Brazil USDT-denominated Manteca limits in USD without requiring an exchange rate', () => {
        mockRoutes = pixRoutes('manteca')
        mockLimits = {
            manteca: [
                {
                    exchangeCountry: 'BRAZIL',
                    type: 'EXCHANGE',
                    asset: 'USDT',
                    yearlyLimit: '25000',
                    availableYearlyLimit: '10000',
                    monthlyLimit: '5000',
                    availableMonthlyLimit: '1200',
                },
            ],
            bridge: null,
            avenia: null,
        }

        const { result: warning } = renderHook(() =>
            useLimitsValidation({ flowType: 'offramp', amount: '500', currency: 'BRL' })
        )
        expect(warning.current.isBlocking).toBe(false)
        expect(warning.current.isWarning).toBe(true)
        expect(warning.current.remainingLimit).toBe(1200)
        expect(warning.current.limitCurrency).toBe('USD')

        const { result: blocked } = renderHook(() =>
            useLimitsValidation({ flowType: 'offramp', amount: '1500', currency: 'BRL' })
        )
        expect(blocked.current.isBlocking).toBe(true)
        expect(blocked.current.remainingLimit).toBe(1200)
        expect(blocked.current.limitCurrency).toBe('USD')
        expect(blocked.current.daysUntilReset).toBeGreaterThan(0)
    })

    it('validates BRL-denominated Manteca limits using BRL amounts and reports limitCurrency BRL', () => {
        mockRoutes = pixRoutes('manteca')
        mockLimits = {
            manteca: [
                {
                    exchangeCountry: 'BRA',
                    type: 'EXCHANGE',
                    asset: 'BRL',
                    yearlyLimit: '120000',
                    availableYearlyLimit: '100000',
                    monthlyLimit: '10000',
                    availableMonthlyLimit: '2000',
                },
            ],
            bridge: null,
            avenia: null,
        }

        const { result: blocked } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '400',
                localAmount: '2320',
                currency: 'BRL',
                exchangeRate: 5.8,
            })
        )
        expect(blocked.current.isBlocking).toBe(true)
        expect(blocked.current.remainingLimit).toBe(2000)
        expect(blocked.current.limitCurrency).toBe('BRL')

        const cardProps = getLimitsWarningCardProps({
            validation: blocked.current,
            flowType: 'offramp',
            currency: blocked.current.currency,
        })
        expect(cardProps?.items[0]?.text).toBe('You can withdraw up to R$ 2,000')
    })

    it('floors sub-cent remaining limits to at most 2 decimals and handles corporate unlimited caps', () => {
        mockLimits = {
            manteca: [{ ...MANTECA_ARG_ARS, availableMonthlyLimit: '1500.999' }],
            bridge: null,
            avenia: null,
        }
        const { result: floored } = renderHook(() =>
            useLimitsValidation({
                flowType: 'qr-payment',
                amount: '10',
                localAmount: '17200',
                currency: 'ARS',
                exchangeRate: 1720,
            })
        )
        expect(floored.current.isBlocking).toBe(true)
        expect(floored.current.remainingLimit).toBe(1500.99)

        mockLimits = {
            manteca: [{ ...MANTECA_ARG_ARS, monthlyLimit: '1e+22', availableMonthlyLimit: '9.999e+21' }],
            bridge: null,
            avenia: null,
        }
        const { result: unlimitedOk } = renderHook(() =>
            useLimitsValidation({
                flowType: 'qr-payment',
                amount: '500',
                localAmount: '725000',
                currency: 'ARS',
                exchangeRate: 1450,
            })
        )
        expect(unlimitedOk.current.isBlocking).toBe(false)
        expect(unlimitedOk.current.isWarning).toBe(false)

        const { result: unlimitedPerTx } = renderHook(() =>
            useLimitsValidation({
                flowType: 'qr-payment',
                amount: '2500',
                localAmount: '3625000',
                currency: 'ARS',
                exchangeRate: 1450,
            })
        )
        expect(unlimitedPerTx.current.isBlocking).toBe(true)
        expect(unlimitedPerTx.current.remainingLimit).toBe(2000)
        expect(unlimitedPerTx.current.limitCurrency).toBe('USD')
    })

    // F22: cross-border Manteca user (e.g. AR account paying BRL QR) falls back to foreign QR cap
    it('falls back to the $2,000 USD foreign QR cap for cross-border Manteca users without a matching currency limit (F22)', () => {
        mockRoutes = pixRoutes('manteca')
        mockLimits = { manteca: [MANTECA_ARG_ARS], bridge: null, avenia: null }

        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'qr-payment',
                amount: '2500',
                localAmount: '14500',
                currency: 'BRL',
                exchangeRate: 5.8,
            })
        )
        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(2000)
        expect(result.current.limitCurrency).toBe('USD')
        expect(result.current.daysUntilReset).toBeNull()
    })

    // F25: AmountInput 2-decimal USD floor must not bypass the $2,000 per-tx cap
    it('blocks when localAmount / exchangeRate exceeds $2,000 even if amount was floored to 2000.00 (F25)', () => {
        mockLimits = {
            manteca: [{ ...MANTECA_ARG_ARS, availableMonthlyLimit: '6000000' }],
            bridge: null,
            avenia: null,
        }
        // 2,900,010 / 1450 = 2000.0069 > 2000, while rounded amount = '2000.00'
        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '2000.00',
                localAmount: '2900010',
                currency: 'ARS',
                exchangeRate: 1450,
            })
        )
        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(2000)
        expect(result.current.limitCurrency).toBe('USD')
        expect(result.current.limitWindow).toBe('per-transaction')
    })

    // Yearly cap binding: Math.min(availableMonthly, availableYearly), omitting misleading monthly reset days
    it('binds to availableYearlyLimit when lower than availableMonthlyLimit and omits monthly reset days', () => {
        mockLimits = {
            manteca: [
                {
                    ...MANTECA_ARG_ARS,
                    monthlyLimit: '6000000',
                    availableMonthlyLimit: '5000000',
                    yearlyLimit: '24000000',
                    availableYearlyLimit: '450000',
                },
            ],
            bridge: null,
            avenia: null,
        }

        const { result } = renderHook(() =>
            useLimitsValidation({
                flowType: 'offramp',
                amount: '400',
                localAmount: '580000',
                currency: 'ARS',
                exchangeRate: 1450,
            })
        )
        expect(result.current.isBlocking).toBe(true)
        expect(result.current.remainingLimit).toBe(450000)
        expect(result.current.totalLimit).toBe(24000000)
        expect(result.current.limitCurrency).toBe('ARS')
        expect(result.current.daysUntilReset).toBeNull()
        expect(result.current.limitWindow).toBe('yearly')

        const cardProps = getLimitsWarningCardProps({
            validation: result.current,
            flowType: 'offramp',
            currency: result.current.currency,
        })
        expect(cardProps?.items).toHaveLength(1)
        expect(cardProps?.items[0]?.text).toBe('You can withdraw up to ARS 450,000')
        expect(cardProps?.items[0]?.perTransaction).toBe(false)
    })
})

describe('useLimitsValidation: an amount at the $2,000 cap', () => {
    beforeEach(() => {
        mockRoutes = []
        mockRails = [MANTECA_RAIL]
        mockLimits = {
            manteca: [{ ...MANTECA_ARG_ARS, monthlyLimit: '6000000', availableMonthlyLimit: '6000000' }],
            bridge: null,
            avenia: null,
        }
    })
    const check = (options: { amount: string; localAmount: string; exchangeRate: number; isUsdExact?: boolean }) =>
        renderHook(() => useLimitsValidation({ flowType: 'offramp', currency: 'ARS', ...options })).result.current

    it('allows exactly $2,000 at a rate whose division leaves float noise', () => {
        expect(3493240 / 1746.62).toBeGreaterThan(2000)
        expect(check({ amount: '2000.00', localAmount: '3493240', exchangeRate: 1746.62 }).isBlocking).toBe(false)
    })

    it('blocks one centavo over the cap', () => {
        const result = check({ amount: '2000.00', localAmount: '3493240.01', exchangeRate: 1746.62 })
        expect(result.isBlocking).toBe(true)
        expect(result.remainingLimit).toBe(2000)
        expect(result.limitWindow).toBe('per-transaction')
    })

    it('reads an exact USD amount as it is, not through its rounded conversion', () => {
        // 2000 x 1746.623456 = 3,493,246.912, which a cent field may hold as .92: $2,000.0000046
        const rounded = { amount: '2000', localAmount: '3493246.92', exchangeRate: 1746.623456 }
        expect(check({ ...rounded, isUsdExact: true }).isBlocking).toBe(false)
        expect(check(rounded).isBlocking).toBe(true)
        // one USDC base unit over is a real overage
        expect(check({ ...rounded, amount: '2000.000001', isUsdExact: true }).isBlocking).toBe(true)
    })

    it('checks a lock that is not on screen against the same limits', () => {
        const onScreen = check({ amount: '1999.31', localAmount: '2900000', exchangeRate: 1450.5 })
        expect(onScreen.isBlocking).toBe(false)
        const lock = { amount: '2009.353889', localAmount: '2900000.00', exchangeRate: 1443.25, isUsdExact: true }
        expect(onScreen.validateAmount(lock)).toMatchObject({ isBlocking: true, limitWindow: 'per-transaction' })
        expect(onScreen.validateAmount({ ...lock, amount: '1999.31' }).isBlocking).toBe(false)
    })
})
