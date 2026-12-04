import { fetchPreviewBadge } from '../preview-badge'

// the network edge only: the real usersApi builds the api path
const mockServerFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({
    ...jest.requireActual('@/utils/api-fetch'),
    serverFetch: (path: string, init: unknown) => mockServerFetch(path, init),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const betaTester = { code: 'BETA_TESTER', name: 'Beta Tester', iconUrl: '/badges/beta_tester.svg' }

describe('fetchPreviewBadge profile path (TASK-25435)', () => {
    beforeEach(() => {
        mockServerFetch.mockReset()
        // a whole public profile: dev's users api decodes the shape (parsePublicProfile) and rejects a partial one
        const profile = { userId: 'u-konrad', username: 'konrad', accounts: [], badges: [betaTester] }
        mockServerFetch.mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => profile })
    })

    it('reads the inviter profile and returns the badge with its local art', async () => {
        await expect(fetchPreviewBadge('Konrad', 'beta_tester')).resolves.toEqual({
            code: 'BETA_TESTER',
            name: 'Beta Tester',
            artPath: '/badges/beta_tester.svg',
        })
        expect(mockServerFetch).toHaveBeenCalledWith('/users/username/konrad', expect.anything())
    })

    it('keeps a handle with a slash inside one path segment', async () => {
        await fetchPreviewBadge('../me', 'beta_tester')
        expect(mockServerFetch).toHaveBeenCalledWith('/users/username/..%2Fme', expect.anything())
        // the encoded segment cannot resolve to another api path
        expect(new URL('/users/username/..%2Fme', 'https://api.example').pathname).toBe('/users/username/..%2Fme')
    })

    it.each([['..'], ['.']])('never looks up the dot segment %s', async (username) => {
        await expect(fetchPreviewBadge(username, 'beta_tester')).resolves.toBeNull()
        expect(mockServerFetch).not.toHaveBeenCalled()
    })
})
