/**
 * @jest-environment jsdom
 *
 * setup-redesign-invite-acquisition (TASK-25479) reaches the sign-up state after an /invite page view: 04 Invite
 * with the seed of its surface (a passive stash for fulano, residence Argentina), the fixture's own API answers
 * through the real fixture responder, and the clock at the fixture's `now`.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { setupScreenIds } from '@/components/Setup/Setup.consts'
import { InviteScreen } from '@/components/Setup/redesign/Invite/InviteScreen'
import { loose, msg, renderInShell, setupState } from '@/components/Setup/redesign/Landing/__tests__/redesign-harness'
import { FIXTURES } from '@/dev/fixtures/registry'
import { SCREENS } from '@/dev/screens/catalogue'
import { SETUP_REDESIGN_SURFACES } from '@/dev/surfaces/list'
import { REFERRAL_V3_OFFER_END, REFERRAL_V3_SEASON_START } from '@/constants/referral-v3.consts'
import { SetupFlowProvider, useSetupFlowContext } from '@/features/setup/SetupFlowContext'
import { stashAcquisitionInvite } from '@/utils/invite-stash'

// the money switch is on here; its off, missing and failed cases live in kill-switches-store.test.ts
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    ...jest.requireActual('@/features/kill-switches/useKillSwitches'),
    useReferralOfferLive: () => true,
}))

jest.mock('@/constants/dev-tools.consts', () => ({ DEV_TOOLS_ENABLED: true }))
jest.mock('@/utils/api-fetch', () => {
    const respond = (path: string, options?: RequestInit) =>
        jest.requireActual('@/dev/fixtures/respond').fixtureRespond(path, options)
    return { apiFetch: respond, serverFetch: respond }
})
jest.mock('@/hooks/useSetupFlow', () => ({
    ...jest.requireActual('@/hooks/useSetupFlow'),
    useSetupFlow: () => ({ handleNext: jest.fn(), isLoading: false }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null, fetchUser: jest.fn() }) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }))
jest.mock('@/utils/haptics', () => ({
    ...jest.requireActual('@/utils/haptics'),
    notifyHaptic: jest.fn(),
    impactHaptic: jest.fn(),
}))
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: {
        capture: jest.fn(),
        onFeatureFlags: jest.fn(() => () => {}),
        isFeatureEnabled: jest.fn((_key: string, options?: { defaultValue?: boolean }) => !!options?.defaultValue),
        featureFlags: { hasLoadedFlags: true },
    },
}))
jest.mock('@/components/Setup/components/SetupLanguageSwitcher', () => ({ SetupLanguageSwitcher: () => null }))

// jsdom has no fetch Response; the fixture responder and the demo api build theirs with this one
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
    text() {
        return Promise.resolve(typeof this.body === 'string' ? this.body : JSON.stringify(this.body))
    }
    clone() {
        return this
    }
}

const NAME = 'setup-redesign-invite-acquisition'
const fixture = FIXTURES[NAME]
const originalResponse = global.Response

beforeAll(() => {
    global.Response = TestResponse as unknown as typeof Response
})
afterAll(() => {
    global.Response = originalResponse
})
beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    window.history.replaceState({}, '', `${fixture.route}&__fixture=${NAME}`)
    // only Date is faked, so the offer window is the fixture's while waits keep real timers
    jest.useFakeTimers({
        now: new Date(fixture.now!),
        doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setInterval', 'setTimeout', 'clearTimeout'],
    })
})
afterEach(() => {
    jest.useRealTimers()
    window.history.replaceState({}, '', '/')
})

// what the surface seeds before the step mounts (src/dev/surfaces/registry.tsx)
function Seed({ children }: { children: ReactNode }) {
    const context = useSetupFlowContext()
    const [ready, setReady] = useState(false)
    useLayoutEffect(() => {
        context.setUsername('luckyotter')
        context.setResidenceCountry('AR')
        stashAcquisitionInvite('fulano')
        setReady(true)
        // seed once, as the surface does
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    return ready ? <>{children}</> : null
}

const k = (key: string, values: Record<string, string | number> = {}) => loose(msg(`setupRedesign.${key}`, values))

describe(NAME, () => {
    it('is captured on its own surface, inside the offer window', () => {
        expect(fixture.route).toBe(`/dev/surfaces?s=${NAME}`)
        expect(SETUP_REDESIGN_SURFACES[NAME]).toBeDefined()
        expect(fixture.now! >= REFERRAL_V3_SEASON_START && fixture.now! <= REFERRAL_V3_OFFER_END).toBe(true)
        expect(SCREENS.find((entry) => entry.id === `fixture-${NAME}`)?.now).toBe(fixture.now)
    })

    it('fills the field with the viewed inviter, editable, keeps Skip and shows the friend offer line', async () => {
        renderInShell('invite', <InviteScreen />, {
            wrap: (node) => (
                <SetupFlowProvider masterScreenIds={setupScreenIds}>
                    <Seed>{node}</Seed>
                </SetupFlowProvider>
            ),
        })
        await waitFor(() => expect(setupState()).toBe('found'))
        await act(async () => {})

        const field = screen.getByRole('textbox', { name: k('invite.fieldLabel') })
        expect(field).toHaveValue('fulano')
        expect(field).not.toHaveAttribute('readonly')
        const footer = document.querySelector('[data-setup-footer]') as HTMLElement
        expect(within(footer).getByRole('button', { name: k('common.skip') })).toBeInTheDocument()
        const offer = k('invite.offer', { spend: 100, reward: 10, endDate: 'Jan 7' })
        expect(
            screen.getByText((_text, element) => element?.tagName === 'P' && loose(element.textContent ?? '') === offer)
        ).toBeInTheDocument()
    })
})
