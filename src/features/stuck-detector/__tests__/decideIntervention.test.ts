import fc from 'fast-check'
import {
    decideStuckIntervention,
    DEPOSIT_DETAILS_DWELL_MS,
    HOME_IDLE_WAVE_MS,
    ID_CAPTURE_STALL_AFTER_CLOSE_MS,
    PASSKEY_STALL_AFTER_CANCEL_MS,
    REPEAT_UNFUNDED_DWELL_MS,
} from '../decideIntervention'
import {
    createDefaultStuckMemory,
    DISMISS_COOLDOWN_MS,
    GLOBAL_QUIET_COOLDOWN_MS,
    LIFETIME_DISMISS_CAP,
} from '../memory'
import {
    canonicalStuckRoute,
    isAddMoneyPickerPath,
    parseDisabledSurfaces,
    railClassForPath,
    isArsDepositPath,
    isBankDepositPath,
    isNonBankDepositRailPath,
    journeyForPath,
    parseDemoSurface,
    surfaceForPath,
} from '../routeJourney'
import type { StuckDecisionInput, StuckSurface } from '../types'

const NOW = 1_700_000_000_000

const baseInput = (overrides: Partial<StuckDecisionInput> = {}): StuckDecisionInput => ({
    surface: 'add_money',
    uiEnabled: true,
    isProdDomain: false,
    dismissedThisVisit: false,
    isDepositDetailsStep: true,
    activeDwellMs: 50_000,
    activeDwellSincePasskeyCancelMs: 0,
    activeIdleMs: 10_000,
    flags: {
        appError: false,
        rageTaps: false,
        moneyFailed: false,
        kycBlocked: false,
    },
    hadSessionFriction: false,
    seenDepositDetailsUnfundedInSession: false,
    memory: createDefaultStuckMemory(),
    nowMs: NOW,
    sessionNudgeShown: false,
    sessionWhimsyShown: false,
    hasOverlayOpen: false,
    isKeyboardOpen: false,
    isCopying: false,
    coversContent: false,
    isFlowBusy: false,
    passkeyStepState: 'inactive',
    localVerifyAttempts: 0,
    passkeyCancelCount: 0,
    corridorSwitchCount: 0,
    errorRetryCount: 0,
    idCaptureClosedCount: 0,
    activeDwellSinceIdCloseMs: 0,
    balanceUsd: 0,
    hasSpent: false,
    demoSurface: null,
    ...overrides,
})

