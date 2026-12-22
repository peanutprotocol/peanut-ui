jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { disableDemoMode, isDemoMode } from '@/utils/demo'
import { isCapacitor } from '@/utils/capacitor'
import { invitesApi } from '../invites'
import { EInviteType } from '../services.types'
import { serverFetch } from '@/utils/api-fetch'
import { validateInviteCode } from '@/app/actions/invites'
import { settleAcceptedInviteAcquisition } from '../invite-acquisition'
import { clearPendingBadgeCampaigns, getPendingBadgeCampaigns } from '@/components/Invites/badge-campaign-context'

jest.mock('@/utils/capacitor', () => ({ isCapacitor: jest.fn(() => true) }))

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))
jest.mock('@/app/actions/invites', () => ({ validateInviteCode: jest.fn() }))

const mockServerFetch = serverFetch as jest.MockedFunction<typeof serverFetch>
const mockValidateInviteCode = validateInviteCode as jest.MockedFunction<typeof validateInviteCode>

function response(status: number, body: unknown): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: jest.fn().mockResolvedValue(body),
    } as unknown as Response
}

describe('invite attribution contract', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        clearPendingBadgeCampaigns()
        disableDemoMode()
    })

    afterAll(() => clearPendingBadgeCampaigns())

    it('validates an inviter named demo without enabling demo mode, including on native', async () => {
        expect(isCapacitor()).toBe(true)
        mockValidateInviteCode.mockResolvedValue({
            data: {
                success: true,
                attributionResolved: true,
                onboardingResolved: true,
                username: 'demo',
                referralOfferEligible: false,
            },
        })
        const result = await invitesApi.validateInviteCode(' @Demo ')
        expect(mockValidateInviteCode).toHaveBeenCalledWith('demo', undefined)
        expect(result.success).toBe(true)
        expect(isDemoMode()).toBe(false)
    })

    it("passes the friend's country to validation and reads the api's offer answer", async () => {
        mockValidateInviteCode.mockResolvedValue({
            data: {
                success: true,
                attributionResolved: true,
                onboardingResolved: true,
                username: 'mike',
                referralOfferEligible: true,
            },
        })
        const result = await invitesApi.validateInviteCode('mike', 'AR')
        expect(mockValidateInviteCode).toHaveBeenCalledWith('mike', 'AR')
        expect(result.referralOfferEligible).toBe(true)
    })

    it('tells the pages that a code belongs to the company account', async () => {
        mockValidateInviteCode.mockResolvedValue({
            data: {
                success: true,
                attributionResolved: true,
                onboardingResolved: true,
                username: 'squirrel',
                isSystemInvite: true,
                referralOfferEligible: false,
            },
        })
        expect((await invitesApi.validateInviteCode('SQUIRRELINVITESYOU')).isSystemInvite).toBe(true)
    })

    it('normalizes and submits inviter attribution without campaign acquisition fields', async () => {
        mockServerFetch.mockResolvedValue(
            response(200, {
                message: 'Invite accepted',
                attributionResolved: true,
                onboardingResolved: true,
                claims: [],
            })
        )

        await invitesApi.acceptInvite(' @Juanacervio ', EInviteType.PAYMENT_LINK)

        expect(mockServerFetch).toHaveBeenCalledWith('/invites/accept', {
            method: 'POST',
            body: JSON.stringify({ inviteCode: 'juanacervio', type: EInviteType.PAYMENT_LINK }),
        })
        const body = JSON.parse(String(mockServerFetch.mock.calls[0][1]?.body))
        expect(body).not.toHaveProperty('campaignTag')
        expect(body).not.toHaveProperty('campaignTags')
    })

    it('forwards a published send-link campaign tag as a field separate from inviter attribution', async () => {
        mockServerFetch.mockResolvedValue(
            response(200, {
                message: 'Invite accepted',
                attributionResolved: true,
                onboardingResolved: true,
                claims: [{ campaignTag: 'devconnect_ba_2025', outcome: 'awarded' }],
            })
        )

        await invitesApi.acceptInvite('alice', EInviteType.PAYMENT_LINK, 'devconnect_ba_2025')

        expect(JSON.parse(String(mockServerFetch.mock.calls[0][1]?.body))).toEqual({
            inviteCode: 'alice',
            type: EInviteType.PAYMENT_LINK,
            campaignTag: 'devconnect_ba_2025',
        })
    })

    it('consumes the typed legacy acquisition and matching accept-time claim', async () => {
        mockServerFetch.mockResolvedValue(
            response(409, {
                message: 'Campaign processed without invite attribution',
                attributionResolved: false,
                onboardingResolved: false,
                legacyAcquisition: {
                    campaignTag: 'offramp',
                    fallback: 'normal_app',
                    destination: 'offramp_migration',
                },
                claims: [
                    {
                        campaignTag: 'offramp',
                        badgeCode: 'OFFRAMP_USER',
                        outcome: 'already_owned',
                        capabilities: [],
                    },
                ],
            })
        )

        const result = await invitesApi.acceptInvite('offramp', EInviteType.PAYMENT_LINK)

        expect(result).toMatchObject({
            success: true,
            attributionResolved: false,
            onboardingResolved: false,
            legacyAcquisition: { campaignTag: 'offramp' },
            claims: [{ badgeCampaign: 'offramp', outcome: 'already_owned' }],
        })
        expect(settleAcceptedInviteAcquisition(result.legacyAcquisition!, result.claims)).toEqual({
            destination: '/home',
            pending: [],
        })
        expect(getPendingBadgeCampaigns()).toEqual([])
    })

    it('keeps an untyped HTTP 409 as a transport failure', async () => {
        mockServerFetch.mockResolvedValue(response(409, { error: 'Invite code is not valid' }))

        await expect(invitesApi.acceptInvite('not-an-invite', EInviteType.PAYMENT_LINK)).resolves.toEqual({
            success: false,
            retryable: false,
            status: 409,
            attributionResolved: false,
            onboardingResolved: false,
            claims: [],
        })
    })

    it('keeps network, 5xx, and transient throttling failures retryable', async () => {
        mockServerFetch.mockResolvedValueOnce(response(503, { error: 'Unavailable' }))
        await expect(invitesApi.acceptInvite('alice', EInviteType.PAYMENT_LINK)).resolves.toMatchObject({
            success: false,
            retryable: true,
            status: 503,
        })

        mockServerFetch.mockRejectedValueOnce(new TypeError('fetch failed'))
        await expect(invitesApi.acceptInvite('alice', EInviteType.PAYMENT_LINK)).resolves.toMatchObject({
            success: false,
            retryable: true,
        })

        mockServerFetch.mockResolvedValueOnce(response(429, { error: 'Rate limited' }))
        await expect(invitesApi.acceptInvite('alice', EInviteType.PAYMENT_LINK)).resolves.toMatchObject({
            success: false,
            retryable: true,
            status: 429,
        })
    })

    it('supports a pre-discriminator HTTP 200 accept response', async () => {
        mockServerFetch.mockResolvedValue(response(200, { message: 'Invite accepted', claims: [] }))

        await expect(invitesApi.acceptInvite('legacy-invite', EInviteType.PAYMENT_LINK)).resolves.toMatchObject({
            success: true,
            attributionResolved: true,
            onboardingResolved: true,
            claims: [],
        })
    })

    it('falls back normally when an accept-time compatibility claim is missing', async () => {
        mockServerFetch.mockResolvedValue(
            response(200, {
                message: 'Invite accepted',
                attributionResolved: false,
                onboardingResolved: false,
                legacyAcquisition: {
                    campaignTag: 'offramp',
                    fallback: 'normal_app',
                    destination: 'offramp_migration',
                },
                claims: [],
            })
        )

        const result = await invitesApi.acceptInvite('offramp', EInviteType.PAYMENT_LINK)

        expect(result.claims).toEqual([{ badgeCampaign: 'offramp', outcome: 'retryable_error' }])
        expect(settleAcceptedInviteAcquisition(result.legacyAcquisition!, result.claims)).toEqual({
            destination: '/home',
            pending: ['offramp'],
        })
        expect(getPendingBadgeCampaigns()).toEqual(['offramp'])
    })

    it('preserves the typed legacy campaign identity from invite validation', async () => {
        // the server action is the parse boundary; it already reduced the wire
        // descriptor to the campaign identity (destinations retired, TASK-21226)
        mockValidateInviteCode.mockResolvedValue({
            data: {
                success: true,
                attributionResolved: false,
                onboardingResolved: false,
                username: 'peanut',
                legacyAcquisition: { campaignTag: 'offramp' },
                referralOfferEligible: false,
            },
        })

        await expect(invitesApi.validateInviteCode('offramp')).resolves.toEqual({
            success: true,
            attributionResolved: false,
            onboardingResolved: false,
            username: 'peanut',
            legacyAcquisition: { campaignTag: 'offramp' },
            referralOfferEligible: false,
        })
    })

    it('lets explicit false discriminators override a successful HTTP 200', async () => {
        mockServerFetch.mockResolvedValue(
            response(200, {
                message: 'Campaign processed without invite attribution',
                attributionResolved: false,
                onboardingResolved: false,
                legacyAcquisition: {
                    campaignTag: 'offramp',
                    fallback: 'normal_app',
                    destination: 'offramp_migration',
                },
                claims: [
                    {
                        campaignTag: 'offramp',
                        badgeCode: 'OFFRAMP_USER',
                        outcome: 'awarded',
                        capabilities: [],
                    },
                ],
            })
        )

        await expect(invitesApi.acceptInvite('offramp', EInviteType.PAYMENT_LINK)).resolves.toMatchObject({
            success: true,
            attributionResolved: false,
            onboardingResolved: false,
            claims: [{ badgeCampaign: 'offramp', outcome: 'awarded' }],
        })
    })
})
