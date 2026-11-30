import {
    forgetUnsavedWithdrawDestination,
    recallUnsavedWithdrawDestination,
    rememberUnsavedWithdrawDestination,
} from '../manteca-unsaved-destination'

beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
})

it('gives back the destination only for the order it was sent with, and the user who sent it', () => {
    rememberUnsavedWithdrawDestination('u1', 'lock-1', 'otra.cuenta.peanut')
    expect(recallUnsavedWithdrawDestination('u1', 'lock-1')).toBe('otra.cuenta.peanut')
    expect(recallUnsavedWithdrawDestination('u1', 'lock-2')).toBeNull()
    expect(recallUnsavedWithdrawDestination('u2', 'lock-1')).toBeNull()
    expect(recallUnsavedWithdrawDestination('u1', '')).toBeNull()
})

it('keeps the destination in session storage only, and forgets it', () => {
    rememberUnsavedWithdrawDestination('u1', 'lock-1', 'otra.cuenta.peanut')
    expect(window.localStorage.length).toBe(0)
    forgetUnsavedWithdrawDestination('u1')
    expect(recallUnsavedWithdrawDestination('u1', 'lock-1')).toBeNull()
    expect(window.sessionStorage.length).toBe(0)
})
