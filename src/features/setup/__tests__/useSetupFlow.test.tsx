jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { act, renderHook } from '@testing-library/react'
import { NuqsTestingAdapter, type OnUrlUpdateFunction } from 'nuqs/adapters/testing'
import { useState, type ReactNode } from 'react'
import { SETUP_DEFAULT_SCREEN, postRegistrationScreen, useSetupFlow } from '@/hooks/useSetupFlow'
import { SetupFlowProvider, useSetupFlowContext } from '../SetupFlowContext'
import { setupScreenIds, setupSteps } from '@/components/Setup/Setup.consts'
import { filterSetupStepsForCountry, filterSetupStepsForInvite } from '../filterSetupSteps'

// native detection is mocked so the history-mode contract below can flip it
let mockIsNativeBridge = false
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isNativeBridge: () => mockIsNativeBridge,
}))

// The setup cursor is a named screen id in the URL driven by the shared
// stepper (TASK-21460) — these pin the contracts that replaced the redux
// numeric index: no silent clamps (TASK-21404), named ids never indexes,
// and the point of no return after a no-back step renders.

const STEPS = setupSteps.filter((s) =>
    [
        'landing',
        'welcome',
        'residence',
        'signup',
        'passkey',
        'notification-email',
        'notification-permission',
        'advantage-control',
    ].includes(s.screenId)
)

const wrapperFor = (searchParams: Record<string, string>) =>
    function Wrapper({ children }: { children: ReactNode }) {
        return (
            <NuqsTestingAdapter searchParams={searchParams}>
                <SetupFlowProvider masterScreenIds={setupScreenIds}>{children}</SetupFlowProvider>
            </NuqsTestingAdapter>
        )
    }

const renderFlow = (searchParams: Record<string, string> = {}) =>
    renderHook(
        () => {
            const context = useSetupFlowContext()
            const flow = useSetupFlow()
            return { context, flow }
        },
        { wrapper: wrapperFor(searchParams) }
    )

const seedSteps = async (
    result: { current: { context: { setSteps: (s: typeof setupSteps) => void } } },
    steps: typeof setupSteps = STEPS
) => {
    await act(async () => {
        result.current.context.setSteps(steps)
    })
}

