import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { EInviteType } from '@/services/services.types'
import { acceptedInviteCode, settlePendingInviteAttribution } from '../pending-invite-attribution'

const mockAcceptInvite = jest.fn()
const mockBindInviteToUser = jest.fn()
const mockClearInviteIfOwnedBy = jest.fn()
const mockExtendInviteForRetry = jest.fn()
const mockSettleAcceptedInviteAcquisition = jest.fn()
const mockCapture = jest.fn()
const mockCaptureException = jest.fn()
let inviteCode = 'alice'
let inviteType = EInviteType.PAYMENT_LINK

jest.mock('../invites', () => ({
    invitesApi: { acceptInvite: (...args: unknown[]) => mockAcceptInvite(...args) },
}))
jest.mock('../invite-acquisition', () => ({
    settleAcceptedInviteAcquisition: (...args: unknown[]) => mockSettleAcceptedInviteAcquisition(...args),
}))
jest.mock('@/utils/invite-stash', () => ({
    readInviteCode: () => inviteCode,
    readInviteType: () => inviteType,
    readInviteIntent: () => 'explicit',
    readInviteUserId: () => '',
    bindInviteToUser: (...args: unknown[]) => mockBindInviteToUser(...args),
    clearInviteIfOwnedBy: (...args: unknown[]) => mockClearInviteIfOwnedBy(...args),
    extendInviteForRetry: (...args: unknown[]) => mockExtendInviteForRetry(...args),
}))
jest.mock('posthog-js', () => ({ capture: (...args: unknown[]) => mockCapture(...args) }))
jest.mock('@/utils/sentry-lazy', () => ({
    captureException: (...args: unknown[]) => mockCaptureException(...args),
}))

