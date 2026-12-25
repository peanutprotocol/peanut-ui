/** @jest-environment jsdom */
/*
 * 04 Invite: component checks from contract P2 (mono _temp/signup-redesign/r2/r9/build/contract/P2.md § 10).
 * The screen renders inside the real SetupShell (its Continue and Skip live in the shell footer), on a real
 * SetupFlowProvider; useSetupFlow is a stub so Continue's spinner (isLoading) can be driven. The debounce is the
 * screen's own: fake timers, never a mocked useDebounce. Copy comes from the catalogs by key.
 * Ported from Views/__tests__/Invite.test.tsx and Invite.preaccount.acceptance.test.tsx.
 */
import { act, fireEvent, screen, within } from '@testing-library/react'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { setupScreenIds } from '@/components/Setup/Setup.consts'
import { InviteScreen } from '@/components/Setup/redesign/Invite/InviteScreen'
import { SetupFlowProvider, useSetupFlowContext } from '@/features/setup/SetupFlowContext'
import { EInviteType } from '@/services/services.types'
import { disableDemoMode, isDemoMode } from '@/utils/demo'
import { readInviteCode, stashAcquisitionInvite, stashInvite } from '@/utils/invite-stash'
import { CLIPBOARD_URL_SEEN_KEY, clipboardHandoffString } from '@/utils/deferred-link'
import { settlePendingInviteAttribution } from '@/services/pending-invite-attribution'
import {
    controlsOf,
    eventsOf,
    loose,
    msg,
    rawMessage,
    renderInShell,
    setupState,
    type TestLocale,
} from '@/components/Setup/redesign/Landing/__tests__/redesign-harness'

// the money switch is on here; InvitesPage.test.tsx shows it off hiding a real surface, and
// kill-switches-store.test.ts covers off, missing and failed answers
let mockOfferLive = true
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    ...jest.requireActual('@/features/kill-switches/useKillSwitches'),
    useReferralOfferLive: () => mockOfferLive,
}))

const mockHandleNext = jest.fn(async () => {})
let mockIsLoading = false
const mockValidateInviter = jest.fn()
const mockAcceptInvite = jest.fn()
const mockFetchUser = jest.fn(async () => null)
const mockApiFetch = jest.fn()
const mockFlags: Record<string, boolean | undefined> = {}

jest.mock('@/hooks/useSetupFlow', () => ({
    ...jest.requireActual('@/hooks/useSetupFlow'),
    useSetupFlow: () => ({ handleNext: mockHandleNext, isLoading: mockIsLoading }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null, fetchUser: mockFetchUser }) }))
jest.mock('@/services/invites', () => ({
    invitesApi: {
        validateInviteCode: (...args: unknown[]) => mockValidateInviter(...args),
        acceptInvite: (...args: unknown[]) => mockAcceptInvite(...args),
    },
}))
jest.mock('@/services/invite-acquisition', () => ({
    settleAcceptedInviteAcquisition: () => ({ destination: '/home', pending: [] }),
}))
jest.mock('@/utils/api-fetch', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }))
jest.mock('@/utils/haptics', () => ({
    ...jest.requireActual('@/utils/haptics'),
    notifyHaptic: jest.fn(),
    impactHaptic: jest.fn(),
}))
// A flag PostHog has not answered takes the registered default, as the real client does.
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: {
        capture: jest.fn(),
        onFeatureFlags: jest.fn(() => () => {}),
        isFeatureEnabled: jest.fn(
            (key: string, options?: { defaultValue?: boolean }) => mockFlags[key] ?? options?.defaultValue ?? false
        ),
        featureFlags: { hasLoadedFlags: true },
    },
}))
let mockIOSNative = false
// the capacitor platform the hook reads to tell an ios paste stash from an android launch read
let mockCapacitorIOS = false
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isIOSNative: () => mockCapacitorIOS,
}))
// undefined keeps the config's value; one test turns the stop switch on
let mockOfferStopped: boolean | undefined
// undefined keeps the config's value (ios shows the money line, decision D7); one test turns it off
let mockIosShowsMoney: boolean | undefined
jest.mock('@/constants/referral-v3.consts', () => {
    const actual = jest.requireActual('@/constants/referral-v3.consts')
    return {
        ...actual,
        get REFERRAL_V3_OFFER_STOPPED() {
            return mockOfferStopped ?? actual.REFERRAL_V3_OFFER_STOPPED
        },
        get REFERRAL_V3_IOS_SHOWS_MONEY() {
            return mockIosShowsMoney ?? actual.REFERRAL_V3_IOS_SHOWS_MONEY
        },
    }
})
jest.mock('@/utils/native-platform', () => {
    const actual = jest.requireActual('@/utils/native-platform')
    return {
        ...actual,
        useNativePlatform: () => ({ ...actual.useNativePlatform(), isIOSNative: mockIOSNative }),
    }
})
jest.mock('@/components/Setup/components/SetupLanguageSwitcher', () => ({ SetupLanguageSwitcher: () => null }))
// the native clipboard: the metadata check says a url is there; the read is what the paste alert guards
const mockClipboardRead = jest.fn()
const mockClipboardWrite = jest.fn(async (_value: unknown) => {})
jest.mock('@/utils/clipboard-detect', () => ({
    clipboardHasStrings: async () => true,
    clipboardHasProbableWebUrl: async () => true,
}))
jest.mock('@capacitor/clipboard', () => ({
    Clipboard: { read: () => mockClipboardRead(), write: (value: unknown) => mockClipboardWrite(value) },
}))

const SUGGEST_PATH = '/users/username/suggest'
const FLAG = 'signup-rollout-inviter-suggestions'
const FOUND = { success: true, attributionResolved: true }
const NOT_FOUND = { success: false, notFound: true, attributionResolved: false }
const CAMPAIGN_ONLY = { success: true, attributionResolved: false }
const CHECK_FAILED = { success: false, attributionResolved: false }

const probe = {} as { context: ReturnType<typeof useSetupFlowContext> }

