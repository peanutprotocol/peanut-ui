import {
    findPixRoute,
    pixCorridorGate,
    pixDepositOffered,
    pixDepositProviderRefused,
    pixKeySend,
    pixPayBlock,
    pixRefusalCopy,
    pixResidencePaused,
    pixRouteGate,
    pixRouteOpen,
    pixRouteReportEntry,
    pixScreen,
    pixSendOffered,
    pixSendTarget,
    withPixRoute,
} from '../pixRoute.utils'
import { pixDepositCodeUrl } from '../pix.routes'
import type { CapabilityRoute, FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { LOCAL_SERVED_ELSEWHERE_REASON, statusWord } from '@/features/kyc-features/report'
import { DEMO_USER } from '@/constants/demo-data'
import { RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import { isAddressStepGate } from '@/features/deposit-accounts/addressStep'
import { gateFromEntry, type GateState } from '@/utils/capability-gate'

const route = (overrides: Partial<CapabilityRoute> = {}): CapabilityRoute => ({
    operation: 'deposit',
    method: 'PIX_BR',
    provider: 'avenia',
    state: 'ready',
    candidates: [{ provider: 'avenia', state: 'ready' }],
    ...overrides,
})

it.each(['residence_unresolved', 'residence_address_in_review'])(
    'preserves a local address blocker over a ready Pix route: %s',
    (reason) => {
        const report = DEMO_USER.capabilities!.features!
        const entry = { state: 'setting_up' as const, reason }
        const blocked = { ...report, local: { ...entry, accounts: { BRL: entry } } }
        expect(withPixRoute(blocked, [route()]).local.accounts.BRL).toEqual(entry)
    }
)

describe('findPixRoute', () => {
    it("picks the operation's PIX_BR route", () => {
        const withdraw = route({ operation: 'withdraw', provider: 'manteca' })
        expect(findPixRoute([route({ method: 'SPEI_MX' }), withdraw, route()], 'withdraw')).toBe(withdraw)
        expect(findPixRoute(undefined, 'deposit')).toBeUndefined()
    })
})

describe('pixScreen', () => {
    it("mounts the one Pix flow for whichever provider the route names, whatever the user's step", () => {
        expect(pixScreen(route(), false)).toBe('flow')
        expect(pixScreen(route({ state: 'action_required', action: 'activate' }), false)).toBe('flow')
        expect(pixScreen(route({ provider: 'manteca', candidates: [] }), false)).toBe('flow')
    })

    it("shows a refused route as not available, never its candidates' screens", () => {
        const refused = (provider: 'avenia' | 'manteca') =>
            route({ provider: null, state: 'refused', candidates: [{ provider, state: 'refused' }] })
        expect(pixScreen(refused('avenia'), false)).toBe('unavailable')
        expect(pixScreen(refused('manteca'), false)).toBe('unavailable')
    })

    it('shows the outage screen for a paused route, and waits while capabilities load', () => {
        expect(pixScreen(route({ state: 'paused' }), false)).toBe('paused')
        expect(pixScreen(route(), true)).toBe('loading')
        expect(pixScreen(undefined, false)).toBe('unavailable')
    })
})

describe('pixRouteOpen', () => {
    it('is open for a route the API sent and did not refuse, paused included', () => {
        expect(pixRouteOpen(route())).toBe(true)
        expect(pixRouteOpen(route({ state: 'action_required', action: 'activate' }))).toBe(true)
        expect(pixRouteOpen(route({ state: 'pending' }))).toBe(true)
        expect(pixRouteOpen(route({ state: 'paused' }))).toBe(true)
        expect(pixRouteOpen(route({ provider: null, state: 'paused' }))).toBe(true)
    })

    it('is closed without a route, and for a refused one', () => {
        expect(pixRouteOpen(undefined)).toBe(false)
        expect(pixRouteOpen(route({ provider: null, state: 'refused' }))).toBe(false)
    })
})

describe('pixDepositOffered', () => {
    const residencePaused = { code: 'residence_paused', userMessage: '' }
    const manteca = (overrides: Partial<CapabilityRoute> = {}) =>
        route({ provider: 'manteca', candidates: [{ provider: 'manteca', state: 'ready' }], ...overrides })

    it('offers Pix on Home on a route on Avenia, whatever the step: active, setting up, under review', () => {
        expect(pixDepositOffered(route())).toBe(true)
        expect(pixDepositOffered(route({ state: 'action_required', action: 'verify' }))).toBe(true)
        expect(pixDepositOffered(route({ state: 'action_required', action: 'activate' }))).toBe(true)
        expect(pixDepositOffered(route({ state: 'pending' }))).toBe(true)
    })

    it('keeps the row through an outage of Avenia: the Pix page shows the outage', () => {
        const outage = { code: 'provider_paused', userMessage: '' }
        expect(pixDepositOffered(route({ state: 'paused', reason: outage }))).toBe(true)
    })

    // Aleks, 2026-11-14: every user outside Brazil has a Manteca route; Pix on Home is for Avenia's users
    it('offers no Pix on a Manteca route, whatever its step', () => {
        expect(pixDepositOffered(manteca())).toBe(false)
        expect(pixDepositOffered(manteca({ state: 'action_required', action: 'activate' }))).toBe(false)
        expect(pixDepositOffered(manteca({ state: 'pending' }))).toBe(false)
        expect(pixDepositOffered(manteca({ state: 'paused' }))).toBe(false)
    })

    it('offers no Pix under the Brazil pause, with no provider or with Avenia inside its rollout', () => {
        expect(pixDepositOffered(route({ provider: null, state: 'paused', reason: residencePaused }))).toBe(false)
        expect(pixDepositOffered(route({ state: 'paused', reason: residencePaused }))).toBe(false)
    })

    it('offers no Pix without a route, nor for a refused one', () => {
        expect(pixDepositOffered(undefined)).toBe(false)
        expect(pixDepositOffered(route({ provider: null, state: 'refused' }))).toBe(false)
    })
})

describe('pixResidencePaused', () => {
    it('reads the Brazil pause by its reason, whatever provider the route names', () => {
        const reason = { code: 'residence_paused', userMessage: '' }
        expect(pixResidencePaused(route({ provider: null, state: 'paused', reason }))).toBe(true)
        expect(pixResidencePaused(route({ state: 'paused', reason }))).toBe(true)
    })

    it("is not a provider's outage, nor any route that is not paused", () => {
        const outage = { code: 'provider_paused', userMessage: '' }
        expect(pixResidencePaused(route({ state: 'paused', reason: outage }))).toBe(false)
        expect(pixResidencePaused(route())).toBe(false)
        expect(pixResidencePaused(undefined)).toBe(false)
    })
})

describe('pixDepositCodeUrl', () => {
    it("opens one deposit's code on the neutral page", () => {
        expect(pixDepositCodeUrl('d 1')).toBe('/add-money/pix?step=showQR&intentId=d+1')
    })
})

describe('pixRefusalCopy', () => {
    const reason = (code: string, userMessage = 'From the API.') => ({ code, userMessage })

    it("localizes the reasons this build knows, and shows the route's own text for the rest", () => {
        expect(pixRefusalCopy(reason('provider_rejected'))).toBe('rejected')
        expect(pixRefusalCopy(reason('provider_setup_failed'))).toBe('setup-failed')
        expect(pixRefusalCopy(reason('residence_not_served'))).toBe('residence')
        expect(pixRefusalCopy(reason('rollout_closed'))).toBe('not-yet')
        expect(pixRefusalCopy(reason('provider_unavailable'))).toBe('down')
        expect(pixRefusalCopy(reason('method_not_served'))).toBe('not-served')
        expect(pixRefusalCopy(reason('manteca_us_nationality'))).toBe('reason')
        expect(pixRefusalCopy(reason('manteca_us_nationality', ''))).toBe('not-served')
        expect(pixRefusalCopy(undefined)).toBe('not-served')
    })
})

describe('demo mode', () => {
    it('reaches the Avenia Pix screens for both operations', () => {
        for (const operation of ['deposit', 'withdraw'] as const) {
            expect(pixScreen(findPixRoute(DEMO_USER.capabilities?.routes, operation), false)).toBe('flow')
        }
    })
})

describe('pixPayBlock', () => {
    const pay = (overrides: Partial<CapabilityRoute>) => route({ operation: 'pay', provider: 'manteca', ...overrides })

    it('stops a Pix payment only for the pause or a residence the pay route does not serve', () => {
        expect(pixPayBlock(pay({ state: 'paused', reason: { code: 'residence_paused', userMessage: '' } }))).toBe(
            'paused'
        )
        expect(
            pixPayBlock(
                pay({ provider: null, state: 'refused', reason: { code: 'residence_not_served', userMessage: '' } })
            )
        ).toBe('residence')
        // other refusals are the payment's own gates (identity, rollout), not this block
        expect(
            pixPayBlock(pay({ provider: null, state: 'refused', reason: { code: 'rollout_closed', userMessage: '' } }))
        ).toBeNull()
        expect(pixPayBlock(pay({ state: 'ready' }))).toBeNull()
        // an API with no pay route lets the payment's own gates decide
        expect(pixPayBlock(undefined)).toBeNull()
    })

    // TASK-24947 M5: Manteca's BRL switched off pauses the route for everyone, residents of Brazil or not
    it('a provider paused for everyone is an outage, not the pause of Brazil’s residents', () => {
        expect(pixPayBlock(pay({ state: 'paused', reason: { code: 'provider_paused', userMessage: '' } }))).toBe(
            'outage'
        )
        expect(pixPayBlock(pay({ state: 'paused' }))).toBe('outage')
    })

    it('reads the pay route, not the deposit or withdraw route', () => {
        const routes = [route({ state: 'paused' }), pay({ state: 'ready' })]
        expect(pixPayBlock(findPixRoute(routes, 'pay'))).toBeNull()
    })
})

describe('the BRL account from the Pix route', () => {
    const report = {
        qr: { state: 'on' as const },
        card: { state: 'ready' as const },
        bank: { state: 'on' as const, accounts: { USD: { state: 'on' as const } } },
        local: {
            state: 'refused' as const,
            reason: 'local_residence_unsupported',
            accounts: { BRL: { state: 'refused' as const, reason: 'local_residence_unsupported' } },
        },
    }

    it('reads each route state as the account entry the account screens know', () => {
        expect(pixRouteReportEntry(route())).toEqual({ state: 'on' })
        expect(pixRouteReportEntry(route({ state: 'action_required', action: 'verify' }))).toMatchObject({
            state: 'action_required',
            action: 'verify',
        })
        expect(pixRouteReportEntry(route({ state: 'action_required', action: 'activate' }))).toMatchObject({
            state: 'ready',
            action: 'activate',
        })
        expect(pixRouteReportEntry(route({ state: 'paused' }))).toMatchObject({ state: 'pending' })
        expect(
            pixRouteReportEntry(route({ state: 'refused', reason: { code: 'provider_rejected', userMessage: '' } }))
        ).toEqual({ state: 'refused', reason: 'provider_rejected' })
    })

    // TASK-25440: only the residence refusal means "not offered"; every other one stays a refusal
    it.each([
        ['residence_not_served', 'not_available'],
        ['provider_rejected', 'not_approved'],
        ['provider_setup_failed', 'not_approved'],
        ['provider_unavailable', 'not_approved'],
        ['rollout_closed', 'not_approved'],
        ['method_not_served', 'not_approved'],
    ])('reads a route refused with %s as %s', (code, word) => {
        const entry = pixRouteReportEntry(route({ state: 'refused', reason: { code, userMessage: '' } }))
        expect(statusWord(entry)).toBe(word)
    })

    it('lays the deposit route over the BRL account only, and only when the API sends one', () => {
        const routed = withPixRoute(report, [route()])
        expect(routed.local.accounts.BRL).toEqual({ state: 'on' })
        expect(routed.local.state).toBe('refused')
        expect(routed.bank).toBe(report.bank)
        expect(withPixRoute(report, [route({ operation: 'pay' })])).toBe(report)
        expect(withPixRoute(report, undefined)).toBe(report)
    })

    // the API's answer for a resident of Brazil: the local feature refused because the Pix route serves them
    it('reads the BRL account from the route whichever residence answer refused the local feature', () => {
        const servedElsewhere = {
            ...report,
            local: {
                state: 'refused' as const,
                reason: LOCAL_SERVED_ELSEWHERE_REASON,
                accounts: { BRL: { state: 'refused' as const, reason: LOCAL_SERVED_ELSEWHERE_REASON } },
            },
        }
        expect(withPixRoute(servedElsewhere, [route()]).local.accounts.BRL).toEqual({ state: 'on' })
        expect(
            withPixRoute(servedElsewhere, [route({ state: 'action_required', action: 'activate' })]).local.accounts.BRL
        ).toMatchObject({ state: 'ready', action: 'activate' })
    })

    it('gates the Pix corridor by the route', () => {
        expect(pixRouteGate(route())).toEqual({ kind: 'ready' })
        expect(pixRouteGate(route({ state: 'action_required', action: 'verify' }))).toEqual({ kind: 'needs-identity' })
        expect(pixRouteGate(route({ state: 'action_required', action: 'activate' }))).toEqual({
            kind: 'needs-enrollment',
        })
        expect(pixRouteGate(route({ state: 'pending' })).kind).toBe('waiting-on-provider')
        expect(pixRouteGate(route({ state: 'refused' })).kind).toBe('blocked-rejection')
    })

    it('distinguishes Avenia provider refusals from residence or rollout refusals', () => {
        expect(
            pixDepositProviderRefused(
                route({ provider: null, state: 'refused', reason: { code: 'provider_setup_failed', userMessage: '' } })
            )
        ).toBe(true)
        expect(
            pixDepositProviderRefused(
                route({ provider: null, state: 'refused', reason: { code: 'provider_rejected', userMessage: '' } })
            )
        ).toBe(true)
        expect(
            pixDepositProviderRefused(
                route({
                    provider: null,
                    state: 'refused',
                    reason: { code: 'method_not_served', userMessage: '' },
                    candidates: [
                        {
                            provider: 'avenia',
                            state: 'refused',
                            reason: { code: 'provider_setup_failed', userMessage: '' },
                        },
                    ],
                })
            )
        ).toBe(true)
        expect(
            pixDepositProviderRefused(
                route({ provider: null, state: 'refused', reason: { code: 'residence_not_served', userMessage: '' } })
            )
        ).toBe(false)
        expect(pixDepositProviderRefused(route({ state: 'ready' }))).toBe(false)
        expect(pixDepositProviderRefused(undefined)).toBe(false)
    })
})

// Release 171: a Brazil user with an approved ID and no approved residence taps "Verify address" on BRL
describe('pixCorridorGate', () => {
    const addressAction = {
        key: RESIDENCE_ADDRESS_ACTION_KEY,
        kind: 'sumsub' as const,
        purpose: 'residence_address_required',
        levelKey: 'address_of_residence',
    }
    const addressEntry = {
        state: 'action_required' as const,
        reason: 'residence_unresolved',
        action: RESIDENCE_ADDRESS_ACTION_KEY,
    }
    const report = (BRL: FeatureReportEntry): FeatureReport => {
        const features = DEMO_USER.capabilities!.features!
        return { ...features, local: { ...features.local, accounts: { ...features.local.accounts, BRL } } }
    }
    // the corridor's own gate, as gateFor reads it from the BRL entry
    const addressGate = gateFromEntry(addressEntry, { rails: [], nextActions: [addressAction] })
    const enrol = route({ state: 'action_required', action: 'activate' })
    const refused = route({ state: 'refused', reason: { code: 'provider_rejected', userMessage: '' } })

    it.each([
        ['an enrolment', enrol],
        ['a refusal', refused],
        ['a ready route', route()],
    ])('keeps the address step over %s on the Pix route', (_, pixRoute) => {
        const gate = pixCorridorGate(addressGate, report(addressEntry), [pixRoute])
        expect(gate).toBe(addressGate)
        expect(isAddressStepGate(gate)).toBe(true)
    })

    it.each(['residence_unresolved', 'residence_address_in_review'])(
        'keeps the corridor gate while the address is %s',
        (reason) => {
            const waiting: GateState = { kind: 'pending' }
            expect(pixCorridorGate(waiting, report({ state: 'setting_up', reason }), [enrol])).toBe(waiting)
        }
    )

    it('gates every other Pix account by the route', () => {
        const local: GateState = { kind: 'needs-enrollment' }
        const other = report({ state: 'refused', reason: LOCAL_SERVED_ELSEWHERE_REASON })
        expect(pixCorridorGate(local, other, [enrol])).toEqual({ kind: 'needs-enrollment' })
        expect(pixCorridorGate(local, other, [refused]).kind).toBe('blocked-rejection')
        expect(pixCorridorGate(local, other, [route()])).toEqual({ kind: 'ready' })
        expect(pixCorridorGate(local, other, [route({ state: 'action_required', action: 'verify' })])).toEqual({
            kind: 'needs-identity',
        })
        expect(pixCorridorGate(local, undefined, [route()])).toEqual({ kind: 'ready' })
    })

    it('keeps the corridor gate when the API sends no Pix deposit route', () => {
        expect(pixCorridorGate(addressGate, report(addressEntry), undefined)).toBe(addressGate)
        expect(pixCorridorGate(addressGate, report(addressEntry), [route({ operation: 'withdraw' })])).toBe(addressGate)
    })
})

// TASK-24947: a withdraw route on Avenia pays any key, resident of Brazil or not
describe('pixKeySend', () => {
    const withdraw = (provider: CapabilityRoute['provider'], state: CapabilityRoute['state']) => ({ provider, state })

    it.each([
        ['a resident of Brazil, whose pay route refuses the residence', 'residence' as const],
        ['a non-resident, whose pay route is open', null],
        ['anyone under the Brazil pause', 'paused' as const],
    ])('sends through the withdraw route on Avenia for %s', (_who, payBlock) => {
        expect(pixKeySend(payBlock, withdraw('avenia', 'ready'))).toEqual({ via: 'withdraw', block: null })
        // still being set up: the Pix page takes the user through it
        expect(pixKeySend(payBlock, withdraw('avenia', 'action_required'))).toEqual({ via: 'withdraw', block: null })
    })

    it("keeps the pay route and its block for Manteca's withdraw route, a refused route, or none", () => {
        expect(pixKeySend(null, withdraw('manteca', 'ready'))).toEqual({ via: 'pay', block: null })
        expect(pixKeySend('residence', withdraw('avenia', 'refused'))).toEqual({ via: 'pay', block: 'residence' })
        expect(pixKeySend('paused', undefined)).toEqual({ via: 'pay', block: 'paused' })
    })
})

describe('pixSendOffered', () => {
    const residencePaused = { code: 'residence_paused', userMessage: '' }
    const outage = { code: 'provider_paused', userMessage: '' }
    const deposit = (overrides: Partial<CapabilityRoute> = {}) => route({ operation: 'deposit', ...overrides })
    const withdraw = (overrides: Partial<CapabilityRoute> = {}) => route({ operation: 'withdraw', ...overrides })

    it('offers Pix for declared or verified BR residents on Avenia across setup, active, review, and outage states', () => {
        expect(
            pixSendOffered({
                depositRoute: deposit({ state: 'action_required', action: 'verify' }),
                withdrawRoute: withdraw({ state: 'action_required', action: 'verify' }),
                mantecaFullPixEnabled: false,
            })
        ).toBe(true)
        expect(
            pixSendOffered({
                depositRoute: deposit({ state: 'action_required', action: 'activate' }),
                withdrawRoute: withdraw({ state: 'action_required', action: 'activate' }),
                mantecaFullPixEnabled: false,
            })
        ).toBe(true)
        expect(
            pixSendOffered({
                depositRoute: deposit({ state: 'pending' }),
                withdrawRoute: withdraw({ state: 'pending' }),
                mantecaFullPixEnabled: false,
            })
        ).toBe(true)
        expect(
            pixSendOffered({
                depositRoute: deposit({ state: 'paused', reason: outage }),
                withdrawRoute: withdraw({ state: 'paused', reason: outage }),
                mantecaFullPixEnabled: false,
            })
        ).toBe(true)
    })

    it('offers Pix for active full Avenia accounts', () => {
        expect(
            pixSendOffered({
                depositRoute: deposit({ provider: 'avenia', state: 'ready' }),
                withdrawRoute: withdraw({ provider: 'avenia', state: 'ready' }),
                mantecaFullPixEnabled: false,
            })
        ).toBe(true)
    })

    it('offers Pix for active full personal Manteca BR accounts when not under Brazil pause', () => {
        expect(
            pixSendOffered({
                depositRoute: deposit({ provider: 'manteca', state: 'ready' }),
                withdrawRoute: withdraw({ provider: 'manteca', state: 'ready' }),
                mantecaFullPixEnabled: true,
            })
        ).toBe(true)
        expect(
            pixSendOffered({
                depositRoute: deposit({ provider: 'manteca', state: 'paused', reason: residencePaused }),
                withdrawRoute: withdraw({ provider: 'manteca', state: 'paused', reason: residencePaused }),
                mantecaFullPixEnabled: true,
            })
        ).toBe(false)
    })

    it('excludes pay-only non-residents on Avenia (payout without deposit)', () => {
        expect(
            pixSendOffered({
                depositRoute: deposit({
                    provider: null,
                    state: 'refused',
                    reason: { code: 'residence_not_served', userMessage: '' },
                }),
                withdrawRoute: withdraw({ provider: 'avenia', state: 'ready' }),
                mantecaFullPixEnabled: false,
            })
        ).toBe(false)
    })

    it('excludes Manteca QR pool-only non-residents without full deposit+withdraw', () => {
        expect(
            pixSendOffered({
                depositRoute: deposit({ provider: 'manteca', state: 'ready' }),
                withdrawRoute: withdraw({ provider: 'manteca', state: 'ready' }),
                mantecaFullPixEnabled: false,
            })
        ).toBe(false)
    })

    it('excludes guests and users with no Pix routes or under Brazil residence pause', () => {
        expect(
            pixSendOffered({
                depositRoute: undefined,
                withdrawRoute: undefined,
                mantecaFullPixEnabled: false,
            })
        ).toBe(false)
        expect(
            pixSendOffered({
                depositRoute: deposit({ state: 'paused', reason: residencePaused }),
                withdrawRoute: withdraw({ state: 'paused', reason: residencePaused }),
                mantecaFullPixEnabled: false,
            })
        ).toBe(false)
    })
})

describe('pixSendTarget', () => {
    it('routes Avenia withdraw sends to the Pix send form', () => {
        expect(pixSendTarget({ via: 'withdraw', block: null })).toEqual({
            kind: 'push',
            href: '/withdraw/pix?sendMethod=bank',
        })
    })

    it('opens the paused drawer when pay route is blocked', () => {
        expect(pixSendTarget({ via: 'pay', block: 'paused' })).toEqual({ kind: 'paused-drawer', block: 'paused' })
        expect(pixSendTarget({ via: 'pay', block: 'outage' })).toEqual({ kind: 'paused-drawer', block: 'outage' })
        expect(pixSendTarget({ via: 'pay', block: 'residence' })).toEqual({
            kind: 'paused-drawer',
            block: 'residence',
        })
    })

    it('routes unblocked Manteca sends to the Manteca Pix-key form', () => {
        expect(pixSendTarget({ via: 'pay', block: null })).toEqual({
            kind: 'push',
            href: '/withdraw/manteca?method=pix&country=brazil',
        })
    })
})
