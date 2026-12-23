import { PEANUT_API_URL } from '@/constants/general.consts'
import posthog from 'posthog-js'
import { REFERRAL_SOURCES } from '@/constants/analytics.consts'
import {
    captureBadgeShare,
    captureBadgeShareShown,
    findSharedBadge,
    getBadgeDescription,
    getBadgeDisplayName,
    getBadgeIcon,
    getBadgeShareLink,
    getBadgeShareText,
    safeBadgeIconUrl,
    sharedBadgeCode,
} from '../badge.utils'

jest.mock('posthog-js', () => ({ capture: jest.fn() }))
const mockCapture = posthog.capture as jest.Mock

const API_BADGE_ART = (file: string) => `${PEANUT_API_URL}/badges/art/${file}`

describe('backend-owned badge presentation', () => {
    it.each(['svg', 'png', 'webp', 'avif'])('accepts API badge art ending in .%s', (ext) => {
        const iconUrl = API_BADGE_ART(`naija-2.${ext}`)
        expect(getBadgeIcon('WAITLIST_SKIP', iconUrl)).toBe(iconUrl)
        expect(safeBadgeIconUrl(iconUrl)).toBe(iconUrl)
    })

    it.each([
        'https://cdn.example/badges/art/naija.svg',
        `${PEANUT_API_URL}.evil.example/badges/art/naija.svg`,
        PEANUT_API_URL.replace(/\./g, 'x') + '/badges/art/naija.svg',
        PEANUT_API_URL.replace(/^https:/, 'http:') + '/badges/art/naija.svg',
        `${PEANUT_API_URL}/badges/art/naija.svg?v=1`,
        `${PEANUT_API_URL}/badges/art/naija.svg#fragment`,
        `${PEANUT_API_URL}/badges/art/../secret.svg`,
        `${PEANUT_API_URL}/badges/art/naija.gif`,
        `${PEANUT_API_URL}/badges/naija.svg`,
        `${PEANUT_API_URL}/other/art/naija.svg`,
        'https://cdn.example/badge.svg',
        'data:image/svg+xml;base64,PHN2Zy8+',
        '/badges/beta_tester.svg',
        '/badges/../secret.svg',
        '/badges/good.svg?cache=1',
        '/badges/good.svg#fragment',
        '/badges/script.html',
        '/catalog/badge.svg',
        ' /badges/good.svg ',
        'javascript:alert(1)',
    ])('rejects unsafe or local icon URL %s and falls back to generic artwork', (iconUrl) => {
        expect(safeBadgeIconUrl(iconUrl)).toBeNull()
        expect(getBadgeIcon('WAITLIST_SKIP', iconUrl)).toBe(getBadgeIcon())
    })

    it('uses generic artwork when iconUrl is missing', () => {
        expect(typeof getBadgeIcon('NOT_A_REAL_BADGE')).toBe('string')
        expect(getBadgeIcon('NOT_A_REAL_BADGE')).toBeTruthy()
        expect(getBadgeIcon('WAITLIST_SKIP')).toBe(getBadgeIcon())
        expect(getBadgeIcon(undefined)).toBe(getBadgeIcon('NOT_A_REAL_BADGE'))
    })

    it('never overrides API name or description with local catalog copy', () => {
        expect(getBadgeDisplayName('CARD_PIONEER', 'Backend Pioneer')).toBe('Backend Pioneer')
        expect(getBadgeDescription('Backend-owned description')).toBe('Backend-owned description')
    })

    it('keeps incomplete or unknown legacy responses readable without inventing copy', () => {
        expect(getBadgeDisplayName('FUTURE_BADGE', null)).toBe('FUTURE_BADGE')
        expect(getBadgeDisplayName(undefined, null)).toBe('Badge')
        expect(getBadgeDescription(null)).toBeNull()
    })
})

describe('getBadgeShareText', () => {
    const url = 'https://peanut.me/satoshi'

    it('falls back to a generic brag (with display name) when the api sends no share line in English', () => {
        const text = getBadgeShareText('NOT_A_REAL_BADGE', 'Mystery Badge', url)
        expect(text).toBe(`I just unlocked the "Mystery Badge" badge on Peanut 🥜\n\nJoin me on Peanut: ${url}`)
    })

    it('still produces shareable text when the code is undefined', () => {
        const text = getBadgeShareText(undefined, 'Some Badge', url)
        expect(text).toContain('Some Badge')
        expect(text).toContain(url)
    })

    it('uses the api share line in any locale, with the localized join line', () => {
        const options = {
            localizedFallback: 'fallback',
            shareLine: 'Gané mi primera insignia',
            joinLine: `Únete 👉 ${url}`,
        }

        expect(getBadgeShareText('CARD_FIRST_SWIPE', 'First Swipe', url, { locale: 'es-419', ...options })).toBe(
            `Gané mi primera insignia\n\nÚnete 👉 ${url}`
        )
        expect(getBadgeShareText('CARD_FIRST_SWIPE', 'First Swipe', url, { locale: 'en', ...options })).toBe(
            `Gané mi primera insignia\n\nÚnete 👉 ${url}`
        )
    })

    it('falls back to app copy when the api sends no share line', () => {
        const options = { locale: 'pt-BR', localizedFallback: 'fallback', shareLine: '  ', joinLine: 'join' }

        expect(getBadgeShareText('CARD_FIRST_SWIPE', 'First Swipe', url, options)).toBe('fallback')
    })

    it('keeps the localized generic copy outside English', () => {
        const localizedFallback = `Ganhei o selo First Swipe no Peanut!\n\n${url}`

        expect(
            getBadgeShareText('CARD_FIRST_SWIPE', 'First Swipe', url, {
                locale: 'pt-BR',
                localizedFallback,
            })
        ).toBe(localizedFallback)
    })
})