function Seed({ selection, residence, children }: { selection: string; residence: string; children: ReactNode }) {
    const context = useSetupFlowContext()
    const [ready, setReady] = useState(false)
    useLayoutEffect(() => {
        // Username (02) ran before Invite: the name is the person's own, no account yet.
        context.setUsername('newbie')
        context.setInviteSelection(selection)
        context.setResidenceCountry(residence)
        setReady(true)
        // seed once, as the earlier steps would have
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    probe.context = context
    return ready ? <>{children}</> : null
}

const renderInvite = ({ selection = '', residence = '', locale = 'en' as TestLocale } = {}) =>
    renderInShell('invite', <InviteScreen />, {
        locale,
        wrap: (node) => (
            <SetupFlowProvider masterScreenIds={setupScreenIds}>
                <Seed selection={selection} residence={residence}>
                    {node}
                </Seed>
            </SetupFlowProvider>
        ),
    })

const k = (key: string, values: Record<string, string | number> = {}, locale: TestLocale = 'en') =>
    msg(`setupRedesign.${key}`, values, locale)
const field = (locale: TestLocale = 'en') => screen.getByRole('textbox', { name: k('invite.fieldLabel', {}, locale) })
const footer = () => document.querySelector('[data-setup-footer]') as HTMLElement
/** The footer's pink primary: its name gains the spinner's text while loading, so it is found by place. */
const primary = () => within(footer()).getAllByRole('button')[0]
const skip = (locale: TestLocale = 'en') => within(footer()).getByRole('button', { name: k('common.skip', {}, locale) })
const chips = () => screen.queryAllByRole('button', { name: /^@/ })
const suggestCalls = () => mockApiFetch.mock.calls.filter(([path]) => path === SUGGEST_PATH)
const controls = () => controlsOf(posthog.capture as jest.Mock)
const validated = () => eventsOf(posthog.capture as jest.Mock, ANALYTICS_EVENTS.INVITE_CODE_VALIDATED)

const type = (value: string) => fireEvent.change(field(), { target: { value } })
const advance = async (ms: number) => {
    await act(async () => {
        jest.advanceTimersByTime(ms)
    })
    await act(async () => {})
    await act(async () => {})
}
/** Type and let the 750 ms debounce and the lookup settle. */
const typeAndSettle = async (value: string) => {
    type(value)
    await advance(750)
}
const tap = async (button: HTMLElement) => {
    await act(async () => {
        fireEvent.click(button)
    })
    await act(async () => {})
}
const deferred = <T,>() => {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((r) => (resolve = r))
    return { promise, resolve }
}
const suggestAnswer = (status: number, body: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    clone() {
        return this
    },
})
function headerOf(init: { headers?: unknown } | undefined, name: string): string | null {
    const headers = init?.headers
    if (!headers) return null
    if (typeof (headers as { get?: unknown }).get === 'function') return (headers as Headers).get(name)
    const entries = Array.isArray(headers) ? headers : Object.entries(headers as Record<string, string>)
    const match = (entries as [string, string][]).find(([key]) => key.toLowerCase() === name)
    return match ? match[1] : null
}

beforeEach(() => {
    jest.useFakeTimers()
    jest.clearAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    disableDemoMode()
    mockIsLoading = false
    mockIOSNative = false
    mockCapacitorIOS = false
    mockOfferLive = true
    mockOfferStopped = undefined
    mockIosShowsMoney = undefined
    for (const key of Object.keys(mockFlags)) delete mockFlags[key]
    // stands in for the api: it finds the friend's market by the residence answer sent (argentina, brazil)
    mockValidateInviter.mockImplementation(async (_code: string, country?: string) => ({
        ...FOUND,
        referralOfferEligible: country === 'AR' || country === 'BR',
    }))
    mockApiFetch.mockResolvedValue(suggestAnswer(200, { suggestions: [] }))
})
afterEach(() => {
    jest.clearAllTimers()
    jest.useRealTimers()
})

describe('04 Invite: checking', () => {
    it('P2-10 typing "ab" makes no lookup, shows no error and keeps Continue off', async () => {
        renderInvite()
        type('ab')
        await advance(2000)
        expect(mockValidateInviter).not.toHaveBeenCalled()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(primary()).toBeDisabled()
    })

    it('P2-11 the lookup waits for the 750 ms debounce: none at 749 ms, exactly one at 750 ms, with "alice"', async () => {
        renderInvite()
        type('alice')
        await advance(749)
        expect(mockValidateInviter).not.toHaveBeenCalled()
        expect(primary()).toBeDisabled()
        await advance(1)
        expect(mockValidateInviter).toHaveBeenCalledTimes(1)
        expect(mockValidateInviter).toHaveBeenCalledWith('alice', undefined)
        expect(primary()).toBeEnabled()
    })

    it('P2-12 "@Alice " is looked up as "alice"', async () => {
        renderInvite()
        await typeAndSettle('@Alice ')
        expect(mockValidateInviter.mock.calls).toEqual([['alice']])
    })

    it.each(['@Newbie', 'NEWBIE', 'newbie'])(
        'P2-13 the person’s own username (%s) says so, makes no lookup and keeps Continue off',
        async (value) => {
            renderInvite()
            await typeAndSettle(value)
            expect(screen.getByRole('alert')).toHaveTextContent(loose(k('invite.isSelf')))
            expect(mockValidateInviter).not.toHaveBeenCalled()
            expect(primary()).toBeDisabled()
        }
    )

    it('P2-14 an answer for an older value, arriving after a newer edit, changes nothing and sends no event', async () => {
        const older = deferred<typeof NOT_FOUND>()
        mockValidateInviter.mockImplementation((code: string) =>
            code === 'alice' ? older.promise : Promise.resolve(FOUND)
        )
        renderInvite()
        await typeAndSettle('alice')
        type('alicia')
        await act(async () => older.resolve(NOT_FOUND))
        await act(async () => {})
        expect(screen.queryByText(loose(k('invite.notFound')))).not.toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(validated()).toEqual([])
        await advance(750)
        expect(validated()).toEqual([{ valid: true, source: 'signup_optional_inviter' }])
        expect(setupState()).toBe('found')
    })

    it('P2-15 typing "demo" looks up "demo" and leaves demo mode off', async () => {
        renderInvite()
        await typeAndSettle('demo')
        expect(mockValidateInviter.mock.calls).toEqual([['demo']])
        expect(isDemoMode()).toBe(false)
    })
})

/** en values of `setup.signupStep.inviter*` and `setup.inviteStep.*` at origin/dev c985d250e (old Invite view). */
const DEV_INVITER_COPY = [
    'Username of the person who invited you',
    'Friend’s username',
    'We couldn’t find this user.',
    'That’s your own username.',
    'We couldn’t check this username. Try again.',
    'Continue',
    'Skip',
]

describe('04 Invite: states and copy', () => {
    it.each(['en', 'es-AR'] as const)(
        'v7 (%s): the field stays visible with "Enter their username so both of you get rewards." over it',
        (locale) => {
            renderInvite({ locale })
            expect(field(locale)).toBeVisible()
            const desc = loose(k('invite.desc', {}, locale))
            const lead = screen.getByText((_, el) => el?.tagName === 'P' && loose(el.textContent ?? '') === desc)
            expect(lead).toBeVisible()
            expect(loose(k('invite.desc'))).toBe('Enter their username so both of you get rewards.')
        }
    )

    it.each(['en', 'es-AR'] as const)(
        'P2-16 (%s) default: placeholder, empty help row, Continue off, Skip on, state default',
        (locale) => {
            renderInvite({ locale })
            expect(field(locale)).toHaveAttribute('placeholder', k('invite.placeholder', {}, locale))
            expect(field(locale)).toHaveValue('')
            expect(screen.queryByRole('alert')).not.toBeInTheDocument()
            expect(document.body.textContent).not.toContain(loose(k('invite.found', { name: '' }, locale)).trim())
            expect(primary()).toBeDisabled()
            expect(skip(locale)).toBeEnabled()
            expect(setupState()).toBe('default')
        }
    )

    it.each(['en', 'es-AR'] as const)(
        'P2-17 (%s) found: "Found @alice." with a no-break space before @, Continue on, friend card @alice, state found',
        async (locale) => {
            renderInvite({ locale })
            fireEvent.change(field(locale), { target: { value: 'alice' } })
            await advance(750)
            const line = k('invite.found', { name: 'alice' }, locale)
            expect(document.body.textContent).toContain(line)
            expect(line).toContain(' @alice')
            expect(primary()).toBeEnabled()
            expect(screen.getByTestId('setup-redesign-invite-friend-card')).toHaveTextContent('@alice')
            expect(setupState()).toBe('found')
        }
    )

    it('P2-18 not found: "We couldn’t find this user." as an alert, Continue off, no chips (flag off), state not-found', async () => {
        mockValidateInviter.mockResolvedValue(NOT_FOUND)
        renderInvite()
        await typeAndSettle('alice')
        expect(screen.getByRole('alert')).toHaveTextContent(loose(k('invite.notFound')))
        expect(primary()).toBeDisabled()
        expect(chips()).toEqual([])
        expect(setupState()).toBe('not-found')
    })

    it('P2-19 a campaign-only answer reads as not found and stores no selection and no stash', async () => {
        mockValidateInviter.mockResolvedValue(CAMPAIGN_ONLY)
        renderInvite()
        await typeAndSettle('alice')
        expect(screen.getByRole('alert')).toHaveTextContent(loose(k('invite.notFound')))
        expect(primary()).toBeDisabled()
        await tap(primary())
        expect(probe.context.inviteSelection).toBe('')
        expect(readInviteCode()).toBe('')
        expect(mockHandleNext).not.toHaveBeenCalled()
    })

    it.each(['en', 'es-AR'] as const)(
        'P2-20 (%s) a failed lookup says the check did not work, never "couldn’t find", state check-failed',
        async (locale) => {
            mockValidateInviter.mockResolvedValue(CHECK_FAILED)
            renderInvite({ locale })
            fireEvent.change(field(locale), { target: { value: 'alice' } })
            await advance(750)
            expect(screen.getByRole('alert')).toHaveTextContent(loose(k('invite.checkFailed', {}, locale)))
            expect(document.body.textContent).not.toContain(loose(k('invite.notFound', {}, locale)))
            expect(setupState()).toBe('check-failed')
        }
    )

    it('P2-21 after a check failure, editing to a found handle enables Continue; there is no retry button', async () => {
        mockValidateInviter.mockResolvedValueOnce(CHECK_FAILED).mockResolvedValue(FOUND)
        renderInvite()
        await typeAndSettle('alice')
        expect(screen.getByRole('alert')).toHaveTextContent(loose(k('invite.checkFailed')))
        expect(screen.queryByRole('button', { name: k('common.retry') })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /retry|try again/i })).not.toBeInTheDocument()
        await typeAndSettle('bobby')
        expect(primary()).toBeEnabled()
        expect(setupState()).toBe('found')
    })

    it('P2-22 error border only on not-found, self and check-failed; found avatar only when found; clear × while typing', async () => {
        const answers: Record<string, unknown> = { nobody: NOT_FOUND, broken: CHECK_FAILED, alice: FOUND }
        mockValidateInviter.mockImplementation(async (code: string) => answers[code])
        renderInvite()
        const invalid = () => field().getAttribute('aria-invalid') === 'true'
        const avatar = () => screen.queryByTestId('setup-redesign-invite-found-avatar')
        const clear = () => screen.queryByRole('button', { name: k('invite.clearAria') })

        expect([invalid(), !!avatar()]).toEqual([false, false])
        type('alic')
        expect([invalid(), !!avatar(), !!clear()]).toEqual([false, false, true])
        for (const [value, state] of [
            ['nobody', 'not-found'],
            ['newbie', 'self'],
            ['broken', 'check-failed'],
        ]) {
            await typeAndSettle(value)
            expect(setupState()).toBe(state)
            expect([invalid(), !!avatar()]).toEqual([true, false])
        }
        await typeAndSettle('alice')
        expect(setupState()).toBe('found')
        expect([invalid(), !!avatar()]).toEqual([false, true])
    })

    it('P2-23 the screen shows the redesign copy, never the old view’s inviter copy', async () => {
        mockValidateInviter.mockResolvedValue(NOT_FOUND)
        renderInvite()
        const redesign = new Set(
            Object.values(rawMessage('setupRedesign.invite') as Record<string, string>).map((value) => loose(value))
        )
        // The old view's keys (`setup.signupStep.inviter*`, `setup.inviteStep.*`) left the catalogs with the old view,
        // so the check reads their en values as pinned at origin/dev c985d250e.
        const dev = DEV_INVITER_COPY.filter((value): value is string => typeof value === 'string')
            .map((value) => loose(value))
            .filter(
                (value) =>
                    !redesign.has(value) && value !== loose(k('common.continue')) && value !== loose(k('common.skip'))
            )
        expect(dev.length).toBeGreaterThan(0)
        const shown = () =>
            loose(
                [
                    document.body.textContent ?? '',
                    ...Array.from(document.querySelectorAll('[placeholder]')).map((el) =>
                        el.getAttribute('placeholder')
                    ),
                ].join(' ')
            )
        for (const value of dev) expect(shown()).not.toContain(value)
        await typeAndSettle('nobody')
        for (const value of dev) expect(shown()).not.toContain(value)
    })
})