describe('pending invite attribution', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        inviteCode = 'alice'
        inviteType = EInviteType.PAYMENT_LINK
        mockBindInviteToUser.mockReturnValue(true)
        mockClearInviteIfOwnedBy.mockReturnValue(true)
        mockSettleAcceptedInviteAcquisition.mockReturnValue({ destination: '/home', pending: [] })
    })

    it('clears the hand-off only after the referral edge is confirmed', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })

        await expect(settlePendingInviteAttribution('user-a')).resolves.toMatchObject({
            status: 'attributed',
            inviteCode: 'alice',
            inviteType: EInviteType.PAYMENT_LINK,
        })

        expect(mockAcceptInvite).toHaveBeenCalledWith('alice', EInviteType.PAYMENT_LINK)
        expect(mockClearInviteIfOwnedBy).toHaveBeenCalledWith('alice', 'user-a')
        expect(mockExtendInviteForRetry).not.toHaveBeenCalled()
        expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_ACCEPTED, {
            invite_code: 'alice',
            invite_type: EInviteType.PAYMENT_LINK,
        })
    })

    it('remembers the credited inviter for signup_completed after the stash is cleared', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })
        expect(acceptedInviteCode('user-credited')).toBe('')

        await settlePendingInviteAttribution('user-credited', 'registration')

        expect(acceptedInviteCode('user-credited')).toBe('alice')
        expect(acceptedInviteCode('user-other')).toBe('')
    })

    it('remembers no inviter when the api did not credit one', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: false,
            retryable: false,
            attributionResolved: false,
            onboardingResolved: false,
            claims: [],
        })

        await settlePendingInviteAttribution('user-refused', 'registration')

        expect(acceptedInviteCode('user-refused')).toBe('')
    })

    it('keeps the inviter for the next authenticated start after a transient failure', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: false,
            retryable: true,
            attributionResolved: false,
            onboardingResolved: false,
            claims: [],
        })

        await expect(settlePendingInviteAttribution('user-a')).resolves.toMatchObject({ status: 'retryable' })

        expect(mockClearInviteIfOwnedBy).not.toHaveBeenCalled()
        expect(mockExtendInviteForRetry).toHaveBeenCalledWith(30, { inviteCode: 'alice', userId: 'user-a' })
        expect(mockCaptureException).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ tags: { error_type: 'invite_accept_failed' } })
        )
    })

    it('clears a terminal invalid invite instead of retrying it into a future referral', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: false,
            retryable: false,
            status: 409,
            attributionResolved: false,
            onboardingResolved: false,
            claims: [],
        })

        await expect(settlePendingInviteAttribution('user-a')).resolves.toMatchObject({ status: 'terminal' })

        expect(mockClearInviteIfOwnedBy).toHaveBeenCalledWith('alice', 'user-a')
        expect(mockExtendInviteForRetry).not.toHaveBeenCalled()
        expect(mockCaptureException).not.toHaveBeenCalled()
    })

    it('settles a terminal legacy campaign without pretending it has an inviter', async () => {
        const legacyAcquisition = { campaignTag: 'founderhaus' }
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: false,
            onboardingResolved: false,
            legacyAcquisition,
            claims: [{ badgeCampaign: 'founderhaus', outcome: 'awarded' }],
        })

        await expect(settlePendingInviteAttribution('user-a')).resolves.toMatchObject({ status: 'campaign_only' })

        expect(mockSettleAcceptedInviteAcquisition).toHaveBeenCalledWith(legacyAcquisition, [
            expect.objectContaining({ badgeCampaign: 'founderhaus', outcome: 'awarded' }),
        ])
        expect(mockClearInviteIfOwnedBy).toHaveBeenCalledWith('alice', 'user-a')
        expect(mockCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_ACCEPT_FAILED, expect.anything())
        // no referral row and no accepted/failed event: before the settled
        // event this outcome left no trace at all
        expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_ATTRIBUTION_SETTLED, {
            trigger: 'session',
            status: 'campaign_only',
            invite_type: EInviteType.PAYMENT_LINK,
        })
    })

    it('de-duplicates registration and auth-provider attempts', async () => {
        let resolveAccept!: (value: unknown) => void
        mockAcceptInvite.mockReturnValue(
            new Promise((resolve) => {
                resolveAccept = resolve
            })
        )

        const registrationAttempt = settlePendingInviteAttribution('user-a')
        const authProviderAttempt = settlePendingInviteAttribution('user-a')
        expect(mockAcceptInvite).toHaveBeenCalledTimes(1)

        resolveAccept({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })

        await expect(Promise.all([registrationAttempt, authProviderAttempt])).resolves.toEqual([
            expect.objectContaining({ status: 'attributed' }),
            expect.objectContaining({ status: 'attributed' }),
        ])
        expect(mockClearInviteIfOwnedBy).toHaveBeenCalledTimes(1)
    })

    it('does not let another account join or consume the bound retry', async () => {
        let resolveAccept!: (value: unknown) => void
        mockBindInviteToUser.mockImplementation((userId: string) => userId === 'user-a')
        mockAcceptInvite.mockReturnValue(
            new Promise((resolve) => {
                resolveAccept = resolve
            })
        )

        const accountAAttempt = settlePendingInviteAttribution('user-a')
        await expect(settlePendingInviteAttribution('user-b')).resolves.toMatchObject({
            status: 'account_mismatch',
        })
        expect(mockAcceptInvite).toHaveBeenCalledTimes(1)

        resolveAccept({
            success: false,
            retryable: true,
            attributionResolved: false,
            onboardingResolved: false,
            claims: [],
        })
        await expect(accountAAttempt).resolves.toMatchObject({ status: 'retryable' })
    })
    it('reports each caller once under its own trigger when registration and the auth provider race', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })

        await Promise.all([
            settlePendingInviteAttribution('user-a', 'session'),
            settlePendingInviteAttribution('user-a', 'registration'),
        ])

        expect(mockAcceptInvite).toHaveBeenCalledTimes(1)
        const settled = mockCapture.mock.calls.filter(
            ([event]) => event === ANALYTICS_EVENTS.INVITE_ATTRIBUTION_SETTLED
        )
        expect(settled.map(([, properties]) => properties)).toEqual([
            { trigger: 'session', status: 'attributed', invite_type: EInviteType.PAYMENT_LINK },
            { trigger: 'registration', status: 'attributed', invite_type: EInviteType.PAYMENT_LINK },
        ])
    })

    it('reports an invite bound to another account instead of dropping it silently', async () => {
        mockBindInviteToUser.mockReturnValue(false)

        await expect(settlePendingInviteAttribution('user-b', 'registration')).resolves.toMatchObject({
            status: 'account_mismatch',
        })

        expect(mockAcceptInvite).not.toHaveBeenCalled()
        expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_ATTRIBUTION_SETTLED, {
            trigger: 'registration',
            status: 'account_mismatch',
        })
    })

    it('reports a registration that found no invite, but not an ordinary app start', async () => {
        inviteCode = ''

        await settlePendingInviteAttribution('user-without-invite', 'session')
        expect(mockCapture).not.toHaveBeenCalled()

        await settlePendingInviteAttribution('user-without-invite', 'registration')
        expect(mockCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_ATTRIBUTION_SETTLED, {
            trigger: 'registration',
            status: 'none',
        })
    })
    it('reports the referral the auth provider already settled, not `none`, when registration runs after it', async () => {
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })

        // the session hydrates first and settles while registration still awaits other work
        await settlePendingInviteAttribution('user-session-first', 'session')
        inviteCode = '' // the confirmed accept cleared the stash

        await expect(settlePendingInviteAttribution('user-session-first', 'registration')).resolves.toMatchObject({
            status: 'attributed',
        })
        expect(mockAcceptInvite).toHaveBeenCalledTimes(1)
        expect(mockCapture).toHaveBeenLastCalledWith(ANALYTICS_EVENTS.INVITE_ATTRIBUTION_SETTLED, {
            trigger: 'registration',
            status: 'attributed',
            invite_type: EInviteType.PAYMENT_LINK,
        })
    })

    // PostHog 01a27027 / 01a27297: an existing user who tapped their own shared invite link
    // must clear it silently instead of calling POST /invites/accept and emitting a 400 failure.
    it.each(['alice', 'ALICE', '@alice', 'ALICEINVITESYOU610'])(
        'drops a self-invite (%s) without calling the api or emitting invite_accept_failed',
        async (selfCode) => {
            inviteCode = selfCode

            const outcome = await settlePendingInviteAttribution('user-self', 'session', { username: 'alice' })

            expect(outcome).toEqual({ status: 'none' })
            expect(mockAcceptInvite).not.toHaveBeenCalled()
            expect(mockClearInviteIfOwnedBy).toHaveBeenCalledWith(selfCode, 'user-self')
            expect(mockCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_ACCEPT_FAILED, expect.anything())
        }
    )

    it('still accepts a different user invite when username is provided', async () => {
        inviteCode = 'bob'
        mockAcceptInvite.mockResolvedValue({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })

        const outcome = await settlePendingInviteAttribution('user-alice', 'session', { username: 'alice' })

        expect(outcome.status).toBe('attributed')
        expect(mockAcceptInvite).toHaveBeenCalledWith('bob', EInviteType.PAYMENT_LINK)
    })
})