describe('useSetupFlow (URL stepper)', () => {
    it.each([
        ['PT', ['advantage-fees', 'advantage-card']],
        ['IN', ['advantage-fees']],
        ['JP', ['advantage-card']],
        ['RU', []],
    ])('walks the sell screens offered between Welcome and residence for %s', async (country, features) => {
        const { result } = renderFlow({ screen: 'landing' })
        const restrictions = {
            full: new Set(['RU']),
            bankingOnly: new Set(['JP']),
            cardOnly: new Set(['IN']),
            refusedIdIssuers: new Set<string>(),
            bankingNewCustomersOnly: new Set<string>(),
        }
        await seedSteps(result, filterSetupStepsForCountry(setupSteps, restrictions, country as string))
        for (const expected of features) {
            await act(async () => {
                await result.current.flow.handleNext()
            })
            expect(result.current.flow.step?.screenId).toBe(expected)
        }
        await act(async () => {
            await result.current.flow.handleNext()
        })
        expect(result.current.flow.step?.screenId).toBe('residence')
        for (const expected of [...features].reverse()) {
            await act(async () => result.current.flow.handleBack())
            expect(result.current.flow.step?.screenId).toBe(expected)
        }
        await act(async () => result.current.flow.handleBack())
        expect(result.current.flow.step?.screenId).toBe('landing')
    })

    it('uses the registry-derived master order until runtime-filtered steps arrive', () => {
        const { result } = renderFlow({ screen: 'signup' })

        expect(result.current.context.steps).toEqual([])
        expect(result.current.flow.currentIndex).toBe(setupScreenIds.indexOf('signup'))
        expect(result.current.flow.step).toBeUndefined()
    })

    it('reads a named screen id from the URL — never an index', async () => {
        const { result } = renderFlow({ screen: 'signup' })
        await seedSteps(result)
        expect(result.current.flow.step?.screenId).toBe('signup')
        expect(result.current.flow.currentIndex).toBe(2)
    })

    it('an unknown screen id falls back to the first step instead of a dead screen', async () => {
        const { result } = renderFlow({ screen: '4' })
        await seedSteps(result)
        expect(result.current.flow.step?.screenId).toBe('landing')
    })

    it('handleNext walks the filtered list and reports the end explicitly — no clamp loop (TASK-21404)', async () => {
        const { result } = renderFlow({ screen: 'notification-permission' })
        await seedSteps(result)
        await act(async () => {
            await result.current.flow.handleNext()
        })
        expect(result.current.flow.step?.screenId).toBe('advantage-control')
        expect(result.current.flow.isLastStep).toBe(true)
        // at the end, next is a no-op rather than a silent re-render of the same index
        await act(async () => {
            await result.current.flow.handleNext()
        })
        expect(result.current.flow.step?.screenId).toBe('advantage-control')
    })

    it('handleNext(screenId) jumps to a named screen', async () => {
        const { result } = renderFlow({ screen: 'landing' })
        await seedSteps(result)
        await act(async () => {
            await result.current.flow.handleNext(undefined, 'residence')
        })
        expect(result.current.flow.step?.screenId).toBe('residence')
        expect(result.current.context.direction).toBe(1)
    })

    it('a failing validation callback stays on the step', async () => {
        const { result } = renderFlow({ screen: 'signup' })
        await seedSteps(result)
        await act(async () => {
            await result.current.flow.handleNext(async () => false)
        })
        expect(result.current.flow.step?.screenId).toBe('signup')
    })

    it('handleBack walks backward and sets the back direction', async () => {
        const { result } = renderFlow({ screen: 'signup' })
        await seedSteps(result)
        await act(async () => {
            result.current.flow.handleBack()
        })
        expect(result.current.flow.step?.screenId).toBe('residence')
        expect(result.current.context.direction).toBe(-1)
    })

    it('point of no return: once the page arms the lock for a VISIBLE no-back step, earlier screens bounce back', async () => {
        const { result } = renderFlow({ screen: 'advantage-control' })
        await seedSteps(result)
        expect(result.current.flow.step?.screenId).toBe('advantage-control')
        // the page arms the lock only when stepRendered confirms visibility
        await act(async () => {
            result.current.context.setNoBackLockScreenId('advantage-control')
        })
        // a backward URL move (browser back / hand edit) may not re-enter the forms
        await act(async () => {
            await result.current.flow.setScreenId('signup')
        })
        expect(result.current.flow.step?.screenId).toBe('advantage-control')
    })

    it('walks post-registration screens backward to Email without reopening account creation', async () => {
        const { result } = renderFlow({ screen: 'advantage-control' })
        await seedSteps(result, setupSteps)
        await act(async () => {
            result.current.context.setNoBackLockScreenId(postRegistrationScreen(setupScreenIds))
        })
        for (const expected of ['notification-permission', 'notification-email']) {
            await act(async () => {
                result.current.flow.handleBack()
            })
            expect(result.current.flow.step?.screenId).toBe(expected)
        }
        // the account exists: neither Back nor a URL move may reopen the username step
        await act(async () => {
            result.current.flow.handleBack()
        })
        expect(result.current.flow.step?.screenId).toBe('notification-email')
        for (const target of ['signup', 'landing'] as const) {
            await act(async () => {
                result.current.flow.setScreenId(target)
            })
            expect(result.current.flow.step?.screenId).toBe('notification-email')
        }
    })

    it.each([
        ['Email without an invite', false, 'PT', 'notification-email'],
        ['Email when the signup has an invite', true, 'PT', 'notification-email'],
        ['Email when nothing else is offered', true, 'RU', 'notification-email'],
    ])('locks the way back at %s', (_label, hasInvite, country, expected) => {
        const restrictions = {
            full: new Set(['RU']),
            bankingOnly: new Set(['JP']),
            cardOnly: new Set(['IN']),
            refusedIdIssuers: new Set<string>(),
            bankingNewCustomersOnly: new Set<string>(),
        }
        const steps = filterSetupStepsForInvite(
            filterSetupStepsForCountry(setupSteps, restrictions, country),
            hasInvite
        )
        expect(postRegistrationScreen(steps.map((step) => step.screenId))).toBe(expected)
    })

    it('an accepted inviter cannot be reopened by Back, a URL move or a history pop', async () => {
        let navigate!: (screen: string) => void
        function Wrapper({ children }: { children: ReactNode }) {
            const [screen, setScreen] = useState('notification-email')
            navigate = setScreen
            return (
                <NuqsTestingAdapter hasMemory searchParams={{ screen }}>
                    <SetupFlowProvider masterScreenIds={setupScreenIds}>{children}</SetupFlowProvider>
                </NuqsTestingAdapter>
            )
        }
        const rendered: (string | undefined)[] = []
        const { result } = renderHook(
            () => {
                const context = useSetupFlowContext()
                const flow = useSetupFlow()
                rendered.push(flow.step?.screenId)
                return { context, flow }
            },
            { wrapper: Wrapper }
        )
        // As the page does: the lock sits on the first screen after registration.
        const armLock = async (steps: typeof setupSteps) => {
            await seedSteps(result, steps)
            await act(async () => {
                result.current.context.setNoBackLockScreenId(postRegistrationScreen(steps.map((s) => s.screenId)))
            })
        }
        await armLock(setupSteps)
        expect(result.current.flow.step?.screenId).toBe('notification-email')

        // The layout drops the step once the inviter is accepted.
        await armLock(filterSetupStepsForInvite(setupSteps, true))
        expect(result.current.flow.step?.screenId).toBe('notification-email')
        await act(async () => result.current.flow.handleBack())
        expect(result.current.flow.step?.screenId).toBe('notification-email')
        await act(async () => {
            result.current.flow.setScreenId('invite')
        })
        expect(result.current.flow.step?.screenId).toBe('notification-email')
        // The browser still holds ?screen=invite: popping to it lands on the lock, and the
        // first screen is never shown on the way.
        rendered.length = 0
        await act(async () => {
            navigate('invite')
        })
        expect(result.current.flow.step?.screenId).toBe('notification-email')
        expect(rendered).not.toContain('landing')
    })

    it('derives backward and forward arrival direction for external URL changes', async () => {
        let navigate!: (screen: string) => void
        function Wrapper({ children }: { children: ReactNode }) {
            const [screen, setScreen] = useState('advantage-card')
            navigate = setScreen
            return (
                <NuqsTestingAdapter hasMemory searchParams={{ screen }}>
                    <SetupFlowProvider masterScreenIds={setupScreenIds}>{children}</SetupFlowProvider>
                </NuqsTestingAdapter>
            )
        }
        const { result } = renderHook(
            () => {
                const context = useSetupFlowContext()
                return { context, flow: useSetupFlow() }
            },
            { wrapper: Wrapper }
        )
        await seedSteps(result, setupSteps)
        await act(async () => {
            navigate('advantage-fees')
        })
        expect(result.current.flow.step?.screenId).toBe('advantage-fees')
        expect(result.current.flow.direction).toBe(-1)
        expect(result.current.context.direction).toBe(-1)
        await act(async () => {
            navigate('advantage-card')
        })
        expect(result.current.flow.direction).toBe(1)
    })

    it('a STALE terminal URL never locks: with no rendered lock, entry resolution can replace it (Chip round 2)', async () => {
        // fresh logged-out session lands on /setup?screen=advantage-control
        // (a copied/reloaded stale URL) — the page is still on its loading
        // screen, so no lock is armed and the entry resolver moves freely
        const { result } = renderFlow({ screen: 'advantage-control' })
        await seedSteps(result)
        expect(result.current.flow.step?.screenId).toBe('advantage-control')
        await act(async () => {
            await result.current.flow.setScreenId('signup')
        })
        expect(result.current.flow.step?.screenId).toBe('signup')
    })

    /*
     * The cursor a clean /setup URL means must be a screen the runtime filter
     * keeps. It must not move with the filtered list or resolve to a screen
     * absent from the active flow.
     */
    it('the default cursor survives every runtime filter the layout applies', () => {
        for (const list of [setupSteps, STEPS]) {
            expect(list.some((s) => s.screenId === SETUP_DEFAULT_SCREEN)).toBe(true)
        }
    })

    it('a clean URL resolves to a step the filtered list actually has', async () => {
        const { result } = renderFlow()
        await seedSteps(result, STEPS)
        expect(result.current.flow.step?.screenId).toBe(SETUP_DEFAULT_SCREEN)
        expect(result.current.flow.currentIndex).toBeGreaterThanOrEqual(0)
    })

    it('the retired inviter-input screen resolves to the default, never to no step', async () => {
        expect(setupScreenIds).not.toContain('welcome')
        const { result } = renderFlow({ screen: 'welcome' })
        await seedSteps(result)
        expect(result.current.flow.step).toBeDefined()
        expect(result.current.flow.step?.screenId).toBe(SETUP_DEFAULT_SCREEN)
    })

    it('creates the account on Passkey after sell screens, residence, plan, Claim and Invite', () => {
        expect(postRegistrationScreen(setupScreenIds)).toBe('notification-email')
        expect(setupScreenIds).toEqual([
            'landing',
            'advantage-fees',
            'advantage-card',
            'residence',
            'payment-plan',
            'signup',
            'invite',
            'passkey',
            'notification-email',
            'notification-permission',
            'advantage-control',
        ])
    })

    it('resetSetupFlow disarms the lock (start-fresh on the existing-session interstitial)', async () => {
        const { result } = renderFlow({ screen: 'advantage-control' })
        await seedSteps(result)
        await act(async () => {
            result.current.context.setNoBackLockScreenId('advantage-control')
        })
        await act(async () => {
            result.current.context.resetSetupFlow()
        })
        await act(async () => {
            await result.current.flow.setScreenId('signup')
        })
        expect(result.current.flow.step?.screenId).toBe('signup')
    })
})