describe('04 Invite: Continue and Skip', () => {
    it('P2-24 Continue on a found "alice" stores it, advances once, accepts nothing and fetches no user', async () => {
        renderInvite()
        await typeAndSettle('@Alice')
        await tap(primary())
        expect(probe.context.inviteSelection).toBe('alice')
        expect(mockHandleNext).toHaveBeenCalledTimes(1)
        expect(mockAcceptInvite).not.toHaveBeenCalled()
        expect(mockFetchUser).not.toHaveBeenCalled()
        expect(readInviteCode()).toBe('')
    })

    it('R2-10 Enter in the field acts as Continue: nothing while it is off, one advance once "alice" is found', async () => {
        renderInvite()
        const enter = async () => {
            await act(async () => {
                fireEvent.keyDown(field(), { key: 'Enter' })
            })
            await act(async () => {})
        }
        expect(field()).toHaveAttribute('enterkeyhint', 'go')
        type('alice')
        await enter()
        expect(mockHandleNext).not.toHaveBeenCalled()
        await advance(750)
        expect(primary()).toBeEnabled()
        await enter()
        expect(probe.context.inviteSelection).toBe('alice')
        expect(mockHandleNext).toHaveBeenCalledTimes(1)
    })

    it('P2-25 Continue does nothing while changing, checking or failed; while loading it spins and Skip is off', async () => {
        const pending = deferred<typeof FOUND>()
        mockValidateInviter.mockImplementationOnce(async () => CHECK_FAILED)
        const view = renderInvite()
        // failed
        await typeAndSettle('alice')
        await tap(primary())
        // changing (inside the debounce)
        type('alicia')
        await tap(primary())
        // checking (lookup in flight)
        mockValidateInviter.mockImplementationOnce(() => pending.promise)
        await advance(750)
        expect(primary()).toBeDisabled()
        await tap(primary())
        expect(mockHandleNext).not.toHaveBeenCalled()
        expect(probe.context.inviteSelection).toBe('')

        await act(async () => pending.resolve(FOUND))
        await act(async () => {})
        expect(primary()).toBeEnabled()
        mockIsLoading = true
        // a new element, so the screen re-renders and reads isLoading again
        view.rerenderInShell(<InviteScreen />)
        expect(primary()).toBeDisabled()
        expect(within(primary()).getByRole('status')).toBeInTheDocument()
        expect(skip()).toBeDisabled()
        expect(setupState()).toBe('continuing')
        await tap(primary())
        await tap(skip())
        expect(mockHandleNext).not.toHaveBeenCalled()
    })

    it('P2-26 Skip after choosing "alice" empties the selection, advances and accepts nothing', async () => {
        renderInvite({ selection: 'alice' })
        expect(field()).toHaveValue('alice')
        await tap(skip())
        expect(probe.context.inviteSelection).toBe('')
        expect(mockHandleNext).toHaveBeenCalledTimes(1)
        expect(mockAcceptInvite).not.toHaveBeenCalled()
    })

    // blind QA, release 171 (rafael 13): an invite link opened but not chosen left the step empty
    it('an opened invite link fills the field, checked at once, so Continue takes it', async () => {
        stashAcquisitionInvite('alice')
        renderInvite()
        expect(field()).toHaveValue('alice')
        await advance(0)
        expect(mockValidateInviter).toHaveBeenCalledWith('alice', undefined)
        await tap(primary())
        expect(probe.context.inviteSelection).toBe('alice')
        expect(mockHandleNext).toHaveBeenCalledTimes(1)
    })

    it('P2-27 an invite link shows no Skip; Skip clears a passive stash (TASK-25479, Kush 4 Dec)', async () => {
        stashInvite('bobby', EInviteType.PAYMENT_LINK)
        const first = renderInvite()
        expect(within(footer()).queryByRole('button', { name: k('common.skip') })).toBeNull()
        expect(readInviteCode()).toBe('bobby')
        first.unmount()

        localStorage.clear()
        sessionStorage.clear()
        stashAcquisitionInvite('alice')
        renderInvite()
        await tap(skip())
        expect(readInviteCode()).toBe('')
        expect(mockAcceptInvite).not.toHaveBeenCalled()
    })

    it.each(['en', 'es-AR'] as const)(
        'P2-28 (%s) Skip is a button in the footer’s link slot under Continue, not a white secondary button',
        (locale) => {
            renderInvite({ locale })
            const button = skip(locale)
            expect(button.tagName).toBe('BUTTON')
            expect(primary().compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
            // a footer with a secondary button stacks as '2' or '3'; a primary plus a link slot does not
            expect(['1', 'n']).toContain(footer().getAttribute('data-stack'))
        }
    )
})

describe('04 Invite: analytics', () => {
    it('P2-29 edit → miss → own name → found → Continue sends exactly these controls, all on screen invite', async () => {
        mockValidateInviter.mockResolvedValueOnce(NOT_FOUND).mockResolvedValue(FOUND)
        renderInvite()
        await typeAndSettle('nobodyhere')
        await typeAndSettle('newbie')
        await typeAndSettle('alice')
        await tap(primary())
        expect(controls()).toEqual([
            'inviter_username:change',
            'inviter_username:error:not_found',
            'inviter_username:error:self',
            'continue:tap',
        ])
        const screens = eventsOf(posthog.capture as jest.Mock, ANALYTICS_EVENTS.CONTROL_USED).map(
            (properties) => properties.screen_id
        )
        expect(new Set(screens)).toEqual(new Set(['invite']))
    })

    it('P2-30 the same miss twice, with an edit between, reports not_found twice', async () => {
        mockValidateInviter.mockResolvedValue(NOT_FOUND)
        renderInvite()
        await typeAndSettle('nobodyhere')
        await typeAndSettle('nobodyelse')
        expect(controls().filter((control) => control === 'inviter_username:error:not_found')).toHaveLength(2)
    })

    it('P2-31 Skip sends skip:tap and signup_invite_skipped with no properties', async () => {
        renderInvite()
        await tap(skip())
        expect(controls()).toEqual(['skip:tap'])
        const skipped = (posthog.capture as jest.Mock).mock.calls.filter(
            ([event]) => event === ANALYTICS_EVENTS.SIGNUP_INVITE_SKIPPED
        )
        expect(skipped).toHaveLength(1)
        expect(skipped[0][1]).toBeUndefined()
    })

    it('P2-32 each current lookup sends invite_code_validated {valid, source}; the own name sends none', async () => {
        mockValidateInviter.mockResolvedValueOnce(NOT_FOUND).mockResolvedValue(FOUND)
        renderInvite()
        await typeAndSettle('nobody')
        await typeAndSettle('newbie')
        await typeAndSettle('alice')
        expect(validated()).toEqual([
            { valid: false, source: 'signup_optional_inviter' },
            { valid: true, source: 'signup_optional_inviter' },
        ])
    })

    it('P2-33 clear × sends inviter_username_clear:tap; no event property holds a typed, found or suggested handle', async () => {
        mockFlags[FLAG] = true
        mockValidateInviter.mockImplementation(async (code: string) => (code === 'martn' ? NOT_FOUND : FOUND))
        mockApiFetch.mockResolvedValue(suggestAnswer(200, { suggestions: ['martin', 'marti9'] }))
        renderInvite()
        await typeAndSettle('martn')
        await tap(screen.getByRole('button', { name: '@martin' }))
        await advance(750)
        type('alicex')
        await tap(screen.getByRole('button', { name: k('invite.clearAria') }))
        expect(field()).toHaveValue('')
        expect(controls()).toContain('inviter_username_clear:tap')
        const everything = JSON.stringify((posthog.capture as jest.Mock).mock.calls)
        for (const handle of ['martn', 'martin', 'marti9', 'alicex']) expect(everything).not.toContain(handle)
    })
})

describe('04 Invite: "Did you mean" chips (flag signup-rollout-inviter-suggestions)', () => {
    it('P2-35 flag off (registered default, not bypassed off prod): a confirmed miss sends no suggest request and shows no chip', async () => {
        mockValidateInviter.mockResolvedValue(NOT_FOUND)
        renderInvite()
        await typeAndSettle('martn')
        await advance(2000)
        expect(suggestCalls()).toEqual([])
        expect(chips()).toEqual([])
        expect(controls().some((control) => control.startsWith('inviter_suggestion'))).toBe(false)
    })

    it('P2-36 flag on, three names back: exactly two chips after the lead, open event with 2, request body and hold header', async () => {
        mockFlags[FLAG] = true
        mockValidateInviter.mockResolvedValue(NOT_FOUND)
        mockApiFetch.mockResolvedValue(suggestAnswer(200, { suggestions: ['martin', 'marti9', 'marta'] }))
        renderInvite()
        await typeAndSettle('Martn')
        expect(chips().map((chip) => chip.textContent)).toEqual(['@martin', '@marti9'])
        expect(loose(screen.getByTestId('setup-redesign-invite-suggestions').textContent ?? '')).toBe(
            loose(k('invite.suggestTwo', { a: '@martin', b: '@marti9' }))
        )
        expect(setupState()).toBe('not-found')
        expect(controls()).toContain('inviter_suggestion:open:2')
        expect(suggestCalls()).toHaveLength(1)
        const [, init] = suggestCalls()[0] as [string, { method?: string; body?: string; headers?: unknown }]
        expect((init.method ?? '').toUpperCase()).toBe('POST')
        expect(JSON.parse(String(init.body))).toEqual({ username: 'martn' })
        expect(headerOf(init, 'x-username-hold')).toEqual(expect.stringMatching(/\S+/))
    })

    it('P2-36 flag on, one name back: one chip after the one-name lead, open event with 1', async () => {
        mockFlags[FLAG] = true
        mockValidateInviter.mockResolvedValue(NOT_FOUND)
        mockApiFetch.mockResolvedValue(suggestAnswer(200, { suggestions: ['martin'] }))
        renderInvite()
        await typeAndSettle('martn')
        expect(chips().map((chip) => chip.textContent)).toEqual(['@martin'])
        expect(loose(screen.getByTestId('setup-redesign-invite-suggestions').textContent ?? '')).toBe(
            loose(k('invite.suggestOne', { a: '@martin' }))
        )
        expect(controls()).toContain('inviter_suggestion:open:1')
    })

    it.each([
        ['a check failure', 'martn', CHECK_FAILED],
        ['a campaign-only answer', 'martn', CAMPAIGN_ONLY],
        ['the own name', 'newbie', FOUND],
    ])('P2-37 flag on: no suggest request after %s', async (_label, value, answer) => {
        mockFlags[FLAG] = true
        mockValidateInviter.mockResolvedValue(answer)
        mockApiFetch.mockResolvedValue(suggestAnswer(200, { suggestions: ['martin'] }))
        renderInvite()
        await typeAndSettle(value)
        await advance(2000)
        expect(suggestCalls()).toEqual([])
        expect(chips()).toEqual([])
    })

    it('P2-37 flag on: no suggest request while typing', async () => {
        mockFlags[FLAG] = true
        mockValidateInviter.mockResolvedValue(NOT_FOUND)
        renderInvite()
        type('mar')
        await advance(100)
        type('martn')
        await advance(700)
        expect(suggestCalls()).toEqual([])
    })

    it.each([
        ['a 429', () => mockApiFetch.mockResolvedValue(suggestAnswer(429, { error: 'quota' }))],
        ['a network failure', () => mockApiFetch.mockRejectedValue(new TypeError('Failed to fetch'))],
    ])(
        'P2-37 flag on: %s from the suggest route shows state 5 with no chips and no extra error',
        async (_l, arrange) => {
            mockFlags[FLAG] = true
            mockValidateInviter.mockResolvedValue(NOT_FOUND)
            arrange()
            renderInvite()
            await typeAndSettle('martn')
            await advance(1000)
            expect(setupState()).toBe('not-found')
            expect(chips()).toEqual([])
            expect(screen.getAllByRole('alert')).toHaveLength(1)
            expect(screen.getByRole('alert')).toHaveTextContent(loose(k('invite.notFound')))
            expect(controls()).toEqual(['inviter_username:change', 'inviter_username:error:not_found'])
        }
    )

    it('P2-38 flag on: a chip tap fills "martin" without @, clears error and chips, then Continue waits for its own check', async () => {
        mockFlags[FLAG] = true
        mockValidateInviter.mockImplementation(async (code: string) => (code === 'martin' ? FOUND : NOT_FOUND))
        mockApiFetch.mockResolvedValue(suggestAnswer(200, { suggestions: ['martin', 'marti9'] }))
        renderInvite()
        await typeAndSettle('martn')
        await tap(screen.getByRole('button', { name: '@martin' }))
        expect(field()).toHaveValue('martin')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(chips()).toEqual([])
        expect(controls()).toContain('inviter_suggestion:tap:1')
        await advance(749)
        expect(primary()).toBeDisabled()
        await advance(1)
        expect(mockValidateInviter).toHaveBeenLastCalledWith('martin', undefined)
        expect(primary()).toBeEnabled()
        expect(setupState()).toBe('found')
    })
})

describe('04 Invite: an invited sign-up (referral v3, TASK-25479)', () => {
    const offer = (locale: TestLocale = 'en') => k('invite.offer', { spend: 100, reward: 10 }, locale)
    const title = () => screen.getByRole('heading', { level: 1 })

    beforeEach(() => {
        // inside the offer window, in local time
        jest.setSystemTime(new Date(2026, 11, 15, 12))
    })

    it.each(['en', 'es-AR'] as const)(
        '(%s) an invite link prefills the inviter read-only, found, with no Skip and one tap on Continue',
        async (locale) => {
            stashInvite('Mike', EInviteType.DIRECT)
            renderInvite({ residence: 'AR', locale })
            await advance(0)
            expect(field(locale)).toHaveValue('mike')
            expect(field(locale)).toHaveAttribute('readonly')
            expect(mockValidateInviter.mock.calls).toEqual([['mike', 'AR']])
            expect(setupState()).toBe('found')
            expect(title()).toHaveTextContent(loose(k('invite.titleInvited', { name: 'mike' }, locale)))
            expect(screen.getByText(loose(offer(locale)))).toBeInTheDocument()
            expect(screen.queryByText(loose(k('invite.desc', {}, locale)))).not.toBeInTheDocument()
            expect(within(footer()).queryByRole('button', { name: k('common.skip', {}, locale) })).toBeNull()
            await tap(primary())
            expect(probe.context.inviteSelection).toBe('mike')
            expect(mockHandleNext).toHaveBeenCalledTimes(1)
        }
    )

    it('Continue confirms the link inviter: the field cannot change it, and attribution accepts it', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        fireEvent.change(field(), { target: { value: 'alice' } })
        await advance(750)
        expect(field()).toHaveValue('mike')
        expect(mockValidateInviter.mock.calls).toEqual([['mike', 'AR']])
        await tap(primary())
        expect(probe.context.inviteSelection).toBe('mike')
        await act(async () => {
            await settlePendingInviteAttribution('u1', 'registration')
        })
        expect(mockAcceptInvite).toHaveBeenCalledTimes(1)
        expect(mockAcceptInvite).toHaveBeenCalledWith('mike', EInviteType.DIRECT)
    })

    it('a link inviter the lookup cannot find unlocks the field and brings Skip back, with no offer', async () => {
        mockValidateInviter.mockResolvedValue(NOT_FOUND)
        stashInvite('ghost', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(setupState()).toBe('not-found')
        expect(field()).not.toHaveAttribute('readonly')
        expect(skip()).toBeInTheDocument()
        expect(title()).toHaveTextContent(loose(k('invite.title')))
        expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
    })

    const ACCEPTED = { success: true, attributionResolved: true, onboardingResolved: true, claims: [] }
    const answers = (byCode: Record<string, unknown>) =>
        mockValidateInviter.mockImplementation(
            async (code: string) => byCode[code] ?? { ...FOUND, referralOfferEligible: true }
        )
    const settle = async (userId: string) => {
        await act(async () => {
            await settlePendingInviteAttribution(userId, 'registration')
        })
    }

    it('(a) a link inviter not found, then "bobby" found and Continue: bobby is accepted, the link inviter is not', async () => {
        mockAcceptInvite.mockResolvedValue(ACCEPTED)
        answers({ ghost: NOT_FOUND })
        stashInvite('ghost', EInviteType.PAYMENT_LINK)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(setupState()).toBe('not-found')
        await typeAndSettle('bobby')
        expect(setupState()).toBe('found')
        await tap(primary())
        expect(probe.context.inviteSelection).toBe('bobby')
        await settle('user-a')
        expect(mockAcceptInvite.mock.calls).toEqual([['bobby', EInviteType.DIRECT]])
    })

    it('(b) a link inviter whose check failed, then "bobby" and Continue: bobby is accepted', async () => {
        mockAcceptInvite.mockResolvedValue(ACCEPTED)
        answers({ alice: CHECK_FAILED })
        stashInvite('alice', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(setupState()).toBe('check-failed')
        await typeAndSettle('bobby')
        await tap(primary())
        await settle('user-b')
        expect(mockAcceptInvite.mock.calls).toEqual([['bobby', EInviteType.DIRECT]])
    })

    it('(c) a link inviter whose check failed, then Skip: no invite is accepted', async () => {
        mockAcceptInvite.mockResolvedValue(ACCEPTED)
        answers({ alice: CHECK_FAILED })
        stashInvite('alice', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(setupState()).toBe('check-failed')
        await tap(skip())
        expect(probe.context.inviteSelection).toBe('')
        expect(readInviteCode()).toBe('')
        await settle('user-c')
        expect(mockAcceptInvite).not.toHaveBeenCalled()
    })

    it('a link code too short to look up unlocks the step at once; Skip clears the link', async () => {
        mockAcceptInvite.mockResolvedValue(ACCEPTED)
        stashInvite('abc', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(mockValidateInviter).not.toHaveBeenCalled()
        expect(setupState()).toBe('not-found')
        expect(field()).not.toHaveAttribute('readonly')
        expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
        await tap(skip())
        expect(probe.context.inviteSelection).toBe('')
        expect(readInviteCode()).toBe('')
        await settle('user-short-skip')
        expect(mockAcceptInvite).not.toHaveBeenCalled()
    })

    it('a link code too short to look up, then "bobby" found and Continue: bobby is accepted', async () => {
        mockAcceptInvite.mockResolvedValue(ACCEPTED)
        stashInvite('abc', EInviteType.PAYMENT_LINK)
        renderInvite({ residence: 'AR' })
        await advance(0)
        await typeAndSettle('bobby')
        expect(setupState()).toBe('found')
        await tap(primary())
        expect(probe.context.inviteSelection).toBe('bobby')
        await settle('user-short-continue')
        expect(mockAcceptInvite.mock.calls).toEqual([['bobby', EInviteType.DIRECT]])
    })

    it('while the field is locked, Continue keeps the link stash as it is', async () => {
        stashInvite('mike', EInviteType.PAYMENT_LINK)
        renderInvite({ residence: 'AR' })
        await advance(0)
        await tap(primary())
        expect(readInviteCode()).toBe('mike')
        mockAcceptInvite.mockResolvedValue(ACCEPTED)
        await settle('user-d')
        expect(mockAcceptInvite.mock.calls).toEqual([['mike', EInviteType.PAYMENT_LINK]])
    })

    it('a second link stashed after the prefill moves the locked field to the new inviter', async () => {
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(field()).toHaveValue('mike')
        await act(async () => stashInvite('nora', EInviteType.DIRECT))
        await advance(0)
        expect(field()).toHaveValue('nora')
        expect(field()).toHaveAttribute('readonly')
        expect(setupState()).toBe('found')
        expect(title()).toHaveTextContent(loose(k('invite.titleInvited', { name: 'nora' })))
        await tap(primary())
        expect(probe.context.inviteSelection).toBe('nora')
    })

    it('once unlocked, the field stays editable while typing, even the link inviter, and Clear works', async () => {
        answers({ ghost: NOT_FOUND })
        stashInvite('ghost', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(setupState()).toBe('not-found')
        type('gho')
        expect(field()).not.toHaveAttribute('readonly')
        type('ghost')
        expect(field()).toHaveValue('ghost')
        expect(field()).not.toHaveAttribute('readonly')
        fireEvent.click(screen.getByRole('button', { name: k('invite.clearAria') }))
        expect(field()).toHaveValue('')
    })

    it('shows the offer line only once the inviter is found', async () => {
        const answer = deferred<Record<string, unknown>>()
        mockValidateInviter.mockReturnValue(answer.promise)
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(setupState()).toBe('checking')
        expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
        await act(async () => answer.resolve({ ...FOUND, referralOfferEligible: true }))
        await advance(0)
        expect(screen.getByText(loose(offer()))).toBeInTheDocument()
    })

    // S-3: the invite page's own sentence; no end date since Konrad's review (TASK-25297)
    it('says the offer in the invite page words, with no end date', async () => {
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence: 'BR' })
        await advance(0)
        expect(screen.getByText(loose(offer()))).toHaveTextContent('Get $10 back when you spend $100.')
    })

    it.each([
        ['es-419', 'USD 100'],
        ['es-AR', 'USD 100'],
        ['pt-BR', 'USD 100'],
    ] as const)('(%s) writes dollars as USD', async (locale, money) => {
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence: 'BR', locale })
        await advance(0)
        const line = screen.getByText(loose(offer(locale)))
        expect(line).toHaveTextContent(money)
        expect(line.textContent).not.toContain('US$')
    })

    it.each(['en', 'es-419', 'es-AR', 'pt-BR'] as const)(
        '(%s) on iOS shows the same money line as the web (decision D7)',
        async (locale) => {
            mockIOSNative = true
            stashInvite('mike', EInviteType.DIRECT)
            renderInvite({ residence: 'AR', locale })
            await advance(0)
            expect(screen.getByText(loose(offer(locale)))).toBeInTheDocument()
        }
    )

    it.each(['en', 'es-419', 'es-AR', 'pt-BR'] as const)(
        '(%s) on iOS with the money switch off says points for the person’s own card or QR payments, with no dollars, friends or end date',
        async (locale) => {
            mockIOSNative = true
            mockIosShowsMoney = false
            stashInvite('mike', EInviteType.DIRECT)
            renderInvite({ residence: 'AR', locale })
            await advance(0)
            const line = screen.getByText(loose(k('iosCopy.invite.offer', {}, locale)))
            expect(line.textContent).not.toMatch(/\$|USD|amig|friend|\bene\b|\bjan\b/i)
            expect(screen.queryByText(loose(offer(locale)))).not.toBeInTheDocument()
        }
    )

    it('sends the residence answer and hides the offer line when the api says no, keeping the usual line', async () => {
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence: 'US' })
        await advance(0)
        expect(mockValidateInviter.mock.calls).toEqual([['mike', 'US']])
        expect(setupState()).toBe('found')
        expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
        expect(screen.getByText(loose(k('invite.desc')))).toBeInTheDocument()
    })

    it('hides the offer line when the stop switch is on', async () => {
        mockOfferStopped = true
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(setupState()).toBe('found')
        expect(title()).toHaveTextContent(loose(k('invite.titleInvited', { name: 'mike' })))
        expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
        expect(screen.getByText(loose(k('invite.desc')))).toBeInTheDocument()
    })

    it('hides the offer line after the offer ends', async () => {
        jest.setSystemTime(new Date(2027, 0, 8, 9))
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(setupState()).toBe('found')
        expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
    })

    it.each([
        ['no residence answer', ''],
        ['a code outside the residence list', 'QQ'],
    ])('sends no country with %s, so the api decides by ip', async (_label, residence) => {
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence })
        await advance(0)
        expect(mockValidateInviter.mock.calls).toEqual([['mike', undefined]])
        expect(setupState()).toBe('found')
        expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
    })

    it('sends a lowercase residence answer as an uppercase code', async () => {
        stashInvite('mike', EInviteType.DIRECT)
        renderInvite({ residence: 'ar' })
        await advance(0)
        expect(mockValidateInviter.mock.calls).toEqual([['mike', 'AR']])
    })

    // dev (ded47f26b): an /invite page view leaves only a passive stash. Kush (4 Dec): it fills the field, editable,
    // with the offer line; Continue with another inviter replaces it and Skip clears it, so shown = credited
    describe('a passive stash from an invite page view', () => {
        it('fills the field, editable with Skip, and shows the offer line once the api finds the inviter eligible', async () => {
            stashAcquisitionInvite('creator')
            renderInvite({ residence: 'AR' })
            await advance(0)
            expect(field()).toHaveValue('creator')
            expect(field()).not.toHaveAttribute('readonly')
            expect(mockValidateInviter.mock.calls).toEqual([['creator', 'AR']])
            expect(setupState()).toBe('found')
            expect(screen.getByText(loose(offer()))).toBeInTheDocument()
            expect(screen.queryByText(loose(k('invite.desc')))).not.toBeInTheDocument()
            expect(skip()).toBeInTheDocument()
        })

        it('shows no offer line when the api says the friend is outside the markets', async () => {
            stashAcquisitionInvite('creator')
            renderInvite({ residence: 'US' })
            await advance(0)
            expect(setupState()).toBe('found')
            expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
            expect(screen.getByText(loose(k('invite.desc')))).toBeInTheDocument()
        })

        it('found and Continue: that inviter is accepted', async () => {
            mockAcceptInvite.mockResolvedValue(ACCEPTED)
            stashAcquisitionInvite('creator')
            renderInvite({ residence: 'AR' })
            await advance(0)
            await tap(primary())
            expect(probe.context.inviteSelection).toBe('creator')
            expect(readInviteCode()).toBe('creator')
            await settle('user-acq-continue')
            expect(mockAcceptInvite.mock.calls).toEqual([['creator', EInviteType.DIRECT]])
        })

        it('another inviter typed, found and Continue: the typed inviter is accepted, the passive one is not', async () => {
            mockAcceptInvite.mockResolvedValue(ACCEPTED)
            stashAcquisitionInvite('creator')
            renderInvite({ residence: 'AR' })
            await advance(0)
            await typeAndSettle('bobby')
            expect(setupState()).toBe('found')
            expect(screen.getByText(loose(offer()))).toBeInTheDocument()
            await tap(primary())
            expect(probe.context.inviteSelection).toBe('bobby')
            expect(readInviteCode()).toBe('bobby')
            await settle('user-acq-typed')
            expect(mockAcceptInvite.mock.calls).toEqual([['bobby', EInviteType.DIRECT]])
        })

        it('Skip: no invite is accepted', async () => {
            mockAcceptInvite.mockResolvedValue(ACCEPTED)
            stashAcquisitionInvite('creator')
            renderInvite({ residence: 'AR' })
            await advance(0)
            await tap(skip())
            expect(probe.context.inviteSelection).toBe('')
            expect(readInviteCode()).toBe('')
            await settle('user-acq-skip')
            expect(mockAcceptInvite).not.toHaveBeenCalled()
        })
    })

    it('a sign-up without an invite keeps the usual title, line and Skip; the offer waits for a found inviter', async () => {
        renderInvite({ residence: 'AR' })
        await advance(0)
        expect(field()).toHaveValue('')
        expect(title()).toHaveTextContent(loose(k('invite.title')))
        expect(screen.getByText(loose(k('invite.desc')))).toBeInTheDocument()
        expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
        expect(skip()).toBeInTheDocument()
        await typeAndSettle('mike')
        expect(title()).toHaveTextContent(loose(k('invite.title')))
        expect(screen.getByText(loose(offer()))).toBeInTheDocument()
    })

    // the offer line follows the api's answer for the inviter on show, whoever chose them (Kush, 24 Dec)
    describe('the offer line for an inviter the person chose here', () => {
        const eligibleOnly = (name: string) =>
            mockValidateInviter.mockImplementation(async (code: string) =>
                code === 'ghost' ? NOT_FOUND : { ...FOUND, referralOfferEligible: code === name }
            )
        const expectOffer = () => expect(screen.getByText(loose(offer()))).toBeInTheDocument()
        const expectNoOffer = () => {
            expect(screen.queryByText(loose(offer()))).not.toBeInTheDocument()
            expect(screen.getByText(loose(k('invite.desc')))).toBeInTheDocument()
        }

        it.each([
            ['with no invite', ''],
            ['after a link inviter not found', 'ghost'],
        ])('typed %s: shows on the first visit and after Continue and Back', async (_case, link) => {
            eligibleOnly('bobby')
            if (link) stashInvite(link, EInviteType.DIRECT, 'deep_link')
            const first = renderInvite({ residence: 'AR' })
            await advance(0)
            await typeAndSettle('bobby')
            expectOffer()
            await tap(primary())
            first.unmount()
            renderInvite({ selection: 'bobby', residence: 'AR' })
            await advance(0)
            expect(field()).not.toHaveAttribute('readonly')
            expectOffer()
        })

        it('pasted: shows on the first visit and after Continue and Back', async () => {
            eligibleOnly('mike')
            mockCapacitorIOS = true
            localStorage.setItem(CLIPBOARD_URL_SEEN_KEY, String(Date.now()))
            mockClipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=mike') })
            const first = renderInvite({ residence: 'AR' })
            await advance(0)
            await tap(screen.getByRole('button', { name: k('invite.pasteAria') }))
            await advance(0)
            expectOffer()
            await tap(primary())
            first.unmount()
            renderInvite({ selection: 'mike', residence: 'AR' })
            await advance(0)
            expectOffer()
        })

        it('stays hidden when the api says the friend is not eligible', async () => {
            eligibleOnly('nobody')
            renderInvite({ residence: 'AR' })
            await typeAndSettle('bobby')
            expect(setupState()).toBe('found')
            expectNoOffer()
        })

        it.each([
            ['an inviter who is not eligible', 'carol', 'found'],
            ['a name nobody has', 'ghost', 'not-found'],
            ['the own name', 'newbie', 'self'],
            ['an empty field', '', 'default'],
        ])('hides at once on an edit to %s, and stays hidden', async (_case, value, state) => {
            eligibleOnly('bobby')
            renderInvite({ residence: 'AR' })
            await typeAndSettle('bobby')
            expectOffer()
            type(value)
            expectNoOffer()
            await advance(750)
            expect(setupState()).toBe(state)
            expectNoOffer()
        })

        it('hides when the next lookup fails', async () => {
            renderInvite({ residence: 'AR' })
            await typeAndSettle('bobby')
            expectOffer()
            mockValidateInviter.mockResolvedValue(CHECK_FAILED)
            await typeAndSettle('carol')
            expect(setupState()).toBe('check-failed')
            expectNoOffer()
        })

        it('a late eligible answer for an older name does not show it for the name on show', async () => {
            const late = deferred<unknown>()
            mockValidateInviter.mockImplementation((code: string) =>
                code === 'bobby' ? late.promise : Promise.resolve({ ...FOUND, referralOfferEligible: false })
            )
            renderInvite({ residence: 'AR' })
            await typeAndSettle('bobby')
            await typeAndSettle('carol')
            await act(async () => late.resolve({ ...FOUND, referralOfferEligible: true }))
            expect(setupState()).toBe('found')
            expectNoOffer()
        })

        it('stays hidden while the money switch is off', async () => {
            mockOfferLive = false
            renderInvite({ residence: 'AR' })
            await typeAndSettle('bobby')
            expect(setupState()).toBe('found')
            expectNoOffer()
        })
    })
})

