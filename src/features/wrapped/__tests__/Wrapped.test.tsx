import '@testing-library/jest-dom'
import { act } from '@testing-library/react'
import { useAuth } from '@/context/authContext'
import { claimWrappedBadge } from '@/services/wrapped-badge'
import { renderWithIntl } from '@/test-utils/intl'
import type { WrappedFacts } from '../facts'
import { quiet } from '../testFixtures'
import { useWrappedFacts } from '../useWrappedFacts'
import { Wrapped } from '../Wrapped'

jest.mock('@/context/authContext', () => ({ useAuth: jest.fn() }))
const mockBack = jest.fn()
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => mockBack }))
jest.mock('@/services/wrapped-badge', () => ({ claimWrappedBadge: jest.fn() }))
jest.mock('../useWrappedFacts', () => ({ useWrappedFacts: jest.fn() }))
let story: { badge?: string; onOpen: () => void; onFinish: () => void; exit: () => void }
jest.mock('../StoryScreen', () => ({
    Story: (props: typeof story) => {
        story = props
        return null
    },
}))

const mockClaim = jest.mocked(claimWrappedBadge)
const fetchUser = jest.fn()
const unwrap = jest.fn()

function open(facts: Partial<WrappedFacts>, badges: { code: string }[] = []) {
    jest.mocked(useAuth).mockReturnValue({
        user: { user: { userId: 'me', username: 'ana', badges } },
        fetchUser,
    } as unknown as ReturnType<typeof useAuth>)
    jest.mocked(useWrappedFacts).mockReturnValue({ facts: { ...quiet, ...facts }, unwrap } as unknown as ReturnType<
        typeof useWrappedFacts
    >)
    renderWithIntl(<Wrapped />)
}

const finish = () => act(async () => story.onFinish())

beforeEach(() => {
    jest.clearAllMocks()
    mockClaim.mockResolvedValue(true)
})

it('goes back immediately and only once on a double close', () => {
    open({})
    story.exit()
    story.exit()
    expect(mockBack).toHaveBeenCalledTimes(1)
})

it('claims the badge for the title at the end, then loads the profile that holds it', async () => {
    open({ total: 4, qr: 4, purchaseDays: 4 })
    expect(mockClaim).not.toHaveBeenCalled()
    await finish()
    expect(mockClaim.mock.calls).toEqual([['WRAPPED_2026_QR']])
    expect(fetchUser).toHaveBeenCalledTimes(1)
})

it('claims nothing for a member who already has a Wrapped badge', async () => {
    open({ total: 4, qr: 4, purchaseDays: 4 }, [{ code: 'WRAPPED_2026_HOST' }])
    await finish()
    expect(story.badge).toBe('host')
    expect(mockClaim).not.toHaveBeenCalled()
})

it('claims the badge of a member who only brought friends', async () => {
    open({ total: 0, joins: 2 })
    await finish()
    expect(mockClaim).toHaveBeenCalledWith('WRAPPED_2026_HOST')
})

it.each<[string, Partial<WrappedFacts>]>([
    ['was only invited', { invited: true }],
    ['only has badges', { badges: 2 }],
    ['only joined', {}],
    ['joined before', { joinedThisYear: false }],
])('claims nothing for a member without payments or friends who %s', async (_, facts) => {
    open({ total: 0, ...facts })
    await finish()
    expect(mockClaim).not.toHaveBeenCalled()
})

it('stays as it was when the claim fails', async () => {
    mockClaim.mockResolvedValue(false)
    open({ total: 1 })
    await finish()
    expect(mockClaim).toHaveBeenCalledWith('WRAPPED_2026_MOVE')
    expect(fetchUser).not.toHaveBeenCalled()
})

it('holds on to the facts the member unwrapped', () => {
    open({ total: 1 })
    expect(unwrap).not.toHaveBeenCalled()
    act(() => story.onOpen())
    expect(unwrap).toHaveBeenCalledTimes(1)
})