const profileBadgesForActive = [
    { code: 'BETA_TESTER', name: 'Beta Tester', iconUrl: null },
    { code: 'FIRST_INVITE', name: 'First Invite', iconUrl: null, isActive: true },
]

describe('shared badge on the invite link (TASK-25435)', () => {
    const origin = 'https://peanut.me'

    it('adds the badge code to the sharer invite link from both drawer sources', () => {
        for (const source of [REFERRAL_SOURCES.BADGE_DETAIL, REFERRAL_SOURCES.BADGE_UNLOCK]) {
            const url = new URL(getBadgeShareLink('konrad', source, origin, 'BETA_TESTER'))
            expect(url.pathname).toBe('/invite')
            expect(url.searchParams.get('code')).toBe('konrad')
            expect(url.searchParams.get('badge')).toBe('beta_tester')
            expect(url.searchParams.get('utm_content')).toBe(source)
        }
    })

    it('keeps the plain invite link without a badge, and the bare origin without a sharer', () => {
        expect(
            new URL(getBadgeShareLink('konrad', REFERRAL_SOURCES.BADGE_DETAIL, origin)).searchParams.has('badge')
        ).toBe(false)
        expect(getBadgeShareLink(undefined, REFERRAL_SOURCES.BADGE_DETAIL, origin, 'BETA_TESTER')).toBe(origin)
    })

    it('reads a link code case-insensitively and rejects values that cannot be a badge code', () => {
        expect(sharedBadgeCode('beta_tester')).toBe('BETA_TESTER')
        expect(sharedBadgeCode(' BETA_TESTER ')).toBe('BETA_TESTER')
        expect(sharedBadgeCode('')).toBeNull()
        expect(sharedBadgeCode(null)).toBeNull()
        expect(sharedBadgeCode('../etc')).toBeNull()
        expect(sharedBadgeCode('9LIVES')).toBeNull()
    })

    describe('findSharedBadge fallback', () => {
        const betaIconUrl = API_BADGE_ART('beta_tester.09487e5b3f85.svg')
        const profileBadges = [
            {
                code: 'BETA_TESTER',
                name: 'Beta Tester',
                publicDescription: "They're in the lab with us.",
                iconUrl: betaIconUrl,
            },
            { code: 'NO_NAME', name: '  ', publicDescription: null, iconUrl: null },
            { code: 'DEVCONNECT_BA_2025', name: 'Devconnect BA', iconUrl: null, isActive: false },
            { code: 'FIRST_INVITE', name: 'First Invite', iconUrl: null, isActive: true },
        ]

        it('shows a badge the inviter public profile lists, with its name and art', () => {
            expect(findSharedBadge(profileBadges, 'BETA_TESTER')).toEqual({
                code: 'BETA_TESTER',
                name: 'Beta Tester',
                icon: betaIconUrl,
            })
        })

        it('falls back for an unknown, hidden or ended code, a nameless badge, or no profile', () => {
            // the api leaves hidden badges out of the public profile, so they read as unknown here
            expect(findSharedBadge(profileBadges, 'SHHHHH')).toBeNull()
            expect(findSharedBadge(profileBadges, 'NO_NAME')).toBeNull()
            expect(findSharedBadge(profileBadges, 'DEVCONNECT_BA_2025')).toBeNull()
            expect(findSharedBadge(profileBadges, null)).toBeNull()
            expect(findSharedBadge(undefined, 'BETA_TESTER')).toBeNull()
        })
    })

    it('counts a badge as active when the profile says so or predates the field', () => {
        expect(findSharedBadge(profileBadgesForActive, 'FIRST_INVITE')?.name).toBe('First Invite')
        expect(findSharedBadge(profileBadgesForActive, 'BETA_TESTER')?.name).toBe('Beta Tester')
    })

    describe('share event payloads', () => {
        beforeEach(() => mockCapture.mockClear())

        it('the impression carries the badge code', () => {
            captureBadgeShareShown(REFERRAL_SOURCES.BADGE_DETAIL, 'konrad', 'BETA_TESTER')
            expect(mockCapture).toHaveBeenCalledWith('referral_cta_shown', {
                source: 'badge_detail',
                link_type: 'invite_code',
                badge_code: 'BETA_TESTER',
            })
        })

        it('the share click and the shared link carry the badge code', () => {
            captureBadgeShare(REFERRAL_SOURCES.BADGE_UNLOCK, null, 'FIRST_INVITE', 'copy_link')
            const expected = {
                source: 'badge_unlock',
                link_type: 'none',
                badge_code: 'FIRST_INVITE',
                channel: 'copy_link',
            }
            expect(mockCapture).toHaveBeenCalledWith('referral_cta_clicked', expected)
            expect(mockCapture).toHaveBeenCalledWith('invite_link_shared', expected)
        })
    })
})
