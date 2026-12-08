const EVENT_ID = 'tw-test-purchase'

function load(eventId: string | undefined) {
    process.env.NEXT_PUBLIC_X_PIXEL_ID = 'test-pixel'
    if (eventId === undefined) delete process.env.NEXT_PUBLIC_X_PURCHASE_EVENT_ID
    else process.env.NEXT_PUBLIC_X_PURCHASE_EVENT_ID = eventId
    let mod!: typeof import('./x-pixel')
    jest.isolateModules(() => {
        mod = require('./x-pixel')
    })
    return mod.reportXFirstDeposit
}

describe('reportXFirstDeposit', () => {
    const twq = jest.fn()

    beforeEach(() => {
        localStorage.clear()
        twq.mockReset()
        ;(window as unknown as { twq?: unknown }).twq = twq
    })

    afterAll(() => {
        delete process.env.NEXT_PUBLIC_X_PURCHASE_EVENT_ID
        delete process.env.NEXT_PUBLIC_X_PIXEL_ID
        delete (window as unknown as { twq?: unknown }).twq
    })

    it('fires one Purchase, with no data, when a seen account makes its first deposit', () => {
        const report = load(EVENT_ID)
        report('user-1', null)
        report('user-1', false)
        report('user-1', true)
        report('user-1', true)
        report('user-1', false)
        report('user-1', true)
        expect(twq.mock.calls).toEqual([['event', EVENT_ID, {}]])
    })

    it('does not fire for an account that had deposited before this browser saw it', () => {
        const report = load(EVENT_ID)
        report('user-2', true)
        report('user-2', true)
        expect(twq).not.toHaveBeenCalled()
    })

    it('keeps accounts apart', () => {
        const report = load(EVENT_ID)
        report('user-a', false)
        report('user-b', true)
        expect(twq).not.toHaveBeenCalled()
        report('user-a', true)
        expect(twq).toHaveBeenCalledTimes(1)
    })

    it('is off when the event id is missing', () => {
        const report = load(undefined)
        report('user-3', false)
        report('user-3', true)
        expect(twq).not.toHaveBeenCalled()
        expect(localStorage.length).toBe(0)
    })

    it('remembers the pre-deposit state before the pixel loads, and sends once it has', () => {
        delete (window as unknown as { twq?: unknown }).twq
        const report = load(EVENT_ID)
        report('user-4', false)
        report('user-4', true)
        ;(window as unknown as { twq?: unknown }).twq = twq
        report('user-4', true)
        report('user-4', true)
        expect(twq.mock.calls).toEqual([['event', EVENT_ID, {}]])
    })
})