describe('decideStuckIntervention', () => {
    it('enforces all hard safety guards even when demoSurface is set', () => {
        expect(decideStuckIntervention(baseInput({ demoSurface: 'add_money', hasOverlayOpen: true }))).toEqual({
            show: false,
            suppressedBy: 'overlay_open',
        })
        expect(decideStuckIntervention(baseInput({ demoSurface: 'add_money', isKeyboardOpen: true }))).toEqual({
            show: false,
            suppressedBy: 'keyboard_open',
        })
        expect(decideStuckIntervention(baseInput({ demoSurface: 'add_money', isFlowBusy: true }))).toEqual({
            show: false,
            suppressedBy: 'flow_busy',
        })
    })

    it('stays away while the user copies details, in demo mode too', () => {
        expect(decideStuckIntervention(baseInput({ isCopying: true }))).toEqual({
            show: false,
            suppressedBy: 'copying',
        })
        expect(decideStuckIntervention(baseInput({ demoSurface: 'add_money', isCopying: true }))).toEqual({
            show: false,
            suppressedBy: 'copying',
        })
    })

    it('never stands on a control or an input, in demo mode too', () => {
        expect(decideStuckIntervention(baseInput({ coversContent: true }))).toEqual({
            show: false,
            suppressedBy: 'covers_content',
        })
        expect(decideStuckIntervention(baseInput({ demoSurface: 'home_wave', coversContent: true }))).toEqual({
            show: false,
            suppressedBy: 'covers_content',
        })
    })

    it('reports covers_content only when the helper would otherwise show, and before the arm split', () => {
        // no rule match: nothing to make room for
        expect(decideStuckIntervention(baseInput({ coversContent: true, activeDwellMs: 1_000 }))).toEqual({
            show: false,
            suppressedBy: 'below_threshold',
        })
        // a cap wins: no room either
        expect(decideStuckIntervention(baseInput({ coversContent: true, sessionNudgeShown: true }))).toEqual({
            show: false,
            suppressedBy: 'already_nudged_session',
        })
        // control waits for a clear spot exactly like treatment, so both log eligibility at the same moment
        expect(decideStuckIntervention(baseInput({ coversContent: true, uiEnabled: false }))).toEqual({
            show: false,
            suppressedBy: 'covers_content',
        })
    })

    it('strictly ignores demoSurface on the production domain', () => {
        const res = decideStuckIntervention(
            baseInput({
                isProdDomain: true,
                demoSurface: 'active_issue',
                surface: 'verify_loop',
                localVerifyAttempts: 0,
            })
        )
        expect(res).toEqual({ show: false, suppressedBy: 'below_threshold' })
    })

    it('reports eligibleInControl identically when flag is off for 50/50 holdout parity', () => {
        const res = decideStuckIntervention(baseInput({ uiEnabled: false }))
        expect(res).toEqual({
            show: false,
            suppressedBy: 'flag_off',
            eligibleInControl: {
                surface: 'add_money',
                mode: 'stuck',
                reason: 'deposit_dwell',
            },
        })
    })

    it('enforces session cap, per-surface cooldown, global quiet period, and lifetime dismiss cap', () => {
        expect(decideStuckIntervention(baseInput({ sessionNudgeShown: true }))).toEqual({
            show: false,
            suppressedBy: 'already_nudged_session',
        })
        expect(
            decideStuckIntervention(
                baseInput({
                    memory: { ...createDefaultStuckMemory(), dismissedUntil: { add_money: NOW + DISMISS_COOLDOWN_MS } },
                })
            )
        ).toEqual({ show: false, suppressedBy: 'cooldown_active' })
        expect(
            decideStuckIntervention(
                baseInput({
                    memory: { ...createDefaultStuckMemory(), globalQuietUntil: NOW + GLOBAL_QUIET_COOLDOWN_MS },
                })
            )
        ).toEqual({ show: false, suppressedBy: 'cooldown_active' })
        expect(
            decideStuckIntervention(
                baseInput({
                    memory: { ...createDefaultStuckMemory(), lifetimeDismissCount: LIFETIME_DISMISS_CAP },
                })
            )
        ).toEqual({ show: false, suppressedBy: 'lifetime_cap_reached' })
    })

    it('requires deposit details step, >=15s dwell on repeat unfunded visit, and never coerces null balance to $0', () => {
        expect(decideStuckIntervention(baseInput({ isDepositDetailsStep: false }))).toEqual({
            show: false,
            suppressedBy: 'below_threshold',
        })
        // 5s on repeat visit is too brief (e.g. user editing amount); wait until 15s.
        expect(
            decideStuckIntervention(
                baseInput({
                    isDepositDetailsStep: true,
                    activeDwellMs: 5_000,
                    balanceUsd: 0,
                    seenDepositDetailsUnfundedInSession: true,
                })
            )
        ).toEqual({ show: false, suppressedBy: 'below_threshold' })

        // Null balance (still loading) never counts as $0.
        expect(
            decideStuckIntervention(
                baseInput({
                    isDepositDetailsStep: true,
                    activeDwellMs: REPEAT_UNFUNDED_DWELL_MS,
                    balanceUsd: null,
                    seenDepositDetailsUnfundedInSession: true,
                })
            )
        ).toEqual({ show: false, suppressedBy: 'below_threshold' })

        const repeatRes = decideStuckIntervention(
            baseInput({
                isDepositDetailsStep: true,
                activeDwellMs: REPEAT_UNFUNDED_DWELL_MS,
                balanceUsd: 0,
                seenDepositDetailsUnfundedInSession: true,
            })
        )
        expect(repeatRes.show).toBe(true)
        if (repeatRes.show) expect(repeatRes.reason).toBe('repeat_unfunded_visit')
    })

    it('measures passkey stall from the cancel timestamp (never from entering /setup)', () => {
        expect(
            decideStuckIntervention(
                baseInput({
                    surface: 'setup_passkey',
                    passkeyStepState: 'ready',
                    passkeyCancelCount: 1,
                    activeDwellMs: 90_000,
                    activeDwellSincePasskeyCancelMs: 2_000,
                })
            )
        ).toEqual({ show: false, suppressedBy: 'below_threshold' })

        const stalledAfterCancel = decideStuckIntervention(
            baseInput({
                surface: 'setup_passkey',
                passkeyStepState: 'ready',
                passkeyCancelCount: 1,
                activeDwellSincePasskeyCancelMs: PASSKEY_STALL_AFTER_CANCEL_MS,
            })
        )
        expect(stalledAfterCancel.show).toBe(true)
        if (stalledAfterCancel.show) expect(stalledAfterCancel.reason).toBe('passkey_stall_after_cancel')
    })

    it('keeps the home_wave cameo quiet during the 24h quiet period that real help sets on dismiss or action', () => {
        const quiet = decideStuckIntervention(
            baseInput({
                surface: 'home_wave',
                activeIdleMs: HOME_IDLE_WAVE_MS,
                memory: { ...createDefaultStuckMemory(), globalQuietUntil: NOW + GLOBAL_QUIET_COOLDOWN_MS },
            })
        )
        expect(quiet).toEqual({ show: false, suppressedBy: 'cooldown_active' })

        const afterQuiet = decideStuckIntervention(
            baseInput({
                surface: 'home_wave',
                activeIdleMs: HOME_IDLE_WAVE_MS,
                memory: { ...createDefaultStuckMemory(), globalQuietUntil: NOW - 1 },
            })
        )
        expect(afterQuiet).toMatchObject({ show: true, surface: 'home_wave', mode: 'whimsy' })
    })

    it('keeps home_wave session cap separate from stuck-help session cap and triggers home_funded identically in both arms on session friction', () => {
        // After a whimsy wave earlier in the session, real payment failure help STILL shows!
        const helpAfterWave = decideStuckIntervention(
            baseInput({
                surface: 'active_issue',
                sessionWhimsyShown: true,
                sessionNudgeShown: false,
                errorRetryCount: 2,
            })
        )
        expect(helpAfterWave.show).toBe(true)

        // No session friction -> home_funded does not fire.
        const noFriction = decideStuckIntervention(
            baseInput({
                surface: 'home_funded',
                balanceUsd: 50,
                hasSpent: false,
                activeIdleMs: 5_000,
                hadSessionFriction: false,
            })
        )
        expect(noFriction).toEqual({ show: false, suppressedBy: 'below_threshold' })

        // Session friction fires home_funded in treatment AND eligibleInControl in control.
        const freshFriction = decideStuckIntervention(
            baseInput({
                surface: 'home_funded',
                balanceUsd: 50,
                hasSpent: false,
                activeIdleMs: 5_000,
                hadSessionFriction: true,
            })
        )
        expect(freshFriction.show).toBe(true)
        if (freshFriction.show) expect(freshFriction.surface).toBe('home_funded')

        const controlParity = decideStuckIntervention(
            baseInput({
                uiEnabled: false,
                surface: 'home_funded',
                balanceUsd: 50,
                hasSpent: false,
                activeIdleMs: 5_000,
                hadSessionFriction: true,
            })
        )
        expect(controlParity).toEqual({
            show: false,
            suppressedBy: 'flag_off',
            eligibleInControl: { surface: 'home_funded', mode: 'stuck', reason: 'funded_no_spend' },
        })
    })
})

