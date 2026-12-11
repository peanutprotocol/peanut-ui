import { withFeatureReport, type FeatureReportInput } from '@/test-utils/featureReport.fixture'
import {
    capabilityStateForProfile,
    deriveGate,
    railVerdict,
    gateRemedy,
    gateSupportCase,
    getGateAdvisory,
    selectMantecaCapNudge,
    getGateUserMessage,
    getKycModalVariant,
    resolveKycModalVariant,
    isTerminalRailRejection,
    isVerifiableGate,
    type CapabilityState,
    type GateState,
} from './capability-gate'
import type { FeatureReportEntry, NextAction, RailCapability } from '@/types/capabilities'

/** Rail scenarios carry the API report through the fixture. The gate maps
 * the supplied report; it never reconstructs the rail ranking. */

function bankRail(overrides: Partial<RailCapability> = {}): RailCapability {
    return {
        id: 'bridge.ach_us',
        provider: 'bridge',
        method: 'ACH_US',
        channel: 'bank',
        country: 'US',
        currency: 'USD',
        status: 'enabled',
        ...overrides,
    }
}

function state(
    rails: RailCapability[],
    nextActions: NextAction[] = [],
    identity: FeatureReportInput['identity'] = { status: 'verified' }
): CapabilityState {
    const byKey = new Map(nextActions.map((action) => [action.key, action]))
    const resolvedRails = rails.map((rail) => ({ ...rail, resolved: railVerdict(rail, byKey) }))
    const actions = [
        ...new Map(
            [
                ...nextActions,
                ...resolvedRails.flatMap((rail) => (rail.resolved.nextAction ? [rail.resolved.nextAction] : [])),
            ].map((action) => [action.key, action])
        ).values(),
    ]
    return {
        ...withFeatureReport({ rails: resolvedRails, nextActions: actions, restrictions: [] }, { identity }),
        isLoading: false,
    }
}

function withBankEntry(input: CapabilityState, entry: FeatureReportEntry): CapabilityState {
    return {
        ...input,
        features: {
            ...input.features!,
            bank: {
                ...entry,
                accounts: Object.fromEntries(
                    Object.keys(input.features!.bank.accounts).map((currency) => [currency, entry])
                ),
            },
        },
    }
}

