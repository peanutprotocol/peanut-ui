import { renderHook } from '@testing-library/react'
import { useHomeCovered } from '../useHomeCovered'

let mockOpen = false
let mockChosen: string | null = null
jest.mock('@/utils/overlay-visibility', () => ({ useAnyAppOverlayOpen: () => mockOpen }))
jest.mock('@/features/attention/AttentionProvider', () => ({
    useAttentionOptional: () => ({ decision: { interrupt: mockChosen } }),
}))

it.each([
    ['nothing open or chosen', false, null, false],
    ['a prompt chosen but not on screen yet', false, 'legal-reconsent', true],
    ['a drawer the member opened', true, null, true],
])('%s', (_name, open, chosen, covered) => {
    mockOpen = open
    mockChosen = chosen
    expect(renderHook(() => useHomeCovered()).result.current).toBe(covered)
})