describe('decideStuckIntervention property invariants', () => {
    const surfaceArb = fc.constantFrom<StuckSurface | null>(
        'add_money',
        'verify_loop',
        'setup_passkey',
        'home_funded',
        'home_wave',
        'active_issue',
        null
    )
    const demoArb = fc.constantFrom<StuckSurface | null>(
        'add_money',
        'verify_loop',
        'setup_passkey',
        'home_funded',
        'home_wave',
        'active_issue',
        null
    )

    it('never renders UI when uiEnabled is false and demo is absent (or on prod domain)', () => {
        fc.assert(
            fc.property(
                surfaceArb,
                demoArb,
                fc.boolean(),
                fc.boolean(),
                fc.integer({ min: 0, max: 180_000 }),
                fc.integer({ min: 0, max: 180_000 }),
                (surface, demoSurface, isProdDomain, moneyFailed, activeDwellMs, activeIdleMs) => {
                    const effectiveDemo = isProdDomain ? demoSurface : null
                    const res = decideStuckIntervention(
                        baseInput({
                            surface,
                            uiEnabled: false,
                            isProdDomain,
                            demoSurface: effectiveDemo,
                            activeDwellMs,
                            activeIdleMs,
                            flags: { ...baseInput().flags, moneyFailed },
                        })
                    )
                    expect(res.show).toBe(false)
                }
            )
        )
    })

    it('never shows with zero friction and under dwell/idle thresholds on any surface', () => {
        fc.assert(
            fc.property(
                surfaceArb,
                fc.integer({ min: 0, max: DEPOSIT_DETAILS_DWELL_MS - 1 }),
                fc.integer({ min: 0, max: HOME_IDLE_WAVE_MS - 1 }),
                fc.boolean(),
                (surface, activeDwellMs, activeIdleMs, hasSpent) => {
                    const res = decideStuckIntervention(
                        baseInput({
                            surface,
                            activeDwellMs,
                            activeIdleMs,
                            hasSpent,
                            balanceUsd: 50,
                            passkeyStepState: 'ready',
                            passkeyCancelCount: 0,
                            localVerifyAttempts: 0,
                            corridorSwitchCount: 0,
                            errorRetryCount: 0,
                            memory: createDefaultStuckMemory(),
                        })
                    )
                    expect(res.show).toBe(false)
                }
            )
        )
    })

    it('never shows when any safety guard, session cap, or lifetime dismiss cap is active', () => {
        fc.assert(
            fc.property(
                surfaceArb,
                demoArb,
                fc.constantFrom('overlay', 'keyboard', 'busy', 'session_cap', 'lifetime_cap'),
                (surface, demoSurface, blocker) => {
                    const isHardGuard = blocker === 'overlay' || blocker === 'keyboard' || blocker === 'busy'
                    const res = decideStuckIntervention(
                        baseInput({
                            surface,
                            demoSurface: isHardGuard ? demoSurface : null,
                            hasOverlayOpen: blocker === 'overlay',
                            isKeyboardOpen: blocker === 'keyboard',
                            isFlowBusy: blocker === 'busy',
                            sessionNudgeShown: blocker === 'session_cap',
                            sessionWhimsyShown: blocker === 'session_cap',
                            memory: {
                                ...createDefaultStuckMemory(),
                                lifetimeDismissCount: blocker === 'lifetime_cap' ? LIFETIME_DISMISS_CAP : 0,
                            },
                        })
                    )
                    expect(res.show).toBe(false)
                }
            )
        )
    })

    it('keeps home_wave showing when whimsyLatched is true after activity resets activeIdleMs, unless a guard or dismiss fires', () => {
        const latched = decideStuckIntervention(
            baseInput({
                surface: 'home_wave',
                activeIdleMs: 0,
                whimsyLatched: true,
            })
        )
        expect(latched).toMatchObject({ show: true, surface: 'home_wave', mode: 'whimsy', reason: 'home_idle_wave' })

        const withOverlay = decideStuckIntervention(
            baseInput({
                surface: 'home_wave',
                activeIdleMs: 0,
                whimsyLatched: true,
                hasOverlayOpen: true,
            })
        )
        expect(withOverlay).toEqual({ show: false, suppressedBy: 'overlay_open' })

        const dismissed = decideStuckIntervention(
            baseInput({
                surface: 'home_wave',
                activeIdleMs: 0,
                whimsyLatched: true,
                dismissedThisVisit: true,
            })
        )
        expect(dismissed).toEqual({ show: false, suppressedBy: 'dismissed_this_visit' })
    })
})

