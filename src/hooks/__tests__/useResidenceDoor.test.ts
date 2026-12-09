import { renderHookWithIntl as renderHook } from '@/test-utils/intl'
import { useResidenceDoor } from '@/hooks/useResidenceDoor'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
let mockResidence: unknown
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { residence: mockResidence } }) }))

const approved = { verified: { country: 'PT', status: 'VERIFIED', updatedAt: null }, declared: null }
const declaredOnly = {
    verified: null,
    declared: { country: 'PT', status: 'UNVERIFIED', updatedAt: null, secondCountry: null },
}

beforeEach(() => mockPush.mockClear())

it('labels the door "Update residence" until a residence is approved', () => {
    mockResidence = declaredOnly
    expect(renderHook(() => useResidenceDoor()).result.current.label).toBe('Update residence')
    mockResidence = undefined
    expect(renderHook(() => useResidenceDoor()).result.current.label).toBe('Update residence')
})

it('labels it "Change residence" for an approved residence, also while a move is on file', () => {
    mockResidence = approved
    expect(renderHook(() => useResidenceDoor()).result.current.label).toBe('Change residence')
    mockResidence = { ...approved, verified: { ...approved.verified, status: 'CHANGE_REQUESTED' } }
    expect(renderHook(() => useResidenceDoor()).result.current.label).toBe('Change residence')
})

it('opens the residence drawer on Verification, with the way back when the caller names one', () => {
    mockResidence = approved
    const { result } = renderHook(() => useResidenceDoor())
    result.current.open()
    expect(mockPush).toHaveBeenLastCalledWith('/settings/verification?open=residence')
    result.current.open('/add-money?method=bank')
    expect(mockPush).toHaveBeenLastCalledWith(
        '/settings/verification?open=residence&returnTo=%2Fadd-money%3Fmethod%3Dbank'
    )
})

// TASK-25678 C10: a missing, ended or Sumsub-only approval has no verified country, and still only support changes it.
it('labels it "Change residence" when the API marks the residence support-only', () => {
    mockResidence = { ...declaredOnly, supportOnly: true }
    expect(renderHook(() => useResidenceDoor()).result.current.label).toBe('Change residence')
})
