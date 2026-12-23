import { DEFAULT_KILL_SWITCHES } from '../kill-switches.consts'
import type { KillSwitches } from '../kill-switches.types'
import {
    isEmergencyGateForPlatform,
    isSafeEmergencyGateUrl,
    maintenanceRedirectTarget,
    parseAppUpdateCutoffs,
    parseEmergencyGate,
    resolveKillSwitches,
} from '../kill-switches.utils'

describe('parseAppUpdateCutoffs', () => {
    it('distinguishes a confirmed empty policy from an absent or malformed policy', () => {
        expect(parseAppUpdateCutoffs({})).toEqual({})
        expect(parseAppUpdateCutoffs({ ios: '1.0.1', android: '2100000000' })).toEqual({
            ios: '1.0.1',
            android: '2100000000',
        })
        expect(parseAppUpdateCutoffs(undefined)).toBeUndefined()
        expect(parseAppUpdateCutoffs({ ios: '2.0', windows: '2.0' })).toBeUndefined()
    })

    it.each(['0', '0.0.0', '1.02', '1.2.3.4', '1000000000.0', '１.０', '1.0\n'])('rejects iOS cutoff %p', (ios) => {
        expect(parseAppUpdateCutoffs({ ios, android: '1' })).toBeUndefined()
    })

    it.each(['0', '01', '1.5', '-1', '2100000001', '１', '1\n', 1])('rejects Play cutoff %p', (android) => {
        expect(parseAppUpdateCutoffs({ android, ios: '1.0' })).toBeUndefined()
    })
})

describe('resolveKillSwitches', () => {
    it('retains every release switch with the KYC pause defaulting off', () => {
        expect(Object.keys(DEFAULT_KILL_SWITCHES).sort()).toEqual(
            [
                'enableFullMaintenance',
                'enableMaintenanceBanner',
                'maintenanceBannerPaths',
                'disabledPaymentProviders',
                'disabledMantecaCurrencies',
                'disabledAttentionAsks',
                'disableXchainWithdraw',
                'disableXchainSend',
                'pixBrazilOnrampMaintenance',
                'kycVerificationDown',
                'referralV3OfferLive',
            ].sort()
        )
        expect(DEFAULT_KILL_SWITCHES).toEqual(expect.objectContaining({ kycVerificationDown: false }))
        expect(DEFAULT_KILL_SWITCHES.disabledAttentionAsks).toEqual([])
    })

    it('keeps the referral offer off unless the api sends a real true', () => {
        expect(resolveKillSwitches({ referralV3OfferLive: true }, null).referralV3OfferLive).toBe(true)
        expect(resolveKillSwitches({}, null).referralV3OfferLive).toBe(false)
        expect(resolveKillSwitches({ referralV3OfferLive: 'true' }, null).referralV3OfferLive).toBe(false)
        expect(resolveKillSwitches({ referralV3OfferLive: 1 }, null).referralV3OfferLive).toBe(false)
    })

    const pauseKeys: (keyof KillSwitches)[] = ['kycVerificationDown']
    it.each(pauseKeys)('resolves %s independently and rejects malformed values', (key) => {
        expect(resolveKillSwitches({ [key]: true }, { [key]: false })[key]).toBe(true)
        expect(resolveKillSwitches({ [key]: false }, { [key]: true })[key]).toBe(false)
        expect(resolveKillSwitches({ [key]: 'true' }, { [key]: true })[key]).toBe(true)
        expect(resolveKillSwitches({ [key]: 'true' }, { [key]: 1 })[key]).toBe(false)
    })

    it('uses the built-in defaults when nothing is served or saved', () => {
        expect(resolveKillSwitches(null, null)).toEqual(DEFAULT_KILL_SWITCHES)
    })

    it('takes each key from the server, else the saved values, else the default', () => {
        const result = resolveKillSwitches(
            { enableMaintenanceBanner: true },
            { enableMaintenanceBanner: false, disableXchainSend: false, disabledMantecaCurrencies: ['BRL'] }
        )
        expect(result).toEqual({
            ...DEFAULT_KILL_SWITCHES,
            enableMaintenanceBanner: true, // server beats saved
            disableXchainSend: false, // saved beats default (true)
            disabledMantecaCurrencies: ['BRL'],
        })
    })

    it('ignores a server or saved value of the wrong type, per key', () => {
        const result = resolveKillSwitches(
            { enableFullMaintenance: 'true', maintenanceBannerPaths: '/withdraw', disableXchainWithdraw: true },
            { enableFullMaintenance: true, disabledPaymentProviders: [1], disableXchainSend: null }
        )
        expect(result).toEqual({
            ...DEFAULT_KILL_SWITCHES,
            enableFullMaintenance: true, // bad server string falls back to the valid saved value
            disableXchainWithdraw: true,
        })
    })

    it('ignores unknown keys and responses that are not objects', () => {
        expect(resolveKillSwitches({ somethingElse: true }, ['enableFullMaintenance'])).toEqual(DEFAULT_KILL_SWITCHES)
        expect(resolveKillSwitches('oops', 42)).toEqual(DEFAULT_KILL_SWITCHES)
    })
})