describe('routeJourney segment-safe mapping', () => {
    it('routes bank deposit rails cleanly while excluding pickers, crypto, Pix, and unrelated /card-* siblings', () => {
        expect(isBankDepositPath('/add-money/argentina/manteca')).toBe(true)
        expect(isBankDepositPath('/add-money/germany/bank')).toBe(true)
        expect(isBankDepositPath('/add-money/brazil/manteca')).toBe(false)
        expect(isBankDepositPath('/add-money/crypto')).toBe(false)
        expect(isBankDepositPath('/add-money')).toBe(false)

        expect(canonicalStuckRoute('/add-money', 'germany', 'bank')).toBe('/add-money/germany/bank')
        expect(canonicalStuckRoute('/add-money', 'argentina', 'manteca')).toBe('/add-money/argentina/manteca')
        expect(isNonBankDepositRailPath('/add-money/crypto')).toBe(true)
        expect(isNonBankDepositRailPath('/add-money/pix')).toBe(true)

        expect(surfaceForPath('/card', true)).toBe('active_issue')
        expect(surfaceForPath('/card-payment', true)).toBeNull()
        expect(surfaceForPath('/card-recovery', true)).toBeNull()
        expect(surfaceForPath('/card/pin', true)).toBeNull()
        expect(surfaceForPath('/support', false)).toBeNull()
        expect(surfaceForPath('/home', true)).toBe('home_wave')
        expect(surfaceForPath('/home', false)).toBe('home_funded')

        expect(journeyForPath('/pay-request')).toBe('other')
        expect(journeyForPath('/pay/foo')).toBe('send')
        expect(journeyForPath('/send')).toBe('send')
        expect(journeyForPath('/settings/verification')).toBe('account_setup')
        expect(journeyForPath('/profile/accounts/additional')).toBe('account_setup')
        expect(parseDemoSurface('?stuck_demo=home_wave', true)).toBe('home_wave')
        expect(parseDemoSurface('?stuck_demo=home_wave', false)).toBeNull()
    })

    // es-AR users also hold USD and EUR accounts: only the ARS corridor talks about alias and CVU.
    it('marks only the ARS Manteca corridor as ARS, web path or native query form', () => {
        expect(isArsDepositPath('/add-money/argentina/manteca')).toBe(true)
        expect(isArsDepositPath('/add-money?country=argentina&view=manteca')).toBe(true)
        expect(isArsDepositPath('/add-money/argentina/bank')).toBe(false)
        expect(isArsDepositPath('/add-money/united-states/bank')).toBe(false)
        expect(isArsDepositPath('/add-money/germany/bank')).toBe(false)
        expect(isArsDepositPath('/add-money/mexico/manteca')).toBe(false)
    })
})

