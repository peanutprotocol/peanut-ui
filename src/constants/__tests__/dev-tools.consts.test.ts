import { isBlockedDevRoute } from '../dev-tools.consts'

describe('isBlockedDevRoute (TASK-25371)', () => {
    it.each(['/dev', '/dev/full-graph', '/%64ev/full-graph', '/d%65v/debug', '/%64%65%76/'])(
        'blocks %s',
        (pathname) => {
            expect(isBlockedDevRoute(pathname)).toBe(true)
        }
    )

    it.each([
        '/dev/payment-graph',
        '/%64ev/payment-graph',
        '/dev/users/abc',
        '/home',
        '/develop',
        '/%64evx',
        '/%44ev/full-graph',
    ])('lets %s through', (pathname) => {
        expect(isBlockedDevRoute(pathname)).toBe(false)
    })

    it('blocks a dot segment under an allowed route', () => {
        expect(isBlockedDevRoute('/dev/payment-graph/%2e%2e/full-graph')).toBe(true)
    })

    it('does not throw on a malformed escape', () => {
        expect(isBlockedDevRoute('/%64ev/%E0%A4%A')).toBe(true)
    })
})