// iOS: the first launch only checks that a url is on the clipboard; the read, and the system paste alert, follow a tap
describe('04 Invite: paste an invite link (iOS, TASK-25291)', () => {
    const pasteButton = () => screen.queryByRole('button', { name: k('invite.pasteAria') })
    const helper = () => screen.queryByText(loose(k('invite.pasteHelper')))
    /** What the first ios launch leaves when it saw a probable url on the clipboard. */
    const launchSawUrl = () => {
        mockCapacitorIOS = true
        localStorage.setItem(CLIPBOARD_URL_SEEN_KEY, String(Date.now()))
    }

    it('no url on the clipboard: the step looks as today, with no paste icon and no helper line', async () => {
        renderInvite()
        await advance(0)
        expect(pasteButton()).not.toBeInTheDocument()
        expect(helper()).not.toBeInTheDocument()
    })

    it('a url on the clipboard: the paste icon and helper show while the field is empty, and hide while typing', async () => {
        launchSawUrl()
        renderInvite()
        await advance(0)
        expect(pasteButton()).toBeInTheDocument()
        expect(helper()).toBeInTheDocument()
        expect(mockClipboardRead).not.toHaveBeenCalled()
        type('al')
        expect(pasteButton()).not.toBeInTheDocument()
        expect(helper()).not.toBeInTheDocument()
        type('')
        expect(pasteButton()).toBeInTheDocument()
    })

    it('paste with our link fills the inviter, found, editable with Skip; the icon hides and Continue credits it', async () => {
        launchSawUrl()
        mockClipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=mike&dest=%2Fhome') })
        renderInvite()
        await advance(0)
        await tap(pasteButton()!)
        await advance(0)
        expect(field()).toHaveValue('mike')
        expect(field()).not.toHaveAttribute('readonly')
        expect(mockValidateInviter).toHaveBeenCalledWith('mike', undefined)
        expect(setupState()).toBe('found')
        expect(screen.getByText(loose(k('invite.found', { name: 'mike' })))).toBeInTheDocument()
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(loose(k('invite.title')))
        expect(pasteButton()).not.toBeInTheDocument()
        expect(helper()).not.toBeInTheDocument()
        expect(skip()).toBeInTheDocument()
        // the hand-off is off the clipboard, so clearing the field does not offer it again
        expect(mockClipboardWrite).toHaveBeenCalledWith({ string: ' ' })
        type('')
        expect(pasteButton()).not.toBeInTheDocument()
        await typeAndSettle('mike')
        await tap(primary())
        expect(probe.context.inviteSelection).toBe('mike')
        expect(readInviteCode()).toBe('mike')
    })

    it('paste, then Skip: the pasted inviter is not credited', async () => {
        launchSawUrl()
        mockClipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=mike') })
        renderInvite()
        await advance(0)
        await tap(pasteButton()!)
        await advance(0)
        await tap(skip())
        expect(probe.context.inviteSelection).toBe('')
        expect(readInviteCode()).toBe('')
    })

    it('paste, then another inviter and Continue: the typed inviter is credited', async () => {
        launchSawUrl()
        mockClipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=mike') })
        renderInvite()
        await advance(0)
        await tap(pasteButton()!)
        await advance(0)
        await typeAndSettle('bobby')
        await tap(primary())
        expect(probe.context.inviteSelection).toBe('bobby')
        expect(readInviteCode()).toBe('bobby')
    })

    it('Don’t Allow: the icon and helper stay, the field takes focus and nothing else changes', async () => {
        launchSawUrl()
        mockClipboardRead.mockRejectedValue(new Error('user declined'))
        renderInvite()
        await advance(0)
        await tap(pasteButton()!)
        expect(field()).toHaveFocus()
        expect(field()).toHaveValue('')
        expect(pasteButton()).toBeInTheDocument()
        expect(helper()).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(mockValidateInviter).not.toHaveBeenCalled()
    })

    it('a copied link that is not an invite: a field error, the icon stays, and typing clears the error', async () => {
        launchSawUrl()
        mockClipboardRead.mockResolvedValue({ value: 'https://example.com/an-article' })
        renderInvite()
        await advance(0)
        await tap(pasteButton()!)
        expect(screen.getByRole('alert')).toHaveTextContent(loose(k('invite.pasteMiss')))
        expect(field()).toHaveAttribute('aria-invalid', 'true')
        expect(pasteButton()).toBeInTheDocument()
        // the error replaces the helper line
        expect(helper()).not.toBeInTheDocument()
        expect(readInviteCode()).toBe('')
        type('al')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(field()).not.toHaveAttribute('aria-invalid')
    })
    it('a pasted inviter stays editable with Skip after Continue and a remount', async () => {
        mockCapacitorIOS = true
        launchSawUrl()
        mockClipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=mike') })
        const first = renderInvite()
        await advance(0)
        await tap(pasteButton()!)
        await advance(0)
        await tap(primary())
        expect(readInviteCode()).toBe('mike')
        first.unmount()

        renderInvite()
        await advance(0)
        expect(field()).toHaveValue('mike')
        expect(field()).not.toHaveAttribute('readonly')
        expect(skip()).toBeInTheDocument()
    })

    it('an android launch read of the same hand-off still locks the step', async () => {
        stashInvite('mike', EInviteType.DIRECT, 'clipboard')
        renderInvite()
        await advance(0)
        expect(field()).toHaveValue('mike')
        expect(field()).toHaveAttribute('readonly')
        expect(within(footer()).queryByRole('button', { name: k('common.skip') })).toBeNull()
    })

    it('our hand-off without an inviter: it is consumed, the error shows, and the icon hides', async () => {
        launchSawUrl()
        mockClipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&dest=%2Fhome') })
        renderInvite()
        await advance(0)
        await tap(pasteButton()!)
        expect(screen.getByRole('alert')).toHaveTextContent(loose(k('invite.pasteMiss')))
        expect(field()).toHaveAttribute('aria-invalid', 'true')
        // the clipboard is cleared, so a second tap has nothing to read
        expect(mockClipboardWrite).toHaveBeenCalled()
        expect(pasteButton()).not.toBeInTheDocument()
        expect(helper()).not.toBeInTheDocument()
        type('al')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(field()).not.toHaveAttribute('aria-invalid')
    })
})