describe('verify_id_closed (rules v2, R1)', () => {
    const verify = (overrides: Partial<StuckDecisionInput>) =>
        decideStuckIntervention(
            baseInput({ surface: 'verify_loop', isDepositDetailsStep: false, activeDwellMs: 0, ...overrides })
        )

    it('fires on 2 closes, or on 1 close and 25 s of visible dwell after it; never on 1 close alone', () => {
        expect(verify({ idCaptureClosedCount: 1 })).toEqual({ show: false, suppressedBy: 'below_threshold' })
        expect(
            verify({ idCaptureClosedCount: 1, activeDwellSinceIdCloseMs: ID_CAPTURE_STALL_AFTER_CLOSE_MS - 1 })
        ).toEqual({
            show: false,
            suppressedBy: 'below_threshold',
        })
        expect(verify({ idCaptureClosedCount: 1, activeDwellSinceIdCloseMs: ID_CAPTURE_STALL_AFTER_CLOSE_MS })).toEqual(
            expect.objectContaining({ show: true, surface: 'verify_loop', reason: 'verify_id_stall_after_close' })
        )
        expect(verify({ idCaptureClosedCount: 2 })).toEqual(
            expect.objectContaining({ show: true, surface: 'verify_loop', reason: 'verify_id_repeat_close' })
        )
    })

    it('matches exactly when 2+ closes, or 1+ close with the stall, if no field loop comes first (property)', () => {
        fc.assert(
            fc.property(
                fc.integer({ min: 0, max: 5 }),
                fc.integer({ min: 0, max: 120_000 }),
                fc.integer({ min: 0, max: 2 }),
                (closes, sinceClose, fieldAttempts) => {
                    const decision = verify({
                        idCaptureClosedCount: closes,
                        activeDwellSinceIdCloseMs: sinceClose,
                        localVerifyAttempts: fieldAttempts,
                    })
                    const expected =
                        closes >= 2
                            ? 'verify_id_repeat_close'
                            : closes >= 1 && sinceClose >= ID_CAPTURE_STALL_AFTER_CLOSE_MS
                              ? 'verify_id_stall_after_close'
                              : null
                    if (expected) expect(decision).toEqual(expect.objectContaining({ show: true, reason: expected }))
                    else expect(decision.show).toBe(false)
                }
            )
        )
    })

    it('never fires on another surface', () => {
        fc.assert(
            fc.property(fc.constantFrom('add_money', 'home_funded', 'active_issue' as const), (surface) => {
                const decision = decideStuckIntervention(
                    baseInput({
                        surface,
                        isDepositDetailsStep: false,
                        activeDwellMs: 0,
                        idCaptureClosedCount: 5,
                        activeDwellSinceIdCloseMs: 120_000,
                    })
                )
                if (decision.show) expect(decision.reason).not.toMatch(/^verify_id/)
            })
        )
    })
})

