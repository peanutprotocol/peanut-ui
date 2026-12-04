import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PEANUT_API_URL } from '@/constants/general.consts'
import posthog from 'posthog-js'
import { REFERRAL_SOURCES } from '@/constants/analytics.consts'
import {
    BADGE_ASSET_FALLBACKS,
    captureBadgeShare,
    captureBadgeShareShown,
    findSharedBadge,
    getBadgeDescription,
    getBadgeDisplayName,
    getBadgeIcon,
    getBadgeShareLink,
    getBadgeShareText,
    sharedBadgeArt,
    sharedBadgeCode,
} from '../badge.utils'

jest.mock('posthog-js', () => ({ capture: jest.fn() }))
const mockCapture = posthog.capture as jest.Mock

describe('backend-owned badge presentation', () => {
    // UI half of the cross-repo asset contract. BADGE_ASSET_FALLBACKS is now
    // generated from peanut-api-ts docs/badge-assets.json, so this fails when a
    // badge is added to the backend catalog without its artwork landing here.
    // The API half asserts the manifest still matches the catalog.
    it('resolves every badge asset the backend catalog declares', () => {
        const paths = Object.values(BADGE_ASSET_FALLBACKS)
        expect(paths.length).toBeGreaterThan(40)
        for (const iconPath of paths) {
            expect({ iconPath, exists: existsSync(join(process.cwd(), 'public', iconPath)) }).toEqual({
                iconPath,
                exists: true,
            })
        }
    })

    it('keeps the NAIJA and TERERE launch artwork available during catalog rolling deploys', () => {
        expect(BADGE_ASSET_FALLBACKS.NAIJA).toBe('/badges/naija.svg')
        expect(BADGE_ASSET_FALLBACKS.TERERE).toBe('/badges/terere.svg')
    })

    it('prefers the API icon URL over legacy local artwork', () => {
        expect(getBadgeIcon('WAITLIST_SKIP', '/badges/authoritative.avif')).toBe('/badges/authoritative.avif')
    })

    it('still accepts every same-origin /badges/* path the catalog serves today', () => {
        for (const iconPath of Object.values(BADGE_ASSET_FALLBACKS)) {
            expect(getBadgeIcon('FUTURE_BADGE', iconPath)).toBe(iconPath)
        }
    })

    it.each(['svg', 'png', 'webp', 'avif'])('accepts API badge art ending in .%s', (ext) => {
        const iconUrl = `${PEANUT_API_URL}/badges/art/naija-2.${ext}`
        expect(getBadgeIcon('WAITLIST_SKIP', iconUrl)).toBe(iconUrl)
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
        '/badges/../secret.svg',
        '/badges/good.svg?cache=1',
        '/badges/good.svg#fragment',
        '/badges/script.html',
        '/catalog/badge.svg',
        ' /badges/good.svg ',
    ])('rejects unsafe API icon URL %s and falls back by badge code', (iconUrl) => {
        expect(getBadgeIcon('WAITLIST_SKIP', iconUrl)).toBe(BADGE_ASSET_FALLBACKS.WAITLIST_SKIP)
    })

    it('uses generic artwork when an unknown badge carries an unsafe icon URL', () => {
        expect(getBadgeIcon('FUTURE_BADGE', 'javascript:alert(1)')).toBe(getBadgeIcon())
    })

    it('uses local artwork only when a known legacy response omits iconUrl', () => {
        expect(getBadgeIcon('WAITLIST_SKIP')).toBe(BADGE_ASSET_FALLBACKS.WAITLIST_SKIP)
    })

    it('uses generic artwork for an unknown code without an iconUrl', () => {
        expect(typeof getBadgeIcon('NOT_A_REAL_BADGE')).toBe('string')
        expect(getBadgeIcon('NOT_A_REAL_BADGE')).toBeTruthy()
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

    it('uses the badge-specific brag line for a known code (not the generic fallback) and appends the profile url', () => {
        // Copy-agnostic on purpose: assert a mapped code yields something OTHER than
        // the generic fallback, so editing a line never breaks this test.
        const mapped = getBadgeShareText('CARD_FIRST_SWIPE', 'First Swipe', url)
        const fallback = getBadgeShareText('___UNMAPPED___', 'First Swipe', url)
        expect(mapped).not.toBe(fallback)
        expect(mapped).toContain(url)
        // first-person voice — the sharer is bragging about themselves
        expect(mapped).toMatch(/\b(I|my)\b/i)
    })

    it('uses bespoke copy for the runtime English locale options path', () => {
        const text = getBadgeShareText('CARD_FIRST_SWIPE', 'First Swipe', url, {
            locale: 'en',
            localizedFallback: 'localized fallback sentinel',
        })

        expect(text).not.toContain('localized fallback sentinel')
        expect(text).toContain(url)
    })

    it('includes bespoke copy for the MANICERO badge added after the original PR', () => {
        const mapped = getBadgeShareText('MANICERO', 'Manicero', url)
        const fallback = getBadgeShareText('___UNMAPPED___', 'Manicero', url)

        expect(mapped).not.toBe(fallback)
    })

    it('falls back to a generic brag (with display name) for unknown / parked codes', () => {
        const text = getBadgeShareText('NOT_A_REAL_BADGE', 'Mystery Badge', url)
        expect(text).toContain('Mystery Badge')
        expect(text).toContain(url)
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

// TASK-22677: badge art ships on one square canvas that a slot cannot stretch.
// Mixed canvases (2048x1455 beside 2048x2048) drew art anywhere between 17px
// and 40px tall in the same 40px slot, and preserveAspectRatio="none" let any
// box without object-contain squash it. mono/skills/badges-recraft
// normalize-badge-canvas.mjs writes this shape; this keeps a hand-dropped
// file honest.
describe('badge artwork geometry', () => {
    const svgRoot = (svg: string) => svg.match(/<svg\b[^>]*>/)?.[0] ?? ''
    const svgViewBox = (root: string) => {
        const raw = root.match(/(?<![\w-])viewBox\s*=\s*"([^"]*)"/)?.[1] ?? ''
        const [, , width = 0, height = 0] = raw
            .trim()
            .split(/[\s,]+/)
            .map(Number)
        return { width, height }
    }
    const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) })

    it('ships every catalog badge on a square canvas with no preserveAspectRatio=none', () => {
        for (const iconPath of Object.values(BADGE_ASSET_FALLBACKS)) {
            const file = join(process.cwd(), 'public', iconPath)
            if (iconPath.endsWith('.svg')) {
                const root = svgRoot(readFileSync(file, 'utf8'))
                const { width, height } = svgViewBox(root)
                const stretchable = /preserveAspectRatio\s*=\s*"none"/.test(root)
                expect({ iconPath, square: width > 0 && Math.abs(width - height) < 0.01, stretchable }).toEqual({
                    iconPath,
                    square: true,
                    stretchable: false,
                })
            } else {
                const { width, height } = pngSize(readFileSync(file))
                expect({ iconPath, square: width > 0 && width === height }).toEqual({ iconPath, square: true })
            }
        }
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
        const profileBadges = [
            {
                code: 'BETA_TESTER',
                name: 'Beta Tester',
                publicDescription: "They're in the lab with us.",
                iconUrl: '/badges/beta_tester.svg',
            },
            { code: 'NO_NAME', name: '  ', publicDescription: null, iconUrl: null },
            { code: 'DEVCONNECT_BA_2025', name: 'Devconnect BA', iconUrl: null, isActive: false },
            { code: 'FIRST_INVITE', name: 'First Invite', iconUrl: null, isActive: true },
        ]

        it('shows a badge the inviter public profile lists, with its public copy and art', () => {
            expect(findSharedBadge(profileBadges, 'BETA_TESTER')).toEqual({
                code: 'BETA_TESTER',
                name: 'Beta Tester',
                publicDescription: "They're in the lab with us.",
                icon: '/badges/beta_tester.svg',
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

    it('finds preview art only for a known code, never a prototype key', () => {
        expect(sharedBadgeArt('BETA_TESTER')).toBe('/badges/beta_tester.svg')
        expect(sharedBadgeArt('NOT_A_BADGE')).toBeNull()
        expect(sharedBadgeArt('constructor')).toBeNull()
        expect(sharedBadgeArt('__proto__')).toBeNull()
        expect(sharedBadgeArt(null)).toBeNull()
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