// Continue stashes the inviter the person chose here; Back or a restore mounts the step again on that stash
describe('04 Invite: coming back to a typed inviter (TASK-25789)', () => {
    const pasteMike = async () => {
        mockCapacitorIOS = true
        localStorage.setItem(CLIPBOARD_URL_SEEN_KEY, String(Date.now()))
        mockClipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=mike') })
        const view = renderInvite()
        await advance(0)
        await tap(screen.getByRole('button', { name: k('invite.pasteAria') }))
        await advance(0)
        return view
    }
    const missGhostLink = async () => {
        mockValidateInviter.mockImplementation(async (code: string) => (code === 'ghost' ? NOT_FOUND : FOUND))
        stashInvite('ghost', EInviteType.PAYMENT_LINK, 'deep_link')
        const view = renderInvite()
        await advance(0)
        return view
    }
    const openPassively = async () => {
        stashAcquisitionInvite('creator')
        const view = renderInvite()
        await advance(0)
        return view
    }
    /** Replace the inviter on show with "bobby", Continue, leave the step. */
    const chooseBobbyAndLeave = async (view: ReturnType<typeof renderInvite>) => {
        await typeAndSettle('bobby')
        await tap(primary())
        expect(readInviteCode()).toBe('bobby')
        view.unmount()
    }
    const comeBack = async (selection = 'bobby') => {
        renderInvite({ selection })
        await advance(0)
    }
    const expectEditable = (value: string) => {
        expect(field()).toHaveValue(value)
        expect(field()).not.toHaveAttribute('readonly')
        expect(skip()).toBeInTheDocument()
    }
    const expectLocked = (value: string) => {
        expect(field()).toHaveValue(value)
        expect(field()).toHaveAttribute('readonly')
        expect(within(footer()).queryByRole('button', { name: k('common.skip') })).toBeNull()
    }
    const settle = async (userId: string) => {
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })
        await act(async () => {
            await settlePendingInviteAttribution(userId, 'registration')
        })
    }

    it.each([
        ['an edited paste', pasteMike],
        ['a link inviter not found', missGhostLink],
        ['a replaced passive inviter', openPassively],
    ])('after %s, the typed inviter comes back filled in, editable, with Skip', async (_case, open) => {
        await chooseBobbyAndLeave(await open())
        await comeBack()
        expectEditable('bobby')
    })

    it('stays editable when the draft is gone and only the stash remembers the inviter', async () => {
        await chooseBobbyAndLeave(await missGhostLink())
        await comeBack('')
        expectEditable('bobby')
    })

    it.each(['john.doe', 'abcdinvitesyou'])(
        'a saved inviter like "%s" comes back found and editable',
        async (saved) => {
            await comeBack(saved)
            expect(mockValidateInviter.mock.calls).toEqual([[saved, undefined]])
            expect(setupState()).toBe('found')
            expectEditable(saved)
            await tap(primary())
            expect(probe.context.inviteSelection).toBe(saved)
        }
    )

    it('Continue without a change credits the typed inviter', async () => {
        await chooseBobbyAndLeave(await missGhostLink())
        await comeBack()
        await tap(primary())
        await settle('user-back-same')
        expect(mockAcceptInvite.mock.calls).toEqual([['bobby', EInviteType.DIRECT]])
    })

    it('Continue with another name replaces the typed inviter, and that one comes back editable too', async () => {
        await chooseBobbyAndLeave(await missGhostLink())
        const second = renderInvite({ selection: 'bobby' })
        await advance(0)
        await typeAndSettle('carol')
        await tap(primary())
        second.unmount()
        await comeBack('carol')
        expectEditable('carol')
        await settle('user-back-other')
        expect(mockAcceptInvite.mock.calls).toEqual([['carol', EInviteType.DIRECT]])
    })

    it('Skip clears the typed inviter, so nobody is credited', async () => {
        await chooseBobbyAndLeave(await missGhostLink())
        await comeBack()
        await tap(skip())
        expect(probe.context.inviteSelection).toBe('')
        expect(readInviteCode()).toBe('')
        await settle('user-back-skip')
        expect(mockAcceptInvite).not.toHaveBeenCalled()
    })

    it('a found link inviter is still locked after Continue and a return', async () => {
        stashInvite('mike', EInviteType.PAYMENT_LINK, 'deep_link')
        const first = renderInvite()
        await advance(0)
        await tap(primary())
        first.unmount()
        await comeBack('mike')
        expectLocked('mike')
    })

    it.each(['nora', 'bobby'])('a link from "%s" opened after the typed choice locks the step', async (inviter) => {
        await chooseBobbyAndLeave(await missGhostLink())
        stashInvite(inviter, EInviteType.DIRECT, 'deep_link')
        await comeBack()
        expectLocked(inviter)
    })

    it.each(['nora', 'bobby'])('a link from "%s" opened while the step is back on show locks it', async (inviter) => {
        await chooseBobbyAndLeave(await missGhostLink())
        await comeBack()
        expectEditable('bobby')
        await act(async () => stashInvite(inviter, EInviteType.DIRECT, 'deep_link'))
        await advance(0)
        expectLocked(inviter)
    })

    it.each(['carol', ''])(
        'with the field edited to "%s", a link from the typed inviter fills it back in and locks',
        async (edit) => {
            await chooseBobbyAndLeave(await missGhostLink())
            await comeBack()
            await typeAndSettle(edit)
            await act(async () => stashInvite('bobby', EInviteType.DIRECT, 'deep_link'))
            await advance(0)
            expectLocked('bobby')
        }
    )

    it('with a name nobody has in the field, a link from the typed inviter still locks', async () => {
        await chooseBobbyAndLeave(await missGhostLink())
        await comeBack()
        await typeAndSettle('ghost')
        expect(setupState()).toBe('not-found')
        await act(async () => stashInvite('bobby', EInviteType.DIRECT, 'deep_link'))
        await advance(0)
        expectLocked('bobby')
    })

    it('a link code too short to look up, the same as the value being typed, never strands the step', async () => {
        await missGhostLink()
        type('abc')
        await act(async () => stashInvite('abc', EInviteType.DIRECT, 'deep_link'))
        await advance(750)
        expect(setupState()).toBe('not-found')
        expectEditable('abc')
    })

    it('a replaced passive inviter stays editable after Continue while the step is still on show', async () => {
        await openPassively()
        await typeAndSettle('bobby')
        await tap(primary())
        expect(readInviteCode()).toBe('bobby')
        expectEditable('bobby')
    })

    it('the missed link opened again leaves the inviter being typed editable', async () => {
        await missGhostLink()
        await typeAndSettle('bobby')
        await act(async () => stashInvite('ghost', EInviteType.PAYMENT_LINK, 'deep_link'))
        await advance(0)
        expectEditable('bobby')
    })
})
