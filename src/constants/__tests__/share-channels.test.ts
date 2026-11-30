import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'
import { SHARE_CHANNELS } from '../analytics.consts'

const SRC = path.join(__dirname, '..', '..')
const SHARE_EVENTS =
    /ANALYTICS_EVENTS\.(INVITE_LINK_SHARED|REFERRAL_CTA_CLICKED|REFERRAL_CTA_SHOWN|PROFILE_LINK_COPIED)\b/

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full)
        return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : []
    })
}

const shareEventFiles = sourceFiles(SRC).filter((file) => SHARE_EVENTS.test(readFileSync(file, 'utf8')))

describe('share channels', () => {
    it('holds unique snake_case values', () => {
        const values = Object.values(SHARE_CHANNELS)
        expect(new Set(values).size).toBe(values.length)
        values.forEach((value) => expect(value).toMatch(/^[a-z]+(_[a-z]+)*$/))
    })

    it('covers the surfaces that send share events', () => {
        const names = shareEventFiles.map((file) => path.relative(SRC, file))
        expect(names).toEqual(
            expect.arrayContaining([
                'components/Badges/badge.utils.ts',
                'components/Global/InviteFriendsModal/index.tsx',
                'components/Global/EarlyUserDrawer/index.tsx',
                'components/Profile/components/ProfileHeader.tsx',
                'components/TransactionDetails/useReceiptReferralAction.ts',
            ])
        )
    })

    // the share hook hands each surface a typed channel; a literal or another
    // constant here would put a value on the wire that the list does not hold
    it.each(shareEventFiles.map((file) => [path.relative(SRC, file), file]))(
        '%s sends no channel outside SHARE_CHANNELS',
        (_name, file) => {
            const source = readFileSync(file, 'utf8')
            const values = [...source.matchAll(/\bchannel:\s*([^,\n})]+)/g)].map((match) => match[1].trim())
            values.forEach((value) => {
                const key = value.match(/^SHARE_CHANNELS\.([A-Z_]+)$/)?.[1]
                // `channel` is the typed value from the hook; `ShareChannel` is its parameter type
                expect(key ? key in SHARE_CHANNELS : ['channel', 'ShareChannel'].includes(value)).toBe(true)
            })
        }
    )
})
