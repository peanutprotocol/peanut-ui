import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS, SHARE_CHANNELS } from '../analytics.consts'
import { captureShareEvent } from '@/utils/share-events.utils'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const SRC = path.join(__dirname, '..', '..')
const SHARE_EVENT_KEYS = [
    'INVITE_LINK_SHARED',
    'REFERRAL_CTA_CLICKED',
    'PROFILE_LINK_COPIED',
    'SEND_LINK_SHARED',
] as const
const SHARE_EVENT_NAMES = SHARE_EVENT_KEYS.map((key) => ANALYTICS_EVENTS[key])
// a capture of a share event by its constant or its wire name, outside captureShareEvent
const DIRECT_CAPTURE = new RegExp(
    `\\bcapture\\(\\s*(ANALYTICS_EVENTS\\.(${SHARE_EVENT_KEYS.join('|')})\\b|['"\`](${SHARE_EVENT_NAMES.join('|')})['"\`])`,
    'g'
)
// the guest's join tap on a public profile shares nothing, so it has no channel
const NOT_A_SHARE = new Set(['components/Profile/components/PublicProfile.tsx:REFERRAL_CTA_CLICKED'])

function directShareCaptures(source: string): string[] {
    return [...source.matchAll(DIRECT_CAPTURE)].map((match) => match[2] ?? match[3])
}

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full)
        return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : []
    })
}

const files = sourceFiles(SRC).map((file) => ({ name: path.relative(SRC, file), source: readFileSync(file, 'utf8') }))

describe('share channels', () => {
    it('holds unique snake_case values', () => {
        const values = Object.values(SHARE_CHANNELS)
        expect(new Set(values).size).toBe(values.length)
        values.forEach((value) => expect(value).toMatch(/^[a-z]+(_[a-z]+)*$/))
    })

    it('sends the payload it is given', () => {
        captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, { source: 'invite_modal', channel: 'copy_link' })
        expect(posthog.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_LINK_SHARED, {
            source: 'invite_modal',
            channel: 'copy_link',
        })
    })

    // typecheck fails when one of these compiles: the payload type is the guard
    it('rejects a channel outside SHARE_CHANNELS and a missing channel at compile time', () => {
        const probes = () => {
            const channel = 'whatsapp'
            // @ts-expect-error shorthand holding a value outside the list
            captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, { channel })
            // @ts-expect-error quoted key with a raw value
            captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, { channel: 'whatsapp' })
            // @ts-expect-error no channel
            captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, { source: 'invite_modal' })
            // @ts-expect-error not a share event
            captureShareEvent(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, { channel: 'qr_shown' })
        }
        expect(probes).toBeInstanceOf(Function)
    })

    it('finds a direct share capture by constant or by wire name', () => {
        expect(directShareCaptures(`posthog.capture(ANALYTICS_EVENTS.INVITE_LINK_SHARED, { source })`)).toEqual([
            'INVITE_LINK_SHARED',
        ])
        expect(directShareCaptures(`posthog.capture('profile_link_copied', { 'channel': 'whatsapp' })`)).toEqual([
            'profile_link_copied',
        ])
        expect(directShareCaptures(`captureShareEvent(ANALYTICS_EVENTS.SEND_LINK_SHARED, props)`)).toEqual([])
    })

    it('sends every share event through captureShareEvent', () => {
        const direct = files.flatMap(({ name, source }) =>
            directShareCaptures(source)
                .map((event) => `${name}:${event}`)
                .filter((hit) => !NOT_A_SHARE.has(hit))
        )
        expect(direct).toEqual([])
    })

    it('covers every share surface', () => {
        const callers = files.filter(({ source }) => /\bcaptureShareEvent\(/.test(source)).map(({ name }) => name)
        expect(callers).toEqual(
            expect.arrayContaining([
                'components/Badges/badge.utils.ts',
                'components/Global/InviteFriendsModal/index.tsx',
                'components/Global/EarlyUserDrawer/index.tsx',
                'components/Global/QRBottomDrawer/index.tsx',
                'components/Profile/components/ProfileHeader.tsx',
                'components/Request/link/views/RequestCreatedView.tsx',
                'components/Send/link/views/Success.link.send.view.tsx',
                'components/TransactionDetails/useReceiptReferralAction.ts',
            ])
        )
    })
})
