import posthog from 'posthog-js'
import {
    clearAnalyticsIdentity,
    identifyAnalyticsUser,
    setBrowserOverridePersonProperty,
    setDeviceIdentityPersonProperties,
} from '../posthog-identity'

jest.mock('posthog-js', () => ({
    __esModule: true,
    default: {
        get_distinct_id: jest.fn(),
        identify: jest.fn(),
        setPersonProperties: jest.fn(),
        _isIdentified: jest.fn(),
    },
}))

const ph = jest.mocked(posthog)
const props = { username: 'ana', totalPoints: 10 }

describe('identifyAnalyticsUser', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        localStorage.clear()
    })

    it('identifies when the distinct id is not this user yet (login)', () => {
        ph.get_distinct_id.mockReturnValue('anon-123')
        identifyAnalyticsUser('user-1', props)
        expect(ph.identify).toHaveBeenCalledWith('user-1', props)
        expect(ph.setPersonProperties).not.toHaveBeenCalled()
    })

    it('sends nothing on a refetch with the same user and the same properties', () => {
        ph.get_distinct_id.mockReturnValue('anon-123')
        identifyAnalyticsUser('user-1', props)
        ph.get_distinct_id.mockReturnValue('user-1')
        identifyAnalyticsUser('user-1', { ...props })
        identifyAnalyticsUser('user-1', { ...props })
        expect(ph.identify).toHaveBeenCalledTimes(1)
        expect(ph.setPersonProperties).not.toHaveBeenCalled()
    })

    it('sends nothing on a later app open when the properties have not changed', () => {
        ph.get_distinct_id.mockReturnValue('user-1')
        identifyAnalyticsUser('user-1', props)
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(1)
        // a new document: posthog-js forgot its last $set, localStorage did not
        identifyAnalyticsUser('user-1', props)
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(1)
        expect(ph.identify).not.toHaveBeenCalled()
    })

    it('sets person properties only when one of them changed', () => {
        ph.get_distinct_id.mockReturnValue('user-1')
        identifyAnalyticsUser('user-1', props)
        identifyAnalyticsUser('user-1', { ...props, totalPoints: 11 })
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(2)
        expect(ph.setPersonProperties).toHaveBeenLastCalledWith({ ...props, totalPoints: 11 })
        expect(ph.identify).not.toHaveBeenCalled()
    })

    it('identifies again after a logout reset gave PostHog a new anonymous id', () => {
        ph.get_distinct_id.mockReturnValue('user-1')
        identifyAnalyticsUser('user-1', props)
        ph.get_distinct_id.mockReturnValue('anon-after-reset')
        identifyAnalyticsUser('user-1', props)
        expect(ph.identify).toHaveBeenCalledWith('user-1', props)
    })

    it('marks the device before identification and repairs the marker before a deduped return', () => {
        ph.get_distinct_id.mockReturnValue('anon-123')
        ph.identify.mockImplementationOnce(() => {
            expect(localStorage.getItem('peanut-device-had-account')).toBe('1')
        })
        identifyAnalyticsUser('user-1', props)
        expect(localStorage.getItem('peanut-device-had-account')).toBe('1')

        localStorage.removeItem('peanut-device-had-account')
        ph.get_distinct_id.mockReturnValue('user-1')
        identifyAnalyticsUser('user-1', props)

        expect(localStorage.getItem('peanut-device-had-account')).toBe('1')
        expect(ph.identify).toHaveBeenCalledTimes(1)
        expect(ph.setPersonProperties).not.toHaveBeenCalled()
    })

    it('continues identification after a failed marker write and retries marking on refetch', () => {
        ph.get_distinct_id.mockReturnValue('anon-123')
        const write = jest.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
            throw new Error('storage unavailable')
        })
        try {
            expect(() => identifyAnalyticsUser('user-1', props)).not.toThrow()
            expect(ph.identify).toHaveBeenCalledWith('user-1', props)
            expect(localStorage.getItem('peanut-device-had-account')).toBeNull()

            ph.get_distinct_id.mockReturnValue('user-1')
            identifyAnalyticsUser('user-1', props)
            expect(localStorage.getItem('peanut-device-had-account')).toBe('1')
            expect(ph.identify).toHaveBeenCalledTimes(1)
            expect(ph.setPersonProperties).not.toHaveBeenCalled()
        } finally {
            write.mockRestore()
        }
    })

    it('stores no profile fields and clears only the analytics fingerprint on logout', () => {
        ph.get_distinct_id.mockReturnValue('anon-123')
        identifyAnalyticsUser('user-1', { username: 'ana', kycStatus: 'approved' })
        const stored = Object.values({ ...localStorage }).join(' ')
        expect(stored).not.toContain('ana')
        expect(stored).not.toContain('approved')
        expect(stored).not.toContain('user-1')

        clearAnalyticsIdentity()
        expect(localStorage.getItem('posthog-person-properties-sent')).toBeNull()
        expect(localStorage.getItem('posthog-device-identity-sent')).toBeNull()
        expect(localStorage.getItem('posthog-browser-override-sent')).toBeNull()
        expect(localStorage.getItem('peanut-device-had-account')).toBe('1')
        expect(localStorage.length).toBe(1)
    })
})

