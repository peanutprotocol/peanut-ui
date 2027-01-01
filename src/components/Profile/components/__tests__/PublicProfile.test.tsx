let mockRequestContact: any = { data: null, isLoading: false, isError: false }
jest.mock('@/hooks/useRequestContact', () => ({ useRequestContact: () => mockRequestContact }))
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import posthog from 'posthog-js'
import PublicProfile from '../PublicProfile'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import type { Person } from '@/lib/person/person.types'
import { IntlWrapper } from '@/test-utils/intl'
import { __testing as safeBackTesting } from '@/hooks/useSafeBack'
import en from '@/i18n/app/messages/en.json'

const mockPush = jest.fn()
const mockBack = jest.fn()
const mockStashInvite = jest.fn()
const mockGetByUsername = jest.fn()
const mockValidateInviteCode = jest.fn()
const mockInterceptGuestCta = jest.fn((_handoff?: unknown) => false)
const mockUseUserInteractions = jest.fn()
let mockAuth: {
    user: null | { user: { username: string; userId?: string; hasAppAccess: boolean } }
    isFetchingUser: boolean
}

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))
jest.mock('@/services/users', () => ({ usersApi: { getByUsername: (u: string) => mockGetByUsername(u) } }))
// The language api-fetch sends as Accept-Language, which keys the profile cache.
let mockAppLocale: string | null = null
jest.mock('@/i18n/app/locale-store', () => ({
    ...jest.requireActual('@/i18n/app/locale-store'),
    currentAppLocale: () => mockAppLocale,
}))
jest.mock('@/hooks/useUserInteractions', () => ({
    useUserInteractions: (ids: string[]) => mockUseUserInteractions(ids),
}))
jest.mock('@/services/invites', () => ({
    invitesApi: { validateInviteCode: (c: string) => mockValidateInviteCode(c) },
}))
jest.mock('@/hooks/useGuestStoreHandoff', () => ({
    useGuestStoreHandoff: () => ({
        interceptGuestCta: (handoff?: unknown) => mockInterceptGuestCta(handoff),
        storeHandoffModal: <div data-testid="store-handoff" />,
    }),
}))
jest.mock('@/utils/invite-stash', () => ({
    stashInvite: (...args: unknown[]) => mockStashInvite(...args),
}))
jest.mock('@/utils/general.utils', () => {
    const actual = jest.requireActual('@/utils/general.utils')
    return { ...actual }
})
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

// Stubbed neighbours — this suite is about the guest door, back navigation and
// the prior-transfer indicator, not the page furniture.
jest.mock('../ProfileHeader', () => ({
    __esModule: true,
    default: ({ haveSentMoneyToUser, person }: { haveSentMoneyToUser?: boolean; person?: Person | null }) => (
        <div
            data-testid="profile-header"
            data-sent-money={String(!!haveSentMoneyToUser)}
            data-avatar-key={person?.avatarKey ?? ''}
        />
    ),
}))
jest.mock('@/components/Badges/BadgesRow', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Home/HomeHistory', () => ({
    __esModule: true,
    default: () => <div data-testid="activity-buffer" />,
}))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ onPrev }: { onPrev?: () => void }) =>
        onPrev ? <button data-testid="nav-back" onClick={onPrev} /> : null,
}))
// Renders children when open so the guest Request-gate drawer (the second
// crediting door) is assertable.
jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
        open ? <div data-testid="invite-drawer">{children}</div> : null,
    DrawerContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    DrawerHeader: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    DrawerTitle: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
    DrawerDescription: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
}))
jest.mock('@/components/0_Bruddle/IconBubble', () => ({ IconBubble: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({ children, onClick, disabled }: ComponentProps<'button'>) => (
        <button onClick={onClick} disabled={disabled}>
            {children}
        </button>
    ),
}))

const JOIN_CTA = en.profile.publicProfile.joinCta

// usePerson caches by username, so every test gets a client of its own
let queryClient: QueryClient
const Providers = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
        <IntlWrapper>{children}</IntlWrapper>
    </QueryClientProvider>
)
const renderProfile = (ui: ReactElement) => render(ui, { wrapper: Providers })

type ValidateResult = {
    success: boolean
    attributionResolved: boolean
    onboardingResolved: boolean
    username: string
}

const unresolvable: ValidateResult = {
    success: true,
    attributionResolved: false,
    onboardingResolved: false,
    username: '',
}
const resolvesToMaria: ValidateResult = {
    success: true,
    attributionResolved: true,
    onboardingResolved: true,
    username: 'maria',
}