// Native hardware Back is consumed by useSetupBackHandler (it calls handleBack
// directly), so setup transitions must NOT mint WebView history entries there:
// pushed entries are never consumed during the flow, and Back after completing
// setup would pop through stale /setup screens back into onboarding — the
// contract the deleted useSetupStepUrlSync mirror kept via replaceState (Chip
// review, PR #2949). The browser keeps push so web Back walks the steps.
describe('useSetupFlow — history mode per platform', () => {
    // rateLimitFactor 0: handleNext fire-and-forgets the URL write (void
    // goTo), so without it the assertion can outrun nuqs's throttle queue on
    // a slow runner (this exact pair passed locally and failed in CI)
    const renderWithUrlSpy = (onUrlUpdate: OnUrlUpdateFunction, onFinish?: () => Promise<void>) =>
        renderHook(
            () => {
                const context = useSetupFlowContext()
                const flow = useSetupFlow()
                return { context, flow }
            },
            {
                wrapper: ({ children }: { children: ReactNode }) => (
                    <NuqsTestingAdapter
                        searchParams={{ screen: 'signup' }}
                        onUrlUpdate={onUrlUpdate}
                        rateLimitFactor={0}
                    >
                        <SetupFlowProvider masterScreenIds={setupScreenIds} onFinish={onFinish}>
                            {children}
                        </SetupFlowProvider>
                    </NuqsTestingAdapter>
                ),
            }
        )

    afterEach(() => {
        mockIsNativeBridge = false
    })

    // Smoke review 30 Nov (TASK-25133): a pushed screen kept the close's Exit (router.back) inside /verify.
    it('web, a host outside /setup (the /verify setup step): transitions replace, so Exit leaves the host', async () => {
        mockIsNativeBridge = false
        const onUrlUpdate = jest.fn()
        const { result } = renderWithUrlSpy(onUrlUpdate, async () => {})
        await seedSteps(result)
        await act(async () => {
            await result.current.flow.handleNext()
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
        const update = onUrlUpdate.mock.calls.at(-1)?.[0]
        expect(update?.searchParams.get('screen')).toBe('passkey')
        expect(update?.options.history).toBe('replace')
    })

    it('web: transitions push, so browser Back walks the steps', async () => {
        mockIsNativeBridge = false
        const onUrlUpdate = jest.fn()
        const { result } = renderWithUrlSpy(onUrlUpdate)
        await seedSteps(result)
        await act(async () => {
            await result.current.flow.handleNext()
            // one macrotask: let the (fire-and-forget) URL write flush
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
        const update = onUrlUpdate.mock.calls.at(-1)?.[0]
        expect(update?.searchParams.get('screen')).toBe('passkey')
        expect(update?.options.history).toBe('push')
    })

    it('native: transitions replace — hardware Back is handled in-app, entries must not pile up', async () => {
        mockIsNativeBridge = true
        const onUrlUpdate = jest.fn()
        const { result } = renderWithUrlSpy(onUrlUpdate)
        await seedSteps(result)
        await act(async () => {
            await result.current.flow.handleNext()
            // one macrotask: let the (fire-and-forget) URL write flush
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
        const update = onUrlUpdate.mock.calls.at(-1)?.[0]
        expect(update?.searchParams.get('screen')).toBe('passkey')
        expect(update?.options.history).toBe('replace')
    })
})

it('keeps every cursor on Passkey during registration, then yields to the permanent Email lock', async () => {
    const { result } = renderFlow({ screen: 'passkey' })
    await seedSteps(result, setupSteps)
    await act(async () => result.current.context.setRegistrationInProgress(true))
    await act(async () => result.current.flow.handleBack())
    expect(result.current.flow.step?.screenId).toBe('passkey')
    for (const target of ['landing', 'signup', 'invite', 'notification-email', 'advantage-control'] as const) {
        await act(async () => result.current.flow.setScreenId(target))
        expect(result.current.flow.step?.screenId).toBe('passkey')
    }
    await act(async () => {
        result.current.context.setNoBackLockScreenId('notification-email')
        result.current.context.setRegistrationInProgress(false)
    })
    await act(async () => result.current.flow.setScreenId('notification-email'))
    expect(result.current.flow.step?.screenId).toBe('notification-email')
    await act(async () => result.current.flow.handleBack())
    expect(result.current.flow.step?.screenId).toBe('notification-email')
})

it('releases the temporary Passkey guard after a failed attempt so Back works again', async () => {
    const { result } = renderFlow({ screen: 'passkey' })
    await seedSteps(result, setupSteps)
    await act(async () => result.current.context.setRegistrationInProgress(true))
    await act(async () => result.current.context.setRegistrationInProgress(false))
    await act(async () => result.current.flow.handleBack())
    expect(result.current.flow.step?.screenId).toBe('invite')
})