describe('setDeviceIdentityPersonProperties', () => {
    const deviceIdentity = { device_class: 'mid', device_memory_gb: 4, cpu_cores: 8 }

    beforeEach(() => {
        jest.clearAllMocks()
        localStorage.clear()
        ph._isIdentified.mockReturnValue(true)
        ph.get_distinct_id.mockReturnValue('user-1')
    })

    it('sends once across repeated cold opens when device identity is unchanged', () => {
        setDeviceIdentityPersonProperties(deviceIdentity)
        setDeviceIdentityPersonProperties({ ...deviceIdentity })
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(1)
        expect(ph.setPersonProperties).toHaveBeenCalledWith(deviceIdentity)
    })

    it('sends again when a device identity field changes', () => {
        setDeviceIdentityPersonProperties(deviceIdentity)
        setDeviceIdentityPersonProperties({ ...deviceIdentity, device_class: 'high' })
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(2)
        expect(ph.setPersonProperties).toHaveBeenLastCalledWith({ ...deviceIdentity, device_class: 'high' })
    })

    it('sends again after logout clears the stored fingerprint or when distinct_id changes', () => {
        setDeviceIdentityPersonProperties(deviceIdentity)
        clearAnalyticsIdentity()
        setDeviceIdentityPersonProperties(deviceIdentity)
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(2)

        ph.get_distinct_id.mockReturnValue('user-2')
        setDeviceIdentityPersonProperties(deviceIdentity)
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(3)
    })

    it('skips sending when the user is anonymous', () => {
        ph._isIdentified.mockReturnValue(false)
        setDeviceIdentityPersonProperties(deviceIdentity)
        expect(ph.setPersonProperties).not.toHaveBeenCalled()
        expect(localStorage.getItem('posthog-device-identity-sent')).toBeNull()
    })
})

describe('setBrowserOverridePersonProperty (TASK-26079)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        localStorage.clear()
        ph._isIdentified.mockReturnValue(true)
        ph.get_distinct_id.mockReturnValue('user-1')
    })

    it('never promotes anonymous Brave visitors to identified profiles', () => {
        ph._isIdentified.mockReturnValue(false)
        setBrowserOverridePersonProperty('Brave')
        expect(ph.setPersonProperties).not.toHaveBeenCalled()
        expect(localStorage.getItem('posthog-browser-override-sent')).toBeNull()
    })

    it('sends once per identified distinct_id across repeated page loads', () => {
        setBrowserOverridePersonProperty('Brave')
        setBrowserOverridePersonProperty('Brave')
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(1)
        expect(ph.setPersonProperties).toHaveBeenCalledWith({ browser_override: 'Brave' })

        clearAnalyticsIdentity()
        setBrowserOverridePersonProperty('Brave')
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(2)

        ph.get_distinct_id.mockReturnValue('user-2')
        setBrowserOverridePersonProperty('Brave')
        expect(ph.setPersonProperties).toHaveBeenCalledTimes(3)
    })
})