// A validation the test settles by hand, so the ordering between the store
// handoff and the awaited response is assertable.
const deferValidation = () => {
    let settle: (result: ValidateResult) => void = () => {}
    const promise = new Promise<ValidateResult>((resolve) => {
        settle = resolve
    })
    mockValidateInviteCode.mockReturnValue(promise)
    return settle
}

beforeEach(() => {
    jest.clearAllMocks()
    queryClient = new QueryClient()
    safeBackTesting.reset()
    mockAuth = { user: null, isFetchingUser: false }
    mockInterceptGuestCta.mockReturnValue(false)
    mockGetByUsername.mockResolvedValue(null)
    mockUseUserInteractions.mockReturnValue({ interactions: {}, isLoading: false, isError: false })
    // the door validates before persisting; default = resolvable inviter
    mockValidateInviteCode.mockResolvedValue({
        success: true,
        attributionResolved: true,
        onboardingResolved: true,
        username: 'satoshi',
    })
})

describe('PublicProfile guest door', () => {
    it('credits the profile owner and routes the guest into /invite', async () => {
        renderProfile(<PublicProfile username="Satoshi" />)

        expect(
            await screen.findByText(en.profile.publicProfile.invitedLine.replace('{username}', 'Satoshi'))
        ).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: JOIN_CTA }))

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/invite?code=satoshi'))
        expect(mockValidateInviteCode).toHaveBeenCalledWith('satoshi')
        expect(mockStashInvite).toHaveBeenCalledWith('satoshi', 'DIRECT')
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED, {
            source: REFERRAL_SOURCES.PUBLIC_PROFILE_GUEST,
            link_type: 'invite_code',
        })
    })

    it('keeps Join disabled until the owner check answers, so a quick tap never hands off an earlier inviter', async () => {
        mockInterceptGuestCta.mockReturnValue(true)
        const settleValidation = deferValidation()
        renderProfile(<PublicProfile username="Satoshi" />)

        // buildDeferredPayload falls back to the invite stash when the hand-off names no inviter
        fireEvent.click(await screen.findByRole('button', { name: JOIN_CTA }))
        expect(mockInterceptGuestCta).not.toHaveBeenCalled()

        settleValidation({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'satoshi',
        })
        await waitFor(() => expect(screen.getByRole('button', { name: JOIN_CTA })).toBeEnabled())
        fireEvent.click(screen.getByRole('button', { name: JOIN_CTA }))

        expect(mockInterceptGuestCta).toHaveBeenCalledWith({ invite: 'satoshi' })
        // the hand-off opens `_blank`, so this tab lives on and the cookie lands
        await waitFor(() => expect(mockStashInvite).toHaveBeenCalledWith('satoshi', 'DIRECT'))
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED, {
            source: REFERRAL_SOURCES.PUBLIC_PROFILE_GUEST,
            link_type: 'invite_code',
        })
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('names the owner as inviter in the store hand-off once the owner check has passed', async () => {
        mockInterceptGuestCta.mockReturnValue(true)
        renderProfile(<PublicProfile username="Satoshi" />)
        await waitFor(() => expect(mockValidateInviteCode).toHaveBeenCalledWith('satoshi'))
        // let the check settle before the tap
        await act(async () => {})

        fireEvent.click(await screen.findByRole('button', { name: JOIN_CTA }))

        expect(mockInterceptGuestCta).toHaveBeenCalledWith({ invite: 'satoshi' })
    })

    it('sends no inviter in the hand-off when the code resolves to someone else', async () => {
        mockInterceptGuestCta.mockReturnValue(true)
        mockValidateInviteCode.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            username: 'squirrel',
        })
        renderProfile(<PublicProfile username="Satoshi" />)
        await waitFor(() => expect(mockValidateInviteCode).toHaveBeenCalled())
        await act(async () => {})

        fireEvent.click(await screen.findByRole('button', { name: JOIN_CTA }))

        expect(mockInterceptGuestCta).toHaveBeenCalledWith(undefined)
        await waitFor(() => expect(posthog.capture).toHaveBeenCalled())
        expect(mockStashInvite).not.toHaveBeenCalled()
    })

    it('sends the guest to /invite instead of the store when the owner check failed, so no stashed inviter rides', async () => {
        mockInterceptGuestCta.mockReturnValue(true)
        mockValidateInviteCode.mockRejectedValue(new Error('network down'))
        renderProfile(<PublicProfile username="Satoshi" />)
        await waitFor(() => expect(screen.getByRole('button', { name: JOIN_CTA })).toBeEnabled())

        fireEvent.click(screen.getByRole('button', { name: JOIN_CTA }))

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/invite?code=satoshi'))
        expect(mockInterceptGuestCta).not.toHaveBeenCalled()
        expect(mockStashInvite).not.toHaveBeenCalled()
    })

    it('discards the Activity buffer if the signed-in viewer changes on the same profile', async () => {
        mockAuth = { user: { user: { username: 'hal', userId: 'a', hasAppAccess: true } }, isFetchingUser: false }
        const view = renderProfile(<PublicProfile username="satoshi" isLoggedIn />)
        const previous = await screen.findByTestId('activity-buffer')
        mockAuth = { user: { user: { username: 'satoshi', userId: 'b', hasAppAccess: true } }, isFetchingUser: false }
        view.rerender(<PublicProfile username="satoshi" isLoggedIn />)
        expect(screen.getByTestId('activity-buffer')).not.toBe(previous)
    })

    it('shows no join cta to a logged-in visitor', async () => {
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: true } }, isFetchingUser: false }
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)

        expect(await screen.findByRole('button', { name: en.navigation.send })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: JOIN_CTA })).not.toBeInTheDocument()
        expect(posthog.capture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, expect.anything())
    })

    it('routes a registered user directly even when a cached legacy access flag is false', async () => {
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: false } }, isFetchingUser: false }
        mockRequestContact = { data: { relationshipTypes: ['received_money'] }, isLoading: false, isError: false }
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)

        fireEvent.click(await screen.findByRole('button', { name: en.navigation.request }))

        expect(mockPush).toHaveBeenCalledWith('/request/satoshi')
        expect(screen.queryByTestId('invite-drawer')).not.toBeInTheDocument()
    })

    it('holds the impression back until auth has settled', async () => {
        mockAuth = { user: null, isFetchingUser: true }
        renderProfile(<PublicProfile username="satoshi" />)

        await screen.findByRole('button', { name: JOIN_CTA })
        expect(posthog.capture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, expect.anything())
    })

    it('fires the referral impression, stamped with the owner as inviter, once auth has settled on a guest', async () => {
        renderProfile(<PublicProfile username="Satoshi" />)

        await screen.findByRole('button', { name: JOIN_CTA })
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
            source: REFERRAL_SOURCES.PUBLIC_PROFILE_GUEST,
            link_type: 'invite_code',
            inviter_username: 'satoshi',
        })
    })

    it('routes a guest through the crediting door from the Request-gate drawer too', async () => {
        renderProfile(<PublicProfile username="Satoshi" />)

        // Request opens the invite-gate drawer for guests — it must offer the
        // same crediting door as the join card, not the old beg-for-an-invite
        // dead end.
        fireEvent.click(await screen.findByRole('button', { name: en.navigation.request }))
        const drawer = await screen.findByTestId('invite-drawer')
        expect(drawer).toHaveTextContent(en.profile.publicProfile.invitedLine.replace('{username}', 'Satoshi'))

        const joinButtons = screen.getAllByRole('button', { name: JOIN_CTA })
        fireEvent.click(joinButtons[joinButtons.length - 1])

        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/invite?code=satoshi'))
        expect(mockStashInvite).toHaveBeenCalledWith('satoshi', 'DIRECT')
    })

    // Three ways a code fails to credit. All three still navigate — /invite owns
    // the messaging — but a poisoned cookie outlives this page (PR #2346 shape),
    // so none of them may write one. `null` = the validation call itself fails.
    test.each([
        ['the backend cannot resolve it', 'Satoshi', 'satoshi', unresolvable],
        // the API's typo-fallback resolves a waitlisted `maria23` to real user `maria`
        ['it resolves to somebody other than the profile owner', 'Maria23', 'maria23', resolvesToMaria],
        ['the validation call itself fails', 'Satoshi', 'satoshi', null],
    ] as Array<[string, string, string, ValidateResult | null]>)(
        'navigates without a cookie when %s',
        async (_label, profileUsername, expectedCode, validation) => {
            if (validation) mockValidateInviteCode.mockResolvedValue(validation)
            else mockValidateInviteCode.mockRejectedValue(new Error('network down'))
            renderProfile(<PublicProfile username={profileUsername} />)
            await waitFor(() => expect(screen.getByRole('button', { name: JOIN_CTA })).toBeEnabled())

            fireEvent.click(screen.getByRole('button', { name: JOIN_CTA }))

            await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/invite?code=${expectedCode}`))
            expect(mockStashInvite).not.toHaveBeenCalled()
            expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED, {
                source: REFERRAL_SOURCES.PUBLIC_PROFILE_GUEST,
                link_type: 'none',
            })
        }
    )
})

// The "sent money before" badge comes from the interaction-status endpoint (the
// complete source — send-link claims included), never from the profile payload's
// narrow received-from-you sum (TASK-21929).
describe('PublicProfile prior-transfer indicator', () => {
    beforeEach(() => {
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: true } }, isFetchingUser: false }
        mockGetByUsername.mockResolvedValue({ userId: 'user-1', username: 'satoshi' })
    })

    it('shows the indicator when interaction status reports a prior transfer', async () => {
        mockUseUserInteractions.mockReturnValue({
            interactions: { 'user-1': true },
            isLoading: false,
            isError: false,
        })
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)

        await waitFor(() => expect(screen.getByTestId('profile-header')).toHaveAttribute('data-sent-money', 'true'))
        expect(mockUseUserInteractions).toHaveBeenLastCalledWith(['user-1'])
    })

    it('stays neutral while the interaction query is loading', async () => {
        mockUseUserInteractions.mockReturnValue({ interactions: {}, isLoading: true, isError: false })
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)

        await waitFor(() => expect(mockUseUserInteractions).toHaveBeenLastCalledWith(['user-1']))
        expect(screen.getByTestId('profile-header')).toHaveAttribute('data-sent-money', 'false')
    })

    it('never queries interaction status for guests', async () => {
        mockAuth = { user: null, isFetchingUser: false }
        renderProfile(<PublicProfile username="satoshi" />)

        await screen.findByRole('button', { name: JOIN_CTA })
        expect(mockUseUserInteractions).toHaveBeenLastCalledWith([])
    })
})

// TASK-22625: the profile owner's picked avatar comes from the same
// getByUsername payload the rest of the header already reads.
describe('PublicProfile avatar', () => {
    beforeEach(() => {
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: true } }, isFetchingUser: false }
    })

    it('hands the profile owner pick to the header', async () => {
        mockGetByUsername.mockResolvedValue({ userId: 'user-1', username: 'satoshi', avatarKey: 'basic.frog' })
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)

        await waitFor(() =>
            expect(screen.getByTestId('profile-header')).toHaveAttribute('data-avatar-key', 'basic.frog')
        )
    })

    it('hands null through when the owner has no pick', async () => {
        mockGetByUsername.mockResolvedValue({ userId: 'user-1', username: 'satoshi' })
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)

        await waitFor(() => expect(mockGetByUsername).toHaveBeenCalled())
        expect(screen.getByTestId('profile-header')).toHaveAttribute('data-avatar-key', '')
    })
})

// The [...recipient] route reuses this component across profile navigations.
describe('PublicProfile avatar across navigations', () => {
    beforeEach(() => {
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: true } }, isFetchingUser: false }
    })

    it('never wears the previous profile owner avatar, not even for one render', async () => {
        mockGetByUsername.mockResolvedValue({ userId: 'user-1', username: 'satoshi', avatarKey: 'basic.frog' })
        const { rerender } = renderProfile(<PublicProfile username="satoshi" isLoggedIn />)
        await waitFor(() =>
            expect(screen.getByTestId('profile-header')).toHaveAttribute('data-avatar-key', 'basic.frog')
        )

        // second profile: never resolves, so the loaded avatar can only be
        // excluded by the username it was loaded for — an effect-time reset
        // would already have painted one render of the first owner's pick.
        mockGetByUsername.mockReturnValue(new Promise(() => {}))
        rerender(<PublicProfile username="nakamoto" isLoggedIn />)

        expect(screen.getByTestId('profile-header')).toHaveAttribute('data-avatar-key', '')
    })

    it('shows the second owner pick once it lands', async () => {
        mockGetByUsername.mockResolvedValue({ userId: 'user-1', username: 'satoshi', avatarKey: 'basic.frog' })
        const { rerender } = renderProfile(<PublicProfile username="satoshi" isLoggedIn />)
        await waitFor(() =>
            expect(screen.getByTestId('profile-header')).toHaveAttribute('data-avatar-key', 'basic.frog')
        )

        mockGetByUsername.mockResolvedValue({ userId: 'user-2', username: 'nakamoto', avatarKey: 'basic.star' })
        rerender(<PublicProfile username="nakamoto" isLoggedIn />)

        await waitFor(() =>
            expect(screen.getByTestId('profile-header')).toHaveAttribute('data-avatar-key', 'basic.star')
        )
    })
})

// The api localizes badge copy: a language change refetches the profile, and
// the first render does not fetch twice.
describe('PublicProfile language change', () => {
    const inLocale = (locale: 'en' | 'es-419') => (
        <NextIntlClientProvider locale={locale} messages={en} timeZone="UTC">
            <PublicProfile username="satoshi" isLoggedIn />
        </NextIntlClientProvider>
    )

    beforeEach(() => {
        mockAppLocale = 'en'
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: true } }, isFetchingUser: false }
        mockGetByUsername.mockResolvedValue({ userId: 'user-1', username: 'satoshi' })
    })

    afterEach(() => {
        mockAppLocale = null
    })

    it('refetches the profile when the language changes', async () => {
        const { rerender } = renderProfile(inLocale('en'))
        await waitFor(() => expect(mockGetByUsername).toHaveBeenCalledTimes(1))

        mockAppLocale = 'es-419'
        rerender(inLocale('es-419'))

        await waitFor(() => expect(mockGetByUsername).toHaveBeenCalledTimes(2))
    })

    it('refetches a profile cached before a language change made on another screen', async () => {
        const first = renderProfile(inLocale('en'))
        await waitFor(() => expect(mockGetByUsername).toHaveBeenCalledTimes(1))
        first.unmount()

        // the settings page changes the language while no profile is mounted
        mockAppLocale = 'es-419'
        renderProfile(inLocale('es-419'))

        await waitFor(() => expect(mockGetByUsername).toHaveBeenCalledTimes(2))
    })

    it('fetches once when the language stays the same', async () => {
        const { rerender } = renderProfile(inLocale('en'))
        await waitFor(() => expect(mockGetByUsername).toHaveBeenCalledTimes(1))

        rerender(inLocale('en'))

        await waitFor(() => expect(screen.getByTestId('profile-header')).toBeInTheDocument())
        expect(mockGetByUsername).toHaveBeenCalledTimes(1)
    })
})

describe('PublicProfile back navigation', () => {
    beforeEach(() => {
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: true } }, isFetchingUser: false }
    })

    it('falls back to /home on a cold deep-link (no in-app history)', async () => {
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)

        fireEvent.click(await screen.findByTestId('nav-back'))
        expect(mockPush).toHaveBeenCalledWith('/home')
        expect(mockBack).not.toHaveBeenCalled()
    })

    it('returns through in-app history when it exists (Rewards → profile → back)', async () => {
        window.history.pushState({}, '', '/satoshi')
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)

        fireEvent.click(await screen.findByTestId('nav-back'))
        expect(mockBack).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()
    })
})

describe('PublicProfile request eligibility', () => {
    beforeEach(() => {
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: true } }, isFetchingUser: false }
    })

    it('disables Request for a non-money contact without disabling Send', async () => {
        mockRequestContact = { data: null, isLoading: false, isError: false }
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)
        expect(await screen.findByRole('button', { name: en.navigation.request })).toBeDisabled()
        expect(screen.getByRole('button', { name: en.navigation.send })).not.toBeDisabled()
        expect(screen.getByText(/You can only request money/)).toBeInTheDocument()
    })

    it('keeps money-contact restrictions without restoring the removed invite gate', async () => {
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: false } }, isFetchingUser: false }
        mockRequestContact = { data: null, isLoading: false, isError: false }
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)
        expect(await screen.findByRole('button', { name: en.navigation.request })).toBeDisabled()
        expect(screen.getByRole('button', { name: en.navigation.send })).not.toBeDisabled()
        expect(screen.queryByTestId('invite-drawer')).not.toBeInTheDocument()
        expect(screen.getByText(/You can only request money/)).toBeInTheDocument()
    })

    it('allows Request for a received-money contact even without a sent-money badge', async () => {
        mockAuth = { user: { user: { username: 'hal', hasAppAccess: false } }, isFetchingUser: false }
        mockRequestContact = { data: { relationshipTypes: ['received_money'] }, isLoading: false, isError: false }
        mockUseUserInteractions.mockReturnValue({ interactions: {}, isLoading: false, isError: false })
        renderProfile(<PublicProfile username="satoshi" isLoggedIn />)
        fireEvent.click(await screen.findByRole('button', { name: en.navigation.request }))
        expect(mockPush).toHaveBeenCalledWith('/request/satoshi')
    })
})