describe('deriveGate — waiting-on-provider (kind: wait)', () => {
    const waitAction: NextAction = { key: 'wait:bridge', kind: 'wait', purpose: 'bridge-review' }

    test('a parked supplement in review is pending without an upload or support action', () => {
        const message = "We're checking your proof of address. Bank accounts open once it's approved."
        const rail = bankRail({
            id: 'bridge.sepa_eu',
            method: 'SEPA_EU',
            country: 'EU',
            currency: 'EUR',
            status: 'pending',
            blockingActions: [],
            reason: { code: 'requirements_in_review', userMessage: message },
        })

        const gate = deriveGate(state([rail]), 'deposit', { method: 'SEPA_EU' })
        expect(gate).toMatchObject({
            kind: 'pending',
            userMessage: message,
            reason: { code: 'requirements_in_review' },
        })
    })

    test('requires-info rail with only a `wait` action → waiting-on-provider', () => {
        const rail = bankRail({
            id: 'bridge.sepa_eu',
            method: 'SEPA_EU',
            country: 'EU',
            currency: 'EUR',
            status: 'requires-info',
            blockingActions: ['wait:bridge'],
            reason: {
                code: 'bridge_processing',
                userMessage: 'We’re finalizing your verification with Bridge — this usually takes a few minutes.',
            },
        })

        const gate = deriveGate(state([rail], [waitAction]), 'deposit', { channel: 'bank' })

        expect(gate.kind).toBe('waiting-on-provider')
        if (gate.kind === 'waiting-on-provider') {
            expect(gate.userMessage).toMatch(/finalizing your verification/)
            expect(gate.reason?.code).toBe('bridge_processing')
        }
    })

    test('API report renders: accept-tos beats waiting-on-provider (ToS is user-actionable)', () => {
        const tosAction: NextAction = { key: 'accept-tos', kind: 'accept-tos', purpose: 'accept-bridge-tos' }
        // Two rails in scope: one needs ToS, one is mid-review. Bank scope.
        const rails = [
            bankRail({
                id: 'bridge.sepa_eu',
                method: 'SEPA_EU',
                country: 'EU',
                currency: 'EUR',
                status: 'requires-info',
                blockingActions: ['wait:bridge'],
            }),
            bankRail({
                id: 'bridge.ach_us',
                status: 'requires-info',
                blockingActions: ['accept-tos'],
                reason: { code: 'bridge_tos_required', userMessage: 'Accept the Bridge terms to continue.' },
            }),
        ]
        const gate = deriveGate(state(rails, [tosAction, waitAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('accept-tos')
    })

    test('API report renders: fixable-rejection beats waiting-on-provider (actionable wins)', () => {
        // If ANY in-scope rail has a sumsub action, surface that — the user
        // can act on it and unblock part of the scope. Don't gate them on
        // wait copy when they have something they can do.
        const sumsubAction: NextAction = {
            key: 'sumsub:tax_identification_number',
            kind: 'sumsub',
            purpose: 'unlock-bridge',
            levelKey: 'tax_identification_number',
        }
        const rails = [
            bankRail({
                id: 'bridge.ach_us',
                status: 'requires-info',
                blockingActions: ['wait:bridge'],
            }),
            bankRail({
                id: 'bridge.sepa_eu',
                method: 'SEPA_EU',
                country: 'EU',
                currency: 'EUR',
                status: 'requires-info',
                blockingActions: ['sumsub:tax_identification_number'],
            }),
        ]
        const gate = deriveGate(state(rails, [waitAction, sumsubAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('fixable-rejection')
        // The bank CTAs hand this key and the reason code to the shared router,
        // which is what lets a residence park open the address step instead of the
        // resubmit route that 404s for it. Dropping it here silently sends every
        // one of those screens back to the generic path (TASK-22286).
        expect(gate.kind === 'fixable-rejection' && gate.actionKey).toBe('sumsub:tax_identification_number')
    })

    test("API report renders: ready beside a waiting rail (don't block the user from a usable rail)", () => {
        // User has SEPA waiting AND ACH ready — let them use ACH instead of
        // showing wait copy that prevents the whole scope.
        const rails = [
            bankRail({
                id: 'bridge.sepa_eu',
                method: 'SEPA_EU',
                country: 'EU',
                currency: 'EUR',
                status: 'requires-info',
                blockingActions: ['wait:bridge'],
            }),
            bankRail({
                id: 'bridge.ach_us',
                status: 'enabled',
            }),
        ]
        const gate = deriveGate(state(rails, [waitAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
    })

    test('API report renders: pending beats waiting-on-provider (provisioning is also a wait, but more concrete)', () => {
        const rails = [
            bankRail({
                id: 'bridge.sepa_eu',
                method: 'SEPA_EU',
                country: 'EU',
                currency: 'EUR',
                status: 'requires-info',
                blockingActions: ['wait:bridge'],
            }),
            bankRail({
                id: 'bridge.ach_us',
                status: 'pending',
            }),
        ]
        const gate = deriveGate(state(rails, [waitAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('pending')
    })

    test('API report renders: waiting-on-provider beats needs-identity / needs-enrollment', () => {
        // ONLY a wait-only rail in scope, identity not verified → without this
        // priority the gate would land on `needs-identity` and show "verify
        // your identity" — which is wrong when a Bridge customer EXISTS and
        // is being reviewed. Surface the wait copy instead.
        const rail = bankRail({
            id: 'bridge.sepa_eu',
            method: 'SEPA_EU',
            country: 'EU',
            currency: 'EUR',
            status: 'requires-info',
            blockingActions: ['wait:bridge'],
        })
        const gate = deriveGate(state([rail], [waitAction], { status: 'not_started' }), 'deposit', {
            channel: 'bank',
        })
        expect(gate.kind).toBe('waiting-on-provider')
    })

    test('rail with BOTH wait AND sumsub actions → fixable-rejection (user has something to do)', () => {
        // Defensive: the BE shouldn't emit this combo today (waits suppress
        // sumsub actions in the resolver), but if it ever does we surface the
        // actionable branch rather than asking the user to wait.
        const sumsubAction: NextAction = {
            key: 'sumsub:tax_identification_number',
            kind: 'sumsub',
            purpose: 'unlock-bridge',
            levelKey: 'tax_identification_number',
        }
        const rail = bankRail({
            id: 'bridge.ach_us',
            status: 'requires-info',
            blockingActions: ['wait:bridge', 'sumsub:tax_identification_number'],
        })
        const gate = deriveGate(state([rail], [waitAction, sumsubAction]), 'deposit', { channel: 'bank' })
        // wait-only branch requires `every action is wait` — mixed-action rail
        // falls through and the fixable-rejection branch catches it.
        expect(gate.kind).toBe('fixable-rejection')
    })

    test('requires-info rail with no surfaced action -> fixable-rejection, NOT cross-region needs-enrollment (government-id self-heal loop)', () => {
        // Reported loop: a Bridge rail that needs a government-id re-upload
        // (DOCUMENT_SELF_HEAL) carries no blockingAction because the backend resolver
        // punts it to the FE resubmit endpoint. It must route to the self-heal /
        // document flow, NOT the misleading "Unlock {region}" cross-region modal
        // (needs-enrollment) that looped users on a fake "You're unlocked".
        const rail = bankRail({
            id: 'bridge.ach_us',
            status: 'requires-info',
            blockingActions: [],
        })
        const gate = deriveGate(state([rail], []), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('fixable-rejection')
    })

    test('mixed scope: 7b surfaces the self-heal rail reason, not a wait-only rail message', () => {
        // A wait-only rail ("finalizing with Bridge") + an action-less self-heal rail
        // in the same scope. allWaiting is false, so 7b fires — it must pick the
        // self-heal rail's reason for the Upload-document modal, not the wait message.
        const waitAction: NextAction = { key: 'wait:bridge', kind: 'wait', purpose: 'bridge-review' }
        const rails = [
            bankRail({
                id: 'bridge.sepa_eu',
                status: 'requires-info',
                blockingActions: ['wait:bridge'],
                reason: { code: 'bridge_processing', userMessage: "We're finalizing your verification with Bridge." },
            }),
            bankRail({
                id: 'bridge.ach_us',
                status: 'requires-info',
                blockingActions: [],
                reason: { code: 'document_rejected', userMessage: 'Please re-upload your ID document.' },
            }),
        ]
        const gate = deriveGate(state(rails, [waitAction]), 'deposit', { channel: 'bank' })
        expect(gate).toMatchObject({ kind: 'fixable-rejection', userMessage: 'Please re-upload your ID document.' })
    })

    test('rail with NO actions stays out of waiting-on-provider (would falsely match `every of empty = true`)', () => {
        // Edge case: a requires-info rail with no blockingActions should NOT be
        // misclassified as waiting-on-provider (Array.every returns true on []).
        // Our predicate guards with actions.length > 0.
        const rail = bankRail({
            id: 'bridge.ach_us',
            status: 'requires-info',
            blockingActions: [],
        })
        const gate = deriveGate(state([rail], []), 'deposit', { channel: 'bank' })
        expect(gate.kind).not.toBe('waiting-on-provider')
    })

    test('a wait action with no in-scope rail returns whatever the scope deserves', () => {
        // Manteca BR rail in scope (channel filtered out — only bank); Bridge SEPA
        // out of scope (country=EU not selected). Wait action exists but doesn't
        // match any in-scope rail, so we fall through.
        const rail = bankRail({
            id: 'manteca.pix_br',
            provider: 'manteca',
            method: 'PIX_BR',
            country: 'BR',
            currency: 'BRL',
            status: 'enabled',
        })
        const gate = deriveGate(state([rail], [waitAction]), 'deposit', { channel: 'bank', country: 'BR' })
        expect(gate.kind).toBe('ready')
    })
})

describe('deriveGate — accept-tos carries reason for downstream copy variation', () => {
    test('accept-tos GateState propagates rail reason (SEPA v2 vs base)', () => {
        const tosAction: NextAction = { key: 'accept-tos:sepa', kind: 'accept-tos', purpose: 'accept-bridge-tos-sepa' }
        const rail = bankRail({
            id: 'bridge.sepa_eu',
            method: 'SEPA_EU',
            country: 'EU',
            currency: 'EUR',
            status: 'requires-info',
            blockingActions: ['accept-tos:sepa'],
            reason: {
                code: 'bridge_tos_v2_required',
                userMessage: 'Accept the SEPA terms of service to enable EUR / GBP rails.',
            },
        })
        const gate = deriveGate(state([rail], [tosAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('accept-tos')
        if (gate.kind === 'accept-tos') {
            expect(gate.reason?.code).toBe('bridge_tos_v2_required')
            expect(gate.userMessage).toMatch(/SEPA terms/)
        }
    })
})

describe('getGateUserMessage', () => {
    test('returns userMessage for waiting-on-provider', () => {
        const gate: GateState = {
            kind: 'waiting-on-provider',
            userMessage: 'We’re finalizing with Bridge.',
        }
        expect(getGateUserMessage(gate)).toBe('We’re finalizing with Bridge.')
    })
})

describe('getKycModalVariant — waiting-on-provider', () => {
    test('maps to default (no specialized modal copy yet — consumers suppress modal entirely)', () => {
        // The dispatch sites prevent the modal from opening when gate.kind is
        // 'waiting-on-provider' (treated like 'loading'). This mapping is a
        // belt-and-braces fallback if the modal does open: generic copy beats
        // a misleading "needs-enrollment" / "cross-region" variant.
        expect(getKycModalVariant('waiting-on-provider')).toBe('default')
    })
})

describe('deriveGate — restart-identity vs contact-support split for blocked rails', () => {
    const restartAction: NextAction = {
        key: 'restart-identity',
        kind: 'restart-identity',
        purpose: 'verify-with-different-document',
    }
    const supportAction: NextAction = { key: 'contact-support', kind: 'contact-support', purpose: 'kyc-support' }

    test('blocked rail carrying restart-identity action → restart-identity gate (self-fix path)', () => {
        const rail = bankRail({
            id: 'manteca.bank_transfer_ar',
            provider: 'manteca',
            method: 'BANK_TRANSFER_AR',
            country: 'AR',
            currency: 'ARS',
            status: 'blocked',
            blockingActions: ['restart-identity'],
            reason: {
                code: 'country_not_supported',
                userMessage: 'This rail only supports documents issued in Argentina or Brazil.',
            },
        })

        const gate = deriveGate(state([rail], [restartAction]), 'deposit', { method: 'BANK_TRANSFER_AR' })

        expect(gate.kind).toBe('restart-identity')
        if (gate.kind === 'restart-identity') {
            expect(gate.userMessage).toMatch(/Argentina or Brazil/)
            expect(gate.reason?.code).toBe('country_not_supported')
        }
        expect(getKycModalVariant(gate.kind)).toBe('restart_identity')
        expect(getGateUserMessage(gate)).toMatch(/Argentina or Brazil/)
    })

    test('blocked rail with only contact-support → blocked-rejection (terminal)', () => {
        const rail = bankRail({
            status: 'blocked',
            blockingActions: ['contact-support'],
            reason: {
                code: 'country_not_supported',
                userMessage: 'This rail is not available in Cuba yet.',
            },
        })

        const gate = deriveGate(state([rail], [supportAction]), 'deposit', { channel: 'bank' })

        expect(gate.kind).toBe('blocked-rejection')
        expect(getKycModalVariant(gate.kind)).toBe('blocked')
    })
})

describe('deriveGate — ready report presentation (Alexandre fixture)', () => {
    const tosAction: NextAction = { key: 'bridge.tos', kind: 'accept-tos', purpose: 'bridge-tos' }
    const sumsubAction: NextAction = { key: 'bridge.rfi', kind: 'sumsub', purpose: 'bridge-rfi' }

    test('Alexandre case: PIX_BR ENABLED + Bridge × US/GB/EU/MX stuck on ToS → ready (no modal)', () => {
        const pixBr = bankRail({
            id: 'manteca.pix_br',
            provider: 'manteca',
            method: 'PIX_BR',
            country: 'BR',
            currency: 'BRL',
            status: 'enabled',
        })
        const stuck = (id: `bridge.${string}`, country: string, currency: string, method: string): RailCapability =>
            bankRail({
                id,
                provider: 'bridge',
                method,
                country,
                currency,
                status: 'requires-info',
                blockingActions: ['bridge.tos'],
                reason: { code: 'bridge_tos_v2_required', userMessage: 'Accept terms' },
            })
        const rails = [
            pixBr,
            stuck('bridge.ach_us', 'US', 'USD', 'ACH_US'),
            stuck('bridge.faster_payments_gb', 'GB', 'GBP', 'FASTER_PAYMENTS_GB'),
            stuck('bridge.sepa_eu', 'EU', 'EUR', 'SEPA_EU'),
            stuck('bridge.spei_mx', 'MX', 'MXN', 'SPEI_MX'),
        ]

        const gate = deriveGate(state(rails, [tosAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
    })

    test('ready beats blocked-rejection — working rail trumps unrelated blocked one', () => {
        const ready = bankRail({ id: 'manteca.pix_br', provider: 'manteca', country: 'BR', status: 'enabled' })
        const blockedTerminal = bankRail({
            id: 'bridge.ach_us',
            status: 'blocked',
            reason: { code: 'kyc_rejected_terminal', userMessage: 'Verification failed' },
        })

        const gate = deriveGate(state([ready, blockedTerminal]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
    })

    test('ready beats fixable-rejection — RFI on another rail does not gate', () => {
        const ready = bankRail({ id: 'manteca.pix_br', provider: 'manteca', country: 'BR', status: 'enabled' })
        const rfi = bankRail({ id: 'bridge.ach_us', status: 'requires-info', blockingActions: ['bridge.rfi'] })

        const gate = deriveGate(state([ready, rfi], [sumsubAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
    })

    test('ready beats restart-identity — self-fixable blocked rail does not gate', () => {
        const ready = bankRail({ id: 'manteca.pix_br', provider: 'manteca', country: 'BR', status: 'enabled' })
        const restartable = bankRail({
            id: 'bridge.ach_us',
            status: 'blocked',
            blockingActions: ['bridge.restart'],
        })
        const restartAction: NextAction = { key: 'bridge.restart', kind: 'restart-identity', purpose: 'restart' }

        const gate = deriveGate(state([ready, restartable], [restartAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
    })

    test('no ready rail → falls through to existing blocked / accept-tos / fixable order', () => {
        const tosRail = bankRail({
            id: 'bridge.ach_us',
            status: 'requires-info',
            blockingActions: ['bridge.tos'],
            reason: { code: 'bridge_tos_required', userMessage: 'Accept terms' },
        })

        const gate = deriveGate(state([tosRail], [tosAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('accept-tos')
    })

    test('per-op enabled status (not rail-level) is what matters', () => {
        const railWithEnabledOp = bankRail({
            id: 'bridge.ach_us',
            status: 'requires-info',
            operations: { deposit: 'enabled', withdraw: 'requires-info' },
            blockingActions: ['bridge.rfi'],
        })

        const gate = deriveGate(state([railWithEnabledOp], [sumsubAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
    })
})

describe('deriveGate — country scoping (the Add Money dead-end class)', () => {
    // AddWithdrawCountriesList (Add Money → Bank list) regressed by reading raw
    // `bankRails()` UNSCOPED to decide whether to open an "under review" modal,
    // AFTER this gate had already returned `ready`. These tests pin the
    // gate-level invariant the component must rely on instead: a pending
    // sibling rail — in ANY country, including the user's own — never downgrades
    // a scoped `ready`. The gate is the single source of truth; there is
    // nothing left for a consumer to re-check.

    test('cross-jurisdiction: enabled US rail + pending EU rail, scoped to US → ready', () => {
        const rails = [
            bankRail({ id: 'bridge.ach_us', country: 'US', status: 'enabled' }),
            bankRail({ id: 'bridge.sepa_eu', method: 'SEPA_EU', country: 'EU', currency: 'EUR', status: 'pending' }),
        ]
        expect(deriveGate(state(rails), 'deposit', { channel: 'bank', country: 'US' }).kind).toBe('ready')
    })

    test('same-country: enabled + pending in the SAME country → ready (the case country-scoping alone could not fix)', () => {
        // Both rails share the country, so narrowing `bankRails({country})` would
        // STILL see the pending one. The gate is correct anyway: `ready` outranks
        // `pending`. This is why the fix removed the extra check entirely.
        const rails = [
            bankRail({
                id: 'manteca.bank_transfer_ar',
                provider: 'manteca',
                method: 'BANK_TRANSFER_AR',
                country: 'AR',
                currency: 'ARS',
                status: 'enabled',
            }),
            bankRail({
                id: 'bridge.bank_transfer_ar',
                provider: 'bridge',
                method: 'BANK_TRANSFER_AR',
                country: 'AR',
                currency: 'ARS',
                status: 'pending',
            }),
        ]
        expect(deriveGate(state(rails), 'deposit', { channel: 'bank', country: 'AR' }).kind).toBe('ready')
    })

    test('verified user, no rail in the requested jurisdiction → needs-enrollment (the "Unlock Bulgaria" class)', () => {
        // The cross_region "Unlock <region>" modal is the CORRECT gate output:
        // identity verified, but no bank rail in the scoped country yet. (The
        // prod Bulgaria bug was downstream — the BE cross-region enroll ignored
        // the FE's 4-bucket regionIntent='EU'. The gate classification is right;
        // a fix belongs in the enrollment path, not here.)
        const rails = [
            bankRail({
                id: 'manteca.pix_br',
                provider: 'manteca',
                method: 'PIX_BR',
                country: 'BR',
                currency: 'BRL',
                status: 'enabled',
            }),
        ]
        const gate = deriveGate(state(rails, [], { status: 'verified' }), 'deposit', {
            channel: 'bank',
            country: 'EU',
        })
        expect(gate.kind).toBe('needs-enrollment')
    })
})

describe('deriveGate — advisory pre-empt (future-dated requirement on a ready rail)', () => {
    // A Bridge rail that's ENABLED now but carries a future-dated requirement,
    // surfaced by the BE as a non-blocking hintAction whose NextAction has an
    // `effectiveDate` (the 2026-06-29 sof_individual_primary_purpose cohort).
    const advisoryAction: NextAction = {
        key: 'sumsub:eea_uplift',
        kind: 'sumsub',
        purpose: 'unlock-bridge',
        levelKey: 'eea_uplift',
        effectiveDate: '2099-06-29',
        requirementKey: 'sof_individual_primary_purpose',
    }

    test('enabled rail with a future-dated hint → ready + advisory (rail stays usable)', () => {
        const rail = bankRail({
            id: 'bridge.sepa_eu',
            method: 'SEPA_EU',
            country: 'EU',
            currency: 'EUR',
            status: 'enabled',
            hintActions: ['sumsub:eea_uplift'],
        })
        const gate = deriveGate(state([rail], [advisoryAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
        if (gate.kind === 'ready') {
            expect(gate.advisory).toEqual({
                effectiveDate: '2099-06-29',
                actionKey: 'sumsub:eea_uplift',
                requirementKey: 'sof_individual_primary_purpose',
            })
        }
        expect(getGateAdvisory(gate)).toMatchObject({ effectiveDate: '2099-06-29', actionKey: 'sumsub:eea_uplift' })
    })

    test('enabled rail with no hint → ready, no advisory (back-compat)', () => {
        const gate = deriveGate(state([bankRail({ status: 'enabled' })]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
        if (gate.kind === 'ready') expect(gate.advisory).toBeUndefined()
        expect(getGateAdvisory(gate)).toBeUndefined()
    })

    test('a hint WITHOUT effectiveDate (Manteca cap-nudge) is not an advisory pre-empt', () => {
        const capNudge: NextAction = {
            key: 'sumsub:source_of_funds',
            kind: 'sumsub',
            purpose: 'raise-manteca-limit',
            levelKey: 'source_of_funds',
        }
        const rail = bankRail({
            id: 'manteca.pix_br',
            provider: 'manteca',
            method: 'PIX_BR',
            country: 'BR',
            currency: 'BRL',
            status: 'enabled',
            hintActions: ['sumsub:source_of_funds'],
        })
        const gate = deriveGate(state([rail], [capNudge]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
        if (gate.kind === 'ready') expect(gate.advisory).toBeUndefined()
    })

    test('earliest effectiveDate wins across multiple ready rails', () => {
        const later: NextAction = {
            key: 'sumsub:tax_identification_number',
            kind: 'sumsub',
            purpose: 'unlock-bridge',
            levelKey: 'tax_identification_number',
            effectiveDate: '2099-12-31',
        }
        const rails = [
            bankRail({
                id: 'bridge.sepa_eu',
                method: 'SEPA_EU',
                country: 'EU',
                currency: 'EUR',
                status: 'enabled',
                hintActions: ['sumsub:tax_identification_number'],
            }),
            bankRail({ id: 'bridge.ach_us', status: 'enabled', hintActions: ['sumsub:eea_uplift'] }),
        ]
        const gate = deriveGate(state(rails, [advisoryAction, later]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('ready')
        if (gate.kind === 'ready') expect(gate.advisory?.effectiveDate).toBe('2099-06-29')
    })

    test('a blocking sibling still wins — advisory only rides on an otherwise-ready scope', () => {
        // If the same scope has a CURRENT blocker, that takes priority (ready
        // requires an enabled rail); advisory is strictly a ready-state rider.
        const blockedRail = bankRail({
            id: 'bridge.sepa_eu',
            method: 'SEPA_EU',
            country: 'EU',
            currency: 'EUR',
            status: 'requires-info',
            blockingActions: ['sumsub:eea_uplift'],
        })
        const gate = deriveGate(state([blockedRail], [advisoryAction]), 'deposit', { channel: 'bank' })
        expect(gate.kind).toBe('fixable-rejection')
    })
})

describe('deriveGate — provide-email self-serve for email-blocked rails', () => {
    const provideEmailAction: NextAction = {
        key: 'provide-email',
        kind: 'provide-email',
        purpose: 'submission-failed-no-email',
    }

    test('blocked rail carrying provide-email action → provide-email gate (self-fix path)', () => {
        const rail = bankRail({
            status: 'blocked',
            blockingActions: ['provide-email'],
            reason: {
                code: 'email_required',
                userMessage: 'We need an email address to finish setting up this account.',
            },
        })

        const gate = deriveGate(state([rail], [provideEmailAction]), 'deposit', { channel: 'bank' })

        expect(gate.kind).toBe('provide-email')
        if (gate.kind === 'provide-email') {
            expect(gate.userMessage).toMatch(/email address/)
            expect(gate.reason?.code).toBe('email_required')
        }
        expect(getGateUserMessage(gate)).toMatch(/email address/)
    })

    test('blocked rail without provide-email action still dead-ends on blocked-rejection', () => {
        const rail = bankRail({
            status: 'blocked',
            blockingActions: ['contact-support'],
            reason: { code: 'submission_failed', userMessage: 'We hit a snag.' },
        })
        const supportAction: NextAction = { key: 'contact-support', kind: 'contact-support', purpose: 'kyc-support' }

        const gate = deriveGate(state([rail], [supportAction]), 'deposit', { channel: 'bank' })

        expect(gate.kind).toBe('blocked-rejection')
    })
})

describe('deriveGate — report from resolved API fixtures', () => {
    // The API fixture computes the report from resolved rails. Action details
    // are supplied in nextActions, and the gate renders the named report entry.

    test('resolved fixable wins over a legacy blocked status', () => {
        const gate = deriveGate(
            state([
                bankRail({
                    status: 'blocked',
                    reason: { code: 'document_rejected', userMessage: 'legacy message' },
                    resolved: {
                        status: 'fixable',
                        blocking: {
                            code: 'document_rejected',
                            userMessage: 'verdict message',
                            selfHealable: true,
                            selfHealKind: 'document-resubmit',
                        },
                    },
                }),
            ]),
            'deposit'
        )
        expect(gate.kind).toBe('fixable-rejection')
        expect(getGateUserMessage(gate)).toBe('verdict message')
    })

    test('resolved blocked wins over a legacy requires-info status', () => {
        const gate = deriveGate(
            state([
                bankRail({
                    status: 'requires-info',
                    resolved: {
                        status: 'blocked',
                        blocking: { code: 'verification_blocked', userMessage: 'terminal', selfHealable: false },
                    },
                }),
            ]),
            'deposit'
        )
        expect(gate.kind).toBe('blocked-rejection')
    })

    test('report names the provide-email action and the gate resolves its descriptor', () => {
        const gate = deriveGate(
            state([
                bankRail({
                    status: 'blocked',
                    resolved: {
                        status: 'fixable',
                        blocking: {
                            code: 'email_required',
                            userMessage: 'add an email',
                            selfHealable: true,
                            selfHealKind: 'provide-email',
                        },
                        nextAction: { key: 'provide-email', kind: 'provide-email', purpose: 'email_required' },
                    },
                }),
            ]),
            'deposit'
        )
        expect(gate.kind).toBe('provide-email')
    })

    test('resolved accept-tos rides the verdict nextAction (tosUrl included)', () => {
        const gate = deriveGate(
            state([
                bankRail({
                    status: 'requires-info',
                    resolved: {
                        status: 'fixable',
                        blocking: { code: 'bridge_tos_required', userMessage: 'accept ToS', selfHealable: true },
                        nextAction: {
                            key: 'accept-tos:bridge',
                            kind: 'accept-tos',
                            purpose: 'bridge-tos',
                            tosUrl: 'https://tos.example',
                        },
                    },
                }),
            ]),
            'deposit'
        )
        expect(gate.kind).toBe('accept-tos')
        expect(gate.kind === 'accept-tos' && gate.tosUrl).toBe('https://tos.example')
    })

    test('resolved pending with a wait nextAction → waiting-on-provider', () => {
        const gate = deriveGate(
            state([
                bankRail({
                    status: 'requires-info',
                    reason: { code: 'bridge_processing', userMessage: 'we are checking' },
                    resolved: {
                        status: 'pending',
                        nextAction: { key: 'wait:bridge', kind: 'wait', purpose: 'bridge-review' },
                    },
                }),
            ]),
            'deposit'
        )
        expect(gate.kind).toBe('waiting-on-provider')
        expect(getGateUserMessage(gate)).toBe('we are checking')
    })

    test('resolved advisory nextAction on an enabled rail surfaces the ready advisory', () => {
        const gate = deriveGate(
            state([
                bankRail({
                    status: 'enabled',
                    resolved: {
                        status: 'enabled',
                        nextAction: {
                            key: 'sumsub:sof',
                            kind: 'sumsub',
                            purpose: 'pre-empt',
                            effectiveDate: '2026-08-01',
                            requirementKey: 'sof_individual_primary_purpose',
                        },
                    },
                }),
            ]),
            'deposit'
        )
        expect(gate.kind).toBe('ready')
        expect(getGateAdvisory(gate)).toEqual({
            effectiveDate: '2026-08-01',
            actionKey: 'sumsub:sof',
            requirementKey: 'sof_individual_primary_purpose',
        })
    })

    test('report names the restart-identity descriptor → restart-identity gate', () => {
        const gate = deriveGate(
            state([
                bankRail({
                    status: 'blocked',
                    resolved: {
                        status: 'blocked',
                        blocking: {
                            code: 'country_not_supported',
                            userMessage: 'try another document',
                            selfHealable: true,
                            selfHealKind: 'restart-identity',
                        },
                        nextAction: {
                            key: 'restart-identity',
                            kind: 'restart-identity',
                            purpose: 'country_not_supported',
                        },
                    },
                }),
            ]),
            'deposit'
        )
        expect(gate.kind).toBe('restart-identity')
    })
})

describe('deriveGate — reports for legacy fixture scenarios (code-review regression pins)', () => {
    // API reports for mixed legacy-fixture scenarios. Each of these was a CONFIRMED review finding: the fallback
    // must key on STATUS first — action kinds only refine within a status.

    const sumsubAction: NextAction = { key: 'sumsub:poa', kind: 'sumsub', purpose: 'rfi', levelKey: 'poa' }
    const tosAction: NextAction = { key: 'accept-tos:bridge', kind: 'accept-tos', purpose: 'tos' }
    const waitAction: NextAction = { key: 'wait:bridge', kind: 'wait', purpose: 'review' }
    const restartAction: NextAction = { key: 'restart', kind: 'restart-identity', purpose: 'restart' }
    const supportAction: NextAction = { key: 'support', kind: 'contact-support', purpose: 'support' }

    test('blocked rail with a stale sumsub action stays blocked-rejection (no resurrected upload CTA)', () => {
        const gate = deriveGate(
            state([bankRail({ status: 'blocked', blockingActions: [sumsubAction.key] })], [sumsubAction]),
            'deposit'
        )
        expect(gate.kind).toBe('blocked-rejection')
    })

    test('blocked rail with a stale accept-tos action stays blocked-rejection', () => {
        const gate = deriveGate(
            state([bankRail({ status: 'blocked', blockingActions: [tosAction.key] })], [tosAction]),
            'deposit'
        )
        expect(gate.kind).toBe('blocked-rejection')
    })

    test('blocked rail with only a wait action stays blocked-rejection (not hidden behind "we are checking")', () => {
        const gate = deriveGate(
            state([bankRail({ status: 'blocked', blockingActions: [waitAction.key] })], [waitAction]),
            'deposit'
        )
        expect(gate.kind).toBe('blocked-rejection')
    })

    test('terminal blocked rail first in scope beats a sibling restart-identity rail', () => {
        const gate = deriveGate(
            state(
                [
                    bankRail({ id: 'bridge.ach_us', status: 'blocked' }),
                    bankRail({
                        id: 'manteca.pix_br',
                        provider: 'manteca',
                        method: 'PIX_BR',
                        country: 'BR',
                        status: 'blocked',
                        blockingActions: [restartAction.key],
                    }),
                ],
                [restartAction]
            ),
            'deposit'
        )
        expect(gate.kind).toBe('blocked-rejection')
    })

    test('pending sibling beats an action-less requires-info rail (old 7b placement)', () => {
        const gate = deriveGate(
            state([
                bankRail({ id: 'bridge.ach_us', status: 'pending' }),
                bankRail({ id: 'bridge.sepa_eu', method: 'SEPA_EU', country: 'EU', status: 'requires-info' }),
            ]),
            'deposit'
        )
        expect(gate.kind).toBe('pending')
    })

    test('requires-info + contact-support-only rail does NOT outrank a fixable sumsub sibling', () => {
        const gate = deriveGate(
            state(
                [
                    bankRail({ id: 'bridge.ach_us', status: 'requires-info', blockingActions: [supportAction.key] }),
                    bankRail({
                        id: 'bridge.sepa_eu',
                        method: 'SEPA_EU',
                        country: 'EU',
                        status: 'requires-info',
                        blockingActions: [sumsubAction.key],
                    }),
                ],
                [supportAction, sumsubAction]
            ),
            'deposit'
        )
        expect(gate.kind).toBe('fixable-rejection')
    })
})

describe('selectMantecaCapNudge', () => {
    const raiseAction: NextAction = {
        key: 'sumsub:source_of_funds',
        kind: 'sumsub',
        purpose: 'raise-manteca-limit',
        levelKey: 'source_of_funds',
    }
    const reviewAction: NextAction = {
        key: 'manteca:limit-review',
        kind: 'wait',
        purpose: 'manteca-limit-under-review',
    }

    function mantecaRail(overrides: Partial<RailCapability> = {}): RailCapability {
        return bankRail({
            id: 'manteca.pix_br',
            provider: 'manteca',
            method: 'PIX_BR',
            country: 'BR',
            currency: 'BRL',
            status: 'enabled',
            ...overrides,
        })
    }

    test('a fresh cap block surfaces the actionable CTA — no effectiveDate needed', () => {
        // The gap this closes: the hint carries no effectiveDate, so firstAdvisory
        // drops it and nothing downstream ever saw it.
        const rail = mantecaRail({ hintActions: ['sumsub:source_of_funds'] })
        expect(selectMantecaCapNudge([rail], [raiseAction])).toEqual({
            state: 'raise',
            actionKey: 'sumsub:source_of_funds',
            currency: 'BRL',
        })
    })

    test('a completed RFI surfaces the non-actionable review state', () => {
        const rail = mantecaRail({ hintActions: ['manteca:limit-review'] })
        expect(selectMantecaCapNudge([rail], [reviewAction])).toEqual({ state: 'under-review', currency: 'BRL' })
    })

    test('a NEW cap block outranks an in-review sibling — the CTA comes back', () => {
        const reviewing = mantecaRail({ hintActions: ['manteca:limit-review'] })
        const reBlocked = mantecaRail({
            id: 'manteca.bank_transfer_ar',
            method: 'BANK_TRANSFER_AR',
            country: 'AR',
            currency: 'ARS',
            hintActions: ['sumsub:source_of_funds'],
        })
        // the currency is the blocked rail's: the nudge shows on that Manteca entity's sheet
        expect(selectMantecaCapNudge([reviewing, reBlocked], [reviewAction, raiseAction])).toEqual({
            state: 'raise',
            actionKey: 'sumsub:source_of_funds',
            currency: 'ARS',
        })
    })

    test('reads the BE verdict too, not only the legacy hintActions list', () => {
        const rail = mantecaRail({ resolved: { status: 'enabled', nextAction: raiseAction } })
        expect(selectMantecaCapNudge([rail], [])).toEqual({
            state: 'raise',
            actionKey: 'sumsub:source_of_funds',
            currency: 'BRL',
        })
    })

    test('no nudge → undefined', () => {
        expect(selectMantecaCapNudge([mantecaRail()], [])).toBeUndefined()
    })

    test('survives the Bridge action-key collision', () => {
        // The BE key is not provider-namespaced: Bridge emits the same
        // `sumsub:source_of_funds` for its own requirement, and `upsertAction`
        // keeps whichever rail emits FIRST. A user carrying both ends up with the
        // Manteca rail pointing at a descriptor whose purpose reads `unlock-bridge`
        // — and a purpose-only check dropped the real nudge, leaving exactly that
        // cohort with no limit-raise route at all.
        const bridgeWon: NextAction = {
            key: 'sumsub:source_of_funds',
            kind: 'sumsub',
            purpose: 'unlock-bridge',
            levelKey: 'source_of_funds',
        }
        const bridgeRail = bankRail({
            id: 'bridge.sepa_eu',
            method: 'SEPA_EU',
            country: 'EU',
            status: 'requires-info',
            blockingActions: ['sumsub:source_of_funds'],
        })
        const rail = mantecaRail({ hintActions: ['sumsub:source_of_funds'] })

        expect(selectMantecaCapNudge([bridgeRail, rail], [bridgeWon])).toEqual({
            state: 'raise',
            actionKey: 'sumsub:source_of_funds',
            currency: 'BRL',
        })
    })

    test('a Bridge requirement on a BRIDGE rail is still not a cap-nudge', () => {
        // The rail-local read must not become a global one: the same descriptor
        // reached from a Bridge rail is a Bridge requirement.
        const bridgeSof: NextAction = {
            key: 'sumsub:source_of_funds',
            kind: 'sumsub',
            purpose: 'unlock-bridge',
            levelKey: 'source_of_funds',
        }
        const bridgeRail = bankRail({
            id: 'bridge.sepa_eu',
            status: 'requires-info',
            blockingActions: ['sumsub:source_of_funds'],
        })
        expect(selectMantecaCapNudge([bridgeRail], [bridgeSof])).toBeUndefined()
    })

    test('a Bridge advisory hint is not a cap-nudge', () => {
        const advisory: NextAction = {
            key: 'sumsub:eea_uplift',
            kind: 'sumsub',
            purpose: 'unlock-bridge',
            effectiveDate: '2099-06-29',
        }
        const rail = bankRail({ status: 'enabled', hintActions: ['sumsub:eea_uplift'] })
        expect(selectMantecaCapNudge([rail], [advisory])).toBeUndefined()
    })

    test('the review state can never be made tappable by a re-purposed kind', () => {
        // Both branches are pinned to the kind the FE can honour: a `wait` action
        // under the raise purpose must not yield an actionKey.
        const miskinded: NextAction = { key: 'manteca:limit-review', kind: 'wait', purpose: 'raise-manteca-limit' }
        const rail = mantecaRail({ hintActions: ['manteca:limit-review'] })
        expect(selectMantecaCapNudge([rail], [miskinded])).toBeUndefined()
    })

    test('a hint key with no matching descriptor is ignored', () => {
        const rail = mantecaRail({ hintActions: ['sumsub:source_of_funds'] })
        expect(selectMantecaCapNudge([rail], [])).toBeUndefined()
    })
})

/**
 * A terminal rejection must not be offered a retry. The unlock-payments
 * surface has none of the three Sumsub reject fields, so it read every
 * rejection as retriable and showed "Try again" to a user only support can
 * unblock — while two other screens told that same user something else.
 */
describe('isTerminalRailRejection', () => {
    const byKey = (actions: NextAction[]) => new Map(actions.map((action) => [action.key, action]))

    test('a blocked rail with no way back is terminal', () => {
        const rail = bankRail({ status: 'blocked', reason: { code: 'permanent_rejection', userMessage: 'no' } })

        expect(isTerminalRailRejection(rail, byKey([]))).toBe(true)
    })

    test('a blocked rail the user can restart identity on is not terminal', () => {
        const restart: NextAction = { key: 'restart:sumsub', kind: 'restart-identity', purpose: 'kyc' }
        const rail = bankRail({ status: 'blocked', blockingActions: ['restart:sumsub'] })

        expect(isTerminalRailRejection(rail, byKey([restart]))).toBe(false)
    })

    test('a blocked rail waiting on an email is fixable, not terminal', () => {
        const email: NextAction = { key: 'email:bridge', kind: 'provide-email', purpose: 'kyc' }
        const rail = bankRail({ status: 'blocked', blockingActions: ['email:bridge'] })

        expect(isTerminalRailRejection(rail, byKey([email]))).toBe(false)
    })

    test.each(['enabled', 'pending', 'requires-info'] as const)('a %s rail is never terminal', (status) => {
        expect(isTerminalRailRejection(bankRail({ status }), byKey([]))).toBe(false)
    })
})

// api#1738: the residence refusals. UK copy stays UK-only.
describe('resolveKycModalVariant — residence refusals', () => {
    const blocked = (code: string): GateState =>
        ({ kind: 'blocked-rejection', userMessage: 'x', reason: { code } }) as unknown as GateState

    test('uk_resident_blocked opens the UK screen', () => {
        expect(resolveKycModalVariant(blocked('uk_resident_blocked'))).toBe('region-unavailable')
    })

    test('residence_bank_restricted opens the country-neutral bank-unavailable screen, never the UK one', () => {
        expect(resolveKycModalVariant(blocked('residence_bank_restricted'))).toBe('bank-unavailable')
    })

    test('any other blocked rail keeps the contact-support ending', () => {
        expect(resolveKycModalVariant(blocked('verification_blocked'))).toBe('blocked')
    })
})

describe('gateRemedy — each gate kind leads to the step that resolves it', () => {
    test.each<[GateState, ReturnType<typeof gateRemedy>]>([
        [{ kind: 'needs-identity' }, 'verify'],
        [{ kind: 'needs-enrollment' }, 'enroll'],
        [{ kind: 'fixable-rejection', userMessage: null, actionKey: 'sumsub:proof_of_address' }, 'provider-fix'],
        [{ kind: 'fixable-rejection', userMessage: null, informationRequestId: 'creq_1' }, 'information-request'],
        [{ kind: 'fixable-rejection', userMessage: null }, 'provider-fix'],
        [
            {
                kind: 'fixable-rejection',
                userMessage: null,
                nextAction: { key: 'bridge-hosted', kind: 'bridge-hosted', purpose: 'bridge-additional-verification' },
            },
            'hosted-check',
        ],
        [{ kind: 'restart-identity', userMessage: null }, 'restart-identity'],
        [{ kind: 'blocked-rejection', userMessage: null }, 'support'],
        [{ kind: 'provide-email', userMessage: null }, 'provide-email'],
        [{ kind: 'accept-tos', userMessage: null }, 'accept-tos'],
        [{ kind: 'pending' }, 'wait'],
        [{ kind: 'waiting-on-provider', userMessage: null }, 'wait'],
        [{ kind: 'ready' }, 'none'],
        [{ kind: 'loading' }, 'none'],
    ])('%o → %s', (gate, remedy) => {
        expect(gateRemedy(gate)).toBe(remedy)
    })
})

// TASK-24046: the identity reads verified, but the bank rail waits on Bridge.
describe('deriveGate — a verified identity with a Bridge requires-info rail never offers verification', () => {
    const hosted: NextAction = {
        key: 'bridge-hosted',
        kind: 'bridge-hosted',
        purpose: 'bridge-additional-verification',
        requirementKey: 'kyc_approval',
    }
    const punt = bankRail({
        id: 'bridge.sepa_eu',
        method: 'SEPA_EU',
        country: 'EU',
        currency: 'EUR',
        status: 'requires-info',
        reason: { code: 'document_rejected', userMessage: 'Please upload a clearer photo of your ID.' },
        resolved: {
            status: 'fixable',
            blocking: {
                code: 'document_rejected',
                userMessage: 'Please upload a clearer photo of your ID.',
                selfHealable: true,
                selfHealKind: 'document-resubmit',
            },
        },
    })

    test("an action-less rail carries Bridge's due-now hosted check instead of a resubmit", () => {
        const gate = deriveGate(state([punt], [hosted]), 'deposit', { channel: 'bank', country: 'EU' })

        expect(gate).toMatchObject({ kind: 'fixable-rejection', actionKey: 'bridge-hosted', nextAction: hosted })
        expect(gateRemedy(gate)).toBe('hosted-check')

        // a future-dated hosted check is advisory: the resubmit stays the fix
        const advisory = deriveGate(state([punt], [{ ...hosted, effectiveDate: '2099-01-01' }]), 'deposit', {
            channel: 'bank',
            country: 'EU',
        })
        expect(gateRemedy(advisory)).toBe('provider-fix')

        // beside a Sumsub step on a Bridge rail it stands down, as the Home task does
        const proofOfAddress: NextAction = {
            key: 'sumsub:proof_of_address',
            kind: 'sumsub',
            purpose: 'unlock-bridge',
            levelKey: 'proof_of_address',
        }
        const usRail = bankRail({ status: 'requires-info', blockingActions: [proofOfAddress.key] })
        const native = deriveGate(state([punt, usRail], [hosted, proofOfAddress]), 'deposit', {
            channel: 'bank',
            country: 'EU',
        })
        expect(gateRemedy(native)).toBe('provider-fix')
    })

    test('an action_required hosted report stays fixable even when the rail verdict is blocked', () => {
        const rail = bankRail({
            ...punt,
            blockingActions: ['bridge-hosted'],
            resolved: {
                status: 'blocked',
                blocking: { code: 'unknown', userMessage: '', selfHealable: false },
                nextAction: hosted,
            },
        })
        const input = withBankEntry(state([rail], [hosted]), { state: 'action_required', action: hosted.key })
        expect(railVerdict(rail, new Map([[hosted.key, hosted]]))).toBe(rail.resolved)
        const gate = deriveGate(input, 'deposit', { channel: 'bank', country: 'EU' })

        expect(gate.kind).toBe('fixable-rejection')
        expect(gateRemedy(gate)).toBe('hosted-check')
    })

    test('a legacy requires-info rail whose fix is a new identity check reads as the restart', () => {
        const restart: NextAction = { key: 'restart-identity', kind: 'restart-identity', purpose: 'identity_missing' }
        const rail = bankRail({ status: 'requires-info', blockingActions: [restart.key] })
        const gate = deriveGate(state([rail], [restart]), 'deposit', { channel: 'bank' })

        expect(gate.kind).toBe('restart-identity')
    })
})

describe('deriveGate — duplicate account', () => {
    const emailRail = bankRail({
        status: 'blocked',
        blockingActions: ['provide-email'],
        reason: { code: 'email_required', userMessage: 'Add an email.' },
    })
    const emailAction: NextAction = { key: 'provide-email', kind: 'provide-email', purpose: 'kyc-email' }

    test('the API reason code on a rail routes to support, above the email sheet', () => {
        const duplicate = bankRail({
            id: 'bridge.sepa_eu',
            method: 'SEPA_EU',
            status: 'blocked',
            reason: { code: 'duplicate_account', userMessage: 'This email belongs to another account.' },
        })
        const gate = deriveGate(state([emailRail, duplicate], [emailAction]), 'deposit', { channel: 'bank' })

        expect(gate).toMatchObject({ kind: 'blocked-rejection', reason: { code: 'duplicate_account' } })
        expect(gateRemedy(gate)).toBe('support')
        expect(resolveKycModalVariant(gate)).toBe('blocked')
    })

    test('a support action of that purpose routes the same way', () => {
        const support: NextAction = { key: 'contact-support', kind: 'contact-support', purpose: 'duplicate-account' }
        const rail = bankRail({ status: 'requires-info', blockingActions: [support.key] })
        const gate = deriveGate(state([rail], [support]), 'deposit', { channel: 'bank' })

        expect(gate).toMatchObject({ kind: 'blocked-rejection', reason: { code: 'duplicate_account' } })
    })

    // hmontenegro's second account: no rail yet, so the gate read needs-identity
    // and sent him to a verification that could never clear the email.
    test('an identity held on DUPLICATE_EMAIL is a duplicate account, not needs-identity', () => {
        const profile = {
            identityVerification: { status: 'action_required', rejectLabels: ['DUPLICATE_EMAIL'] },
            capabilities: withFeatureReport(
                { rails: [], nextActions: [], restrictions: [] },
                { identity: { status: 'action_required', rejectLabels: ['DUPLICATE_EMAIL'] } }
            ),
        } as never
        const gate = deriveGate(capabilityStateForProfile(profile, false), 'deposit', { channel: 'bank' })

        expect(gate).toMatchObject({ kind: 'blocked-rejection', reason: { code: 'duplicate_account' } })
        expect(gateRemedy(gate)).toBe('support')
        // a working rail still wins
        expect(
            deriveGate(
                {
                    ...withFeatureReport(
                        { rails: [bankRail()], nextActions: [], restrictions: [] },
                        {
                            identity: {
                                status: 'action_required',
                                reason: { code: 'duplicate_account', userMessage: '' },
                            },
                        }
                    ),
                    isLoading: false,
                },
                'deposit',
                { channel: 'bank' }
            ).kind
        ).toBe('ready')
    })

    test('the identity reason code works the same once the API sends it there', () => {
        const profile = {
            identityVerification: {
                status: 'action_required',
                reason: { code: 'duplicate_account', userMessage: 'Your email is already on another account.' },
            },
            capabilities: withFeatureReport(
                { rails: [], nextActions: [], restrictions: [] },
                {
                    identity: {
                        status: 'action_required',
                        reason: { code: 'duplicate_account', userMessage: 'Your email is already on another account.' },
                    },
                }
            ),
        } as never
        const gate = deriveGate(capabilityStateForProfile(profile, false), 'deposit', { channel: 'bank' })

        expect(gate).toMatchObject({ kind: 'blocked-rejection', reason: { code: 'duplicate_account' } })
        expect(gateSupportCase(gate)).toBe('duplicate-account')

        // The API leaves a rail that already has its account open; its own step stands.
        const source: NextAction = {
            key: 'sumsub:source_of_funds',
            kind: 'sumsub',
            purpose: 'raise-manteca-limit',
            levelKey: 'source_of_funds',
        }
        const pix = bankRail({
            id: 'manteca.pix_br',
            provider: 'manteca',
            method: 'PIX_BR',
            country: 'BR',
            currency: 'BRL',
            status: 'requires-info',
            blockingActions: [source.key],
        })
        const held = {
            ...withFeatureReport(
                { rails: state([pix], [source]).rails, nextActions: [source], restrictions: [] },
                { identity: { status: 'action_required', reason: { code: 'duplicate_account', userMessage: '' } } }
            ),
            isLoading: false,
        }
        expect(deriveGate(held, 'deposit', { channel: 'bank', country: 'BR' }).kind).toBe('fixable-rejection')
    })
})

// TASK-24046, cause 1: an identity imported from Bridge that Peanut never
// reviewed, whose ID Bridge has since rejected. Only support can collect it.
describe('deriveGate — rejected imported identity', () => {
    const reason = {
        code: 'imported_identity_rejected',
        userMessage: "Our banking partner couldn't verify the ID from your earlier verification.",
        details:
            'identity imported from Bridge, never reviewed by Peanut; Bridge asks: government_id_verification_failed',
    }
    const support: NextAction = {
        key: 'contact-support:imported-identity',
        kind: 'contact-support',
        purpose: 'imported-identity-review',
    }
    const importedRail = bankRail({
        id: 'bridge.sepa_eu',
        method: 'SEPA_EU',
        country: 'EU',
        currency: 'EUR',
        status: 'blocked',
        reason,
        blockingActions: [support.key],
        resolved: {
            status: 'blocked',
            blocking: { ...reason, selfHealable: false, selfHealKind: 'contact-support' },
            nextAction: support,
        },
    })

    test('a Bridge rail held on it is support, ahead of a sibling restart', () => {
        const restart: NextAction = {
            key: 'restart-identity',
            kind: 'restart-identity',
            purpose: 'country_not_supported',
        }
        const restartRail = bankRail({ status: 'blocked', blockingActions: [restart.key] })
        const gate = deriveGate(
            state([restartRail, importedRail], [restart, support], { status: 'not_started' }),
            'deposit',
            {
                channel: 'bank',
            }
        )

        expect(gate).toMatchObject({ kind: 'blocked-rejection', reason: { code: 'imported_identity_rejected' } })
        expect(gateSupportCase(gate)).toBe('imported-identity')
        expect(gateRemedy(gate)).toBe('support')
    })

    test('with no rail in scope, the failed identity is support too, never verify again', () => {
        const profile = {
            identityVerification: { status: 'failed', canRetry: false, reason },
            capabilities: withFeatureReport(
                { rails: [importedRail], nextActions: [support], restrictions: [] },
                { identity: { status: 'failed', reason } }
            ),
        } as never
        const gate = deriveGate(capabilityStateForProfile(profile, false), 'deposit', {
            channel: 'bank',
            country: 'MX',
        })

        expect(gate).toMatchObject({ kind: 'blocked-rejection', reason: { code: 'imported_identity_rejected' } })
        expect(gateRemedy(gate)).toBe('support')
    })
})

// The send gate holds a provider until the app's add-later questions get an answer.
describe('a rail waiting on an answer (the `questions` action)', () => {
    const questions: NextAction = {
        key: 'questions:bank',
        kind: 'questions',
        purpose: 'questions_missing',
        feature: 'bank',
    }
    const reason = { code: 'questions_missing', userMessage: 'Answer one more question to finish setting this up.' }

    test.each([
        [
            'as the API resolves it (blocked, no self-serve fix)',
            {
                resolved: {
                    status: 'blocked' as const,
                    blocking: { code: 'questions_missing', userMessage: reason.userMessage, selfHealable: false },
                    nextAction: questions,
                },
            },
        ],
        ['on an API without the resolved verdict', {}],
    ])('opens the questions of its feature %s', (_, extra) => {
        const rail = bankRail({ status: 'requires-info', reason, blockingActions: [questions.key], ...extra })
        const input = withBankEntry(state([rail], [questions]), {
            state: 'action_required',
            action: questions.key,
            reason: reason.code,
            message: reason.userMessage,
        })
        if (rail.resolved) expect(railVerdict(rail, new Map([[questions.key, questions]]))).toBe(rail.resolved)
        const gate = deriveGate(input, 'deposit', { channel: 'bank' })
        expect(gate).toMatchObject({ kind: 'fixable-rejection', nextAction: questions })
        expect(gateRemedy(gate)).toBe('questions')
        expect(isTerminalRailRejection(rail, new Map([[questions.key, questions]]))).toBe(false)
    })

    test('without a feature it falls back to the provider fix', () => {
        const gate: GateState = {
            kind: 'fixable-rejection',
            userMessage: null,
            nextAction: { ...questions, feature: undefined },
        }
        expect(gateRemedy(gate)).toBe('provider-fix')
    })
})

describe('deriveGate — supplied report overrides rail ranking', () => {
    test.each([
        [{ state: 'on' }, 'ready'],
        [{ state: 'setting_up' }, 'pending'],
        [{ state: 'pending' }, 'pending'],
        [{ state: 'ready', action: 'activate' }, 'needs-enrollment'],
        [{ state: 'action_required', action: 'verify' }, 'needs-identity'],
        [{ state: 'action_required', reason: 'document_rejected', message: 'Report message' }, 'fixable-rejection'],
        [{ state: 'refused', reason: 'uk_resident_blocked', message: 'Unavailable' }, 'blocked-rejection'],
    ] as const)('maps %j to %s regardless of enabled or blocked siblings', (entry, kind) => {
        const input = withBankEntry(state([bankRail(), bankRail({ id: 'bridge.sepa_eu', status: 'blocked' })]), entry)
        expect(deriveGate(input, 'deposit').kind).toBe(kind)
        expect(deriveGate({ ...input, rails: [...input.rails].reverse() }, 'withdraw').kind).toBe(kind)
        expect(deriveGate({ ...input, rails: [] }, 'deposit').kind).toBe(kind)
    })
    test('loading remains loading without a report', () => {
        const input = { rails: [bankRail()], nextActions: [], isLoading: true }
        expect(deriveGate(input, 'deposit')).toEqual({ kind: 'loading' })
    })
    test('an unreferenced restart does not change a refused account or an on feature', () => {
        const restart: NextAction = { key: 'restart', kind: 'restart-identity', purpose: 'identity_missing' }
        const input = withBankEntry(state([bankRail()], [restart]), {
            state: 'refused',
            reason: 'account_unavailable_in_residence',
        })
        expect(deriveGate(input, 'deposit', { method: 'ACH_US' }).kind).toBe('blocked-rejection')
        expect(deriveGate(withBankEntry(input, { state: 'on' }), 'deposit')).toEqual({ kind: 'ready' })
    })
    test('each scope reads its report account, even when the rails say enabled', () => {
        const input = state([bankRail()])
        input.features!.bank = {
            state: 'on',
            accounts: {
                USD: { state: 'refused', reason: 'account_unavailable_in_residence' },
                EUR: { state: 'setting_up' },
            },
        }
        input.features!.local = {
            state: 'ready',
            accounts: { BRL: { state: 'action_required', action: 'verify' }, ARS: { state: 'on' } },
        }
        input.features!.card = { state: 'pending' }
        input.features!.qr = { state: 'on' }
        expect(deriveGate(input, 'deposit', { railId: 'bridge.ach_us' }).kind).toBe('blocked-rejection')
        expect(deriveGate(input, 'deposit', { country: 'US' }).kind).toBe('blocked-rejection')
        expect(deriveGate(input, 'deposit', { method: 'SEPA_EU' }).kind).toBe('pending')
        expect(deriveGate(input, 'deposit', { country: 'BR' }).kind).toBe('needs-identity')
        expect(deriveGate(input, 'withdraw', { country: 'AR' }).kind).toBe('ready')
        expect(deriveGate(input, 'pay', { channel: 'card' }).kind).toBe('pending')
        expect(deriveGate(input, 'pay', { channel: 'qr-only' }).kind).toBe('ready')
    })
})

describe('deriveGate — an API that sends no feature report (rolled back) reads the rails', () => {
    const noReport = (rails: RailCapability[], identityVerified = true): CapabilityState => ({
        rails,
        nextActions: [],
        identityVerified,
        isLoading: false,
    })
    const pix = bankRail({
        id: 'manteca.pix_br',
        provider: 'manteca',
        method: 'PIX_BR',
        country: 'BR',
        currency: 'BRL',
    })
    const qr = bankRail({ id: 'manteca.qr', provider: 'manteca', method: 'QR', channel: 'qr-only', country: 'AR' })

    test('a working rail stays ready for QR and withdraw, not pending', () => {
        const input = noReport([qr, bankRail()])
        expect(deriveGate(input, 'pay', { channel: 'qr-only' }).kind).toBe('ready')
        expect(deriveGate(input, 'withdraw', { channel: 'bank', country: 'US' }).kind).toBe('ready')
        expect(deriveGate(noReport([pix]), 'withdraw', { method: 'PIX_BR' }).kind).toBe('ready')
    })
    test('a working rail wins over a blocked sibling', () => {
        const input = noReport([bankRail({ id: 'bridge.sepa_eu', method: 'SEPA_EU', status: 'blocked' }), bankRail()])
        expect(deriveGate(input, 'withdraw').kind).toBe('ready')
    })
    test('no rail in scope reads the identity: needs-identity unverified, needs-enrollment verified', () => {
        expect(deriveGate(noReport([], false), 'deposit', { country: 'US' }).kind).toBe('needs-identity')
        expect(deriveGate(noReport([], true), 'deposit', { country: 'US' }).kind).toBe('needs-enrollment')
    })
    test('capabilityStateForProfile carries the identity so the fallback can read it', () => {
        const user = {
            identityVerification: { status: 'verified' },
            capabilities: { rails: [bankRail()], nextActions: [], restrictions: [] },
        } as unknown as Parameters<typeof capabilityStateForProfile>[0]
        expect(deriveGate(capabilityStateForProfile(user, false), 'withdraw').kind).toBe('ready')
    })
})

describe('deriveGate — the rails fallback keeps what the report path carries', () => {
    const noReport = (rails: RailCapability[], nextActions: NextAction[] = [], extra = {}): CapabilityState => ({
        rails: rails.map((rail) => ({
            ...rail,
            resolved: railVerdict(rail, new Map(nextActions.map((action) => [action.key, action]))),
        })),
        nextActions,
        identityVerified: true,
        isLoading: false,
        ...extra,
    })

    test.each([
        ['questions', { key: 'q', kind: 'questions', purpose: 'add-later', feature: 'bank' }, 'questions'],
        ['bridge-hosted', { key: 'h', kind: 'bridge-hosted', purpose: 'unlock-bridge-sepa' }, 'hosted-check'],
    ] as const)('a fixable rail whose step is %s keeps the step, so the CTA opens it', (_name, action, remedy) => {
        const rail = bankRail({ status: 'requires-info', blockingActions: [action.key] })
        const gate = deriveGate(noReport([rail], [action as NextAction]), 'withdraw')
        expect(gate.kind).toBe('fixable-rejection')
        expect(gateRemedy(gate)).toBe(remedy)
    })

    test('an unattached due Bridge hosted check is the step of an actionless Bridge rail', () => {
        const hosted: NextAction = { key: 'h', kind: 'bridge-hosted', purpose: 'unlock-bridge-sepa' }
        const rail = bankRail({ status: 'requires-info' })
        expect(gateRemedy(deriveGate(noReport([rail], [hosted]), 'withdraw'))).toBe('hosted-check')
        expect(gateRemedy(deriveGate(noReport([rail], []), 'withdraw'))).toBe('provider-fix')
    })

    test('a native Sumsub step on a Bridge rail stands the hosted check down', () => {
        const hosted: NextAction = { key: 'h', kind: 'bridge-hosted', purpose: 'unlock-bridge-sepa' }
        const sumsub: NextAction = { key: 's', kind: 'sumsub', purpose: 'proof-of-address', levelKey: 'poa' }
        const rails = [
            bankRail({ status: 'requires-info', blockingActions: ['s'] }),
            bankRail({ id: 'bridge.sepa_eu', method: 'SEPA_EU', status: 'requires-info' }),
        ]
        const gate = deriveGate(noReport(rails, [hosted, sumsub]), 'withdraw', { method: 'SEPA_EU' })
        expect(gateRemedy(gate)).toBe('provider-fix')
    })

    test('a wait-marked rail keeps its age, so a slow review reads as slow', () => {
        const wait: NextAction = { key: 'w', kind: 'wait', purpose: 'bridge-review' }
        const rail = bankRail({
            status: 'requires-info',
            blockingActions: ['w'],
            pendingSince: '2026-10-01T00:00:00Z',
            reason: { code: 'bridge_processing', userMessage: '' },
        })
        const gate = deriveGate(noReport([rail], [wait]), 'withdraw')
        expect(gate).toEqual(
            expect.objectContaining({
                kind: 'waiting-on-provider',
                pendingSince: '2026-10-01T00:00:00Z',
                railId: 'bridge.ach_us',
            })
        )
    })

    test('an identity held on DUPLICATE_EMAIL is a duplicate account, ahead of rail fixes', () => {
        const user = (rails: RailCapability[]) =>
            ({
                identityVerification: { status: 'action_required', rejectLabels: ['DUPLICATE_EMAIL'] },
                capabilities: { rails, nextActions: [], restrictions: [] },
            }) as unknown as Parameters<typeof capabilityStateForProfile>[0]
        const none = deriveGate(capabilityStateForProfile(user([]), false), 'deposit', { country: 'US' })
        expect(gateSupportCase(none)).toBe('duplicate-account')
        const fixable = deriveGate(
            capabilityStateForProfile(user([bankRail({ status: 'requires-info' })]), false),
            'deposit'
        )
        expect(gateSupportCase(fixable)).toBe('duplicate-account')
        const working = deriveGate(capabilityStateForProfile(user([bankRail()]), false), 'deposit')
        expect(working.kind).toBe('ready')
    })
})

describe('deriveGate — a verified user with no rail for an account kind', () => {
    // Colombia is outside the fixed six accounts: with no COP rail yet there is
    // nothing the report can name, and a verified identity needs enrollment.
    const scope = { channel: 'bank', country: 'CO', method: 'BANK_TRANSFER_CO' } as const
    test.each(['deposit', 'withdraw'] as const)('COP %s is needs-enrollment, not needs-identity', (op) => {
        const verified = { ...state([bankRail()]), identityVerified: true }
        expect(deriveGate(verified, op, scope).kind).toBe('needs-enrollment')
    })
    test('an unverified identity still starts with the identity check', () => {
        const unverified = { ...state([bankRail()], [], { status: 'not_started' }), identityVerified: false }
        expect(deriveGate(unverified, 'deposit', scope).kind).toBe('needs-identity')
    })
    test('a report that names the account is not overridden by the identity', () => {
        const verified = { ...state([bankRail()]), identityVerified: true }
        verified.features!.local = {
            state: 'ready',
            accounts: { BRL: { state: 'action_required', action: 'verify' }, ARS: { state: 'on' } },
        }
        expect(deriveGate(verified, 'deposit', { country: 'BR' }).kind).toBe('needs-identity')
    })
})

describe('deriveGate — unified Bridge informationRequest vs non-unified steps', () => {
    const openReq = {
        id: 'creq_123',
        provider: 'bridge' as const,
        state: 'open' as const,
        deadline: null,
        onExpiry: 'close_request' as const,
        itemCount: 1,
    }

    test('setting_up wait:bridge with open informationRequest resolves to information-request remedy', () => {
        const waitAction: NextAction = { key: 'wait:bridge', kind: 'wait', purpose: 'bridge-review' }
        const input = withBankEntry(state([], [waitAction]), {
            state: 'setting_up',
            inReview: true,
            reason: 'bridge_processing',
            action: 'wait:bridge',
            informationRequest: openReq,
        })
        const gate = deriveGate(input, 'deposit', { channel: 'bank' })
        expect(gate).toMatchObject({ kind: 'fixable-rejection', informationRequestId: 'creq_123' })
        expect(gateRemedy(gate)).toBe('information-request')
        expect(isVerifiableGate(gate.kind)).toBe(true)
    })

    test('capabilityStateForProfile enriches features from capabilities.informationRequests', () => {
        const profile = {
            identityVerification: { status: 'verified' },
            capabilities: {
                rails: [],
                nextActions: [{ key: 'wait:bridge', kind: 'wait', purpose: 'bridge-review' }],
                restrictions: [],
                informationRequests: [openReq],
                features: {
                    qr: { state: 'on' },
                    local: { state: 'ready', accounts: {} },
                    card: { state: 'on' },
                    bank: {
                        state: 'setting_up',
                        inReview: true,
                        reason: 'bridge_processing',
                        action: 'wait:bridge',
                        accounts: {},
                    },
                },
            },
        } as unknown as Parameters<typeof capabilityStateForProfile>[0]
        const gate = deriveGate(capabilityStateForProfile(profile, false), 'deposit', { channel: 'bank' })
        expect(gate).toMatchObject({ kind: 'fixable-rejection', informationRequestId: 'creq_123' })
        expect(gateRemedy(gate)).toBe('information-request')
    })

    test.each([
        [
            'sumsub:proof_of_address',
            { key: 'sumsub:proof_of_address', kind: 'sumsub' as const, purpose: 'unlock-bridge' },
            'provider-fix',
        ],
        [
            'sumsub:address_of_residence',
            { key: 'sumsub:address_of_residence', kind: 'sumsub' as const, purpose: 'address' },
            'provider-fix',
        ],
        ['accept-tos', { key: 'accept-tos', kind: 'accept-tos' as const, purpose: 'accept-bridge-tos' }, 'accept-tos'],
        [
            'accept-tos:sepa',
            { key: 'accept-tos:sepa', kind: 'accept-tos' as const, purpose: 'accept-bridge-tos-sepa' },
            'accept-tos',
        ],
        [
            'restart-identity',
            { key: 'restart-identity', kind: 'restart-identity' as const, purpose: 'id_expired' },
            'restart-identity',
        ],
        ['provide-email', { key: 'provide-email', kind: 'provide-email' as const, purpose: 'email' }, 'provide-email'],
        [
            'bridge-hosted',
            { key: 'bridge-hosted', kind: 'bridge-hosted' as const, purpose: 'bridge-additional-verification' },
            'hosted-check',
        ],
    ])(
        'does not hijack explicit non-unified action %s when an informationRequest is open',
        (actionKey, actionObj, expectedRemedy) => {
            const input = withBankEntry(state([], [actionObj]), {
                state: 'action_required',
                action: actionKey,
                informationRequest: openReq,
            })
            const gate = deriveGate(input, 'deposit', { channel: 'bank' })
            expect(gateRemedy(gate)).toBe(expectedRemedy)
        }
    )
})
