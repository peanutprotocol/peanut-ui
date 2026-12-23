import { bridgeTosCountryForAction, resolveBridgeTosActionKey } from '@/utils/bridge-tos.utils'
import type { FeatureReport, NextAction } from '@/types/capabilities'

const BASE_TOS: NextAction = { key: 'accept-tos', kind: 'accept-tos', purpose: 'unlock-bridge' }
const SEPA_TOS: NextAction = { key: 'accept-tos:sepa', kind: 'accept-tos', purpose: 'unlock-bridge-sepa' }

const report = (accounts: FeatureReport['bank']['accounts'], bankAction?: string): FeatureReport => ({
    qr: { state: 'on' },
    card: { state: 'ready' },
    local: { state: 'ready', accounts: {} },
    bank: {
        state: bankAction ? 'action_required' : 'on',
        ...(bankAction ? { action: bankAction } : {}),
        accounts,
    },
})

describe('resolveBridgeTosActionKey', () => {
    it('matches the exact account accept-tos action key by currency', () => {
        const features = report(
            {
                USD: { state: 'action_required', action: 'accept-tos' },
                EUR: { state: 'action_required', action: 'accept-tos:sepa' },
            },
            'accept-tos'
        )
        expect(
            resolveBridgeTosActionKey({
                capabilities: { features, nextActions: [BASE_TOS, SEPA_TOS] },
                currency: 'EUR',
            })
        ).toBe('accept-tos:sepa')
        expect(
            resolveBridgeTosActionKey({
                capabilities: { features, nextActions: [BASE_TOS, SEPA_TOS] },
                currency: 'USD',
            })
        ).toBe('accept-tos')
    })

    it('maps a country jurisdiction to its currency when currency is omitted', () => {
        const features = report({
            EUR: { state: 'action_required', action: 'accept-tos:sepa' },
            USD: { state: 'action_required', action: 'accept-tos' },
        })
        expect(
            resolveBridgeTosActionKey({
                capabilities: { features, nextActions: [BASE_TOS, SEPA_TOS] },
                country: 'DE',
            })
        ).toBe('accept-tos:sepa')
        expect(
            resolveBridgeTosActionKey({
                capabilities: { features, nextActions: [BASE_TOS, SEPA_TOS] },
                country: 'US',
            })
        ).toBe('accept-tos')
    })

    it('falls back to a single unambiguous accept-tos action without conflating multiple variants', () => {
        expect(resolveBridgeTosActionKey({ nextActions: [BASE_TOS] })).toBe('accept-tos')
        expect(resolveBridgeTosActionKey({ nextActions: [BASE_TOS, SEPA_TOS], country: 'US' })).toBeUndefined()
        expect(resolveBridgeTosActionKey({ nextActions: [BASE_TOS, SEPA_TOS], country: 'DE' })).toBe('accept-tos:sepa')
    })
})

describe('bridgeTosCountryForAction', () => {
    it('derives EU for accept-tos:sepa and maps explicit action currency', () => {
        expect(bridgeTosCountryForAction(SEPA_TOS)).toBe('EU')
        expect(bridgeTosCountryForAction({ ...BASE_TOS, currency: 'USD' })).toBe('US')
        expect(bridgeTosCountryForAction({ ...BASE_TOS, currency: 'MXN' })).toBe('MX')
        expect(bridgeTosCountryForAction(BASE_TOS)).toBeUndefined()
    })
})