describe('rail class (rules v2, R7)', () => {
    it('labels the deposit route class, never the country', () => {
        expect(railClassForPath('/add-money/germany/bank')).toBe('bank')
        expect(railClassForPath('/add-money?country=germany&view=bank')).toBe('bank')
        expect(railClassForPath('/add-money/argentina/manteca')).toBe('manteca')
        expect(railClassForPath('/add-money/brazil/manteca')).toBe('pix')
        expect(railClassForPath('/add-money/pix')).toBe('pix')
        expect(railClassForPath('/add-money/crypto')).toBe('crypto')
        expect(railClassForPath('/add-money/austria')).toBeNull()
        expect(railClassForPath('/verify')).toBeNull()
    })
})

describe('add-money pickers (rules v2, R3)', () => {
    it('are an add_money surface for users who have not paid, with no rule', () => {
        for (const path of ['/add-money', '/add-money/options', '/add-money/austria', '/add-money?country=austria']) {
            expect(isAddMoneyPickerPath(path)).toBe(true)
        }
        for (const path of ['/add-money/crypto', '/add-money/pix', '/add-money/germany/bank', '/home']) {
            expect(isAddMoneyPickerPath(path)).toBe(false)
        }
        expect(surfaceForPath('/add-money/austria', false)).toBe('add_money')
        expect(surfaceForPath('/add-money/austria', true)).toBeNull()
        expect(
            decideStuckIntervention(
                baseInput({ surface: 'add_money', isDepositDetailsStep: false, activeDwellMs: 600_000 })
            )
        ).toEqual({ show: false, suppressedBy: 'below_threshold' })
    })
})

describe('per-surface off switch', () => {
    it('acts as flag off for a listed surface only, and still reports the match', () => {
        const off = decideStuckIntervention(baseInput({ disabledSurfaces: ['add_money'] }))
        expect(off).toEqual({
            show: false,
            eligibleInControl: { surface: 'add_money', mode: 'stuck', reason: 'deposit_dwell' },
            suppressedBy: 'surface_off',
        })
        expect(decideStuckIntervention(baseInput({ disabledSurfaces: ['verify_loop'] }))).toEqual(
            expect.objectContaining({ show: true, surface: 'add_money' })
        )
    })

    it('never shows a listed surface, whatever the state (property)', () => {
        fc.assert(
            fc.property(
                fc.constantFrom('add_money', 'verify_loop', 'home_funded', 'active_issue' as const),
                fc.integer({ min: 0, max: 120_000 }),
                fc.integer({ min: 0, max: 5 }),
                (surface, ms, n) => {
                    const input = baseInput({
                        surface,
                        activeDwellMs: ms,
                        activeIdleMs: ms,
                        localVerifyAttempts: n,
                        errorRetryCount: n,
                        balanceUsd: 50,
                        hadSessionFriction: true,
                        disabledSurfaces: ['add_money', 'verify_loop', 'home_funded', 'home_wave', 'active_issue'],
                    })
                    const decision = decideStuckIntervention(input)
                    expect(decision.show).toBe(false)
                    const open = decideStuckIntervention({ ...input, disabledSurfaces: [] })
                    if (open.show) expect(decision).toEqual(expect.objectContaining({ suppressedBy: 'surface_off' }))
                }
            )
        )
    })

    it('parses the flag payload, as an object or a JSON string; anything else turns nothing off', () => {
        expect(parseDisabledSurfaces({ disabledSurfaces: ['add_money', 'nope', 'home_wave'] })).toEqual([
            'add_money',
            'home_wave',
        ])
        expect(parseDisabledSurfaces('{"disabledSurfaces":["verify_loop"]}')).toEqual(['verify_loop'])
        for (const payload of [undefined, null, '', 'not json', 42, { disabledSurfaces: 'add_money' }, []]) {
            expect(parseDisabledSurfaces(payload)).toEqual([])
        }
    })
})