describe('maintenanceRedirectTarget', () => {
    it.each(['/home', '/withdraw/manteca', '/send/', '/claim'])('sends %s to /maintenance when it is on', (path) => {
        expect(maintenanceRedirectTarget(path, true, false, false)).toBe('/maintenance')
    })

    it.each(['/', '/maintenance', '/support', '/maintenance/', '/support/'])('leaves %s open when it is on', (path) => {
        expect(maintenanceRedirectTarget(path, true, false, true)).toBeNull()
    })

    it('never redirects other pages when it is off', () => {
        expect(maintenanceRedirectTarget('/home', false, false, true)).toBeNull()
    })

    it.each(['/maintenance', '/maintenance/'])('sends %s back to /home once the API says it is off', (path) => {
        expect(maintenanceRedirectTarget(path, false, false, true)).toBe('/home')
    })

    it('stays on /maintenance while "off" is only a default or saved value', () => {
        expect(maintenanceRedirectTarget('/maintenance', false, false, false)).toBeNull()
    })

    it('does not redirect to /maintenance in demo mode', () => {
        expect(maintenanceRedirectTarget('/home', true, true, false)).toBeNull()
    })

    it('never redirects away from /maintenance in demo mode', () => {
        expect(maintenanceRedirectTarget('/maintenance', true, true, false)).toBeNull()
        expect(maintenanceRedirectTarget('/maintenance', false, true, true)).toBeNull()
    })
})

describe('emergencyGate parsing and URL allowlist', () => {
    it('accepts allowlisted Peanut, App Store, Play Store, and support URLs only', () => {
        expect(isSafeEmergencyGateUrl('https://peanut.me')).toBe(true)
        expect(isSafeEmergencyGateUrl('https://peanut.me/home')).toBe(true)
        expect(isSafeEmergencyGateUrl('https://apps.apple.com/app/peanut/id6743250625')).toBe(true)
        expect(isSafeEmergencyGateUrl('https://play.google.com/store/apps/details?id=me.peanut.app')).toBe(true)
        expect(isSafeEmergencyGateUrl('mailto:support@peanut.me')).toBe(true)
        expect(isSafeEmergencyGateUrl('mailto:help@peanut.me')).toBe(true)
        expect(isSafeEmergencyGateUrl('mailto:help@evil.com')).toBe(false)

        expect(isSafeEmergencyGateUrl('http://peanut.me')).toBe(false)
        expect(isSafeEmergencyGateUrl('https://evil.com')).toBe(false)
        expect(isSafeEmergencyGateUrl('https://peanut.me.evil.com')).toBe(false)
        expect(isSafeEmergencyGateUrl('javascript:alert(1)')).toBe(false)
    })

    it('parses valid active gates, strips unsafe ctaUrl, and fails open on malformed input', () => {
        expect(
            parseEmergencyGate({
                active: true,
                mode: 'freeze',
                platforms: ['ios', 'android'],
                title: 'Action required',
                body: 'Open peanut.me in your browser.',
                ctaLabel: 'Open peanut.me',
                ctaUrl: 'https://peanut.me',
            })
        ).toEqual({
            active: true,
            mode: 'freeze',
            platforms: ['ios', 'android'],
            title: 'Action required',
            body: 'Open peanut.me in your browser.',
            ctaLabel: 'Open peanut.me',
            ctaUrl: 'https://peanut.me',
        })

        // unsafe ctaUrl is dropped rather than rendered
        expect(
            parseEmergencyGate({
                active: true,
                mode: 'freeze',
                title: 'Hold',
                body: 'Please wait.',
                ctaUrl: 'https://evil.example',
            })
        ).toEqual({
            active: true,
            mode: 'freeze',
            title: 'Hold',
            body: 'Please wait.',
        })

        expect(parseEmergencyGate(undefined)).toBeNull()
        expect(parseEmergencyGate({ active: false, mode: 'freeze', title: 'Hi', body: 'Body' })).toBeNull()
        expect(parseEmergencyGate({ active: true, mode: 'invalid', title: 'Hi', body: 'Body' })).toBeNull()
        expect(parseEmergencyGate({ active: true, mode: 'ota_now', title: '', body: 'Body' })).toBeNull()
    })

    it('matches platform filters accurately', () => {
        const nativeOnly = parseEmergencyGate({
            active: true,
            mode: 'ota_now',
            platforms: ['ios', 'android'],
            title: 'Update',
            body: 'Install now.',
        })
        expect(isEmergencyGateForPlatform(nativeOnly, 'ios')).toBe(true)
        expect(isEmergencyGateForPlatform(nativeOnly, 'android')).toBe(true)
        expect(isEmergencyGateForPlatform(nativeOnly, 'web')).toBe(false)
        expect(isEmergencyGateForPlatform(null, 'ios')).toBe(false)
    })
})
