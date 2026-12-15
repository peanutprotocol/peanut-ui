import { clearAuthToken } from '@/utils/auth-token'
import { setLockState } from '@/utils/app-lock-state'
import { hasVerifiedSession, setSessionVerified } from '@/utils/verified-session'

describe('verified-session', () => {
    beforeEach(() => {
        setLockState('unlocked')
        setSessionVerified(false)
    })

    it('invalidates automatically when clearAuthToken bumps the clear epoch', async () => {
        setSessionVerified(true)
        expect(hasVerifiedSession()).toBe(true)

        await clearAuthToken()
        expect(hasVerifiedSession()).toBe(false)
    })

    it('invalidates automatically when the native app lock engages and stays cleared after unlock', () => {
        setSessionVerified(true)
        expect(hasVerifiedSession()).toBe(true)

        setLockState('locked')
        expect(hasVerifiedSession()).toBe(false)

        setLockState('unlocked')
        expect(hasVerifiedSession()).toBe(false)
    })
})
