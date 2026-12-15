/** Spec-only acceptance: provider activation must precede feature access. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { activateKycFeature } from '@/app/actions/kyc-feature-activation'
import { findKycDocumentPlan } from '@/app/actions/kyc-workflow'
import { useAuth } from '@/context/authContext'
import { useKycFeatureActivation } from '../useKycFeatureActivation'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/app/actions/kyc-feature-activation', () => ({ activateKycFeature: jest.fn() }))
jest.mock('@/app/actions/kyc-workflow', () => ({ findKycDocumentPlan: jest.fn(() => Promise.resolve(null)) }))
jest.mock('@/context/authContext', () => ({ useAuth: jest.fn() }))
jest.mock('../paperworkVerificationEntry', () => ({
    paperworkVerificationFeaturePath: (feature: string) => '/verify?feature=' + feature,
}))

type Reply = Awaited<ReturnType<typeof activateKycFeature>>
const report = (state: string, action?: string) =>
    ({ kind: 'report', report: { state, ...(action ? { action } : {}) } }) as Reply
const deferred = () => {
    let resolve!: (value: Reply) => void
    const promise = new Promise<Reply>((done) => {
        resolve = done
    })
    return { promise, resolve }
}
const auth = (id: string | null = 'a', oneShot?: boolean, isFetchingUser = false) => {
    jest.mocked(useAuth).mockReturnValue({
        user: id ? { user: { userId: id }, identityVerification: { oneShot } } : null,
        isFetchingUser,
    } as ReturnType<typeof useAuth>)
}
const flush = async () => {
    await act(async () => {
        await Promise.resolve()
    })
}
const advance = async (ms: number) => {
    await act(async () => {
        await jest.advanceTimersByTimeAsync(ms)
    })
}

function renderActivation<T extends ReturnType<typeof useKycFeatureActivation>>(callback: () => T) {
    const view = renderHook(callback)
    act(() => {
        void view.result.current.activate()
    })
    return view
}

beforeEach(() => {
    jest.useFakeTimers()
    jest.clearAllMocks()
    jest.mocked(activateKycFeature).mockReset()
    jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'failed' } as Reply)
    auth('a', true)
})
afterEach(() => jest.useRealTimers())

it.each([false, undefined])('legacy oneShot=%s allows access without activating', async (oneShot) => {
    auth('a', oneShot)
    const { result } = renderActivation(() => useKycFeatureActivation('bank'))
    expect(result.current.allowed).toBe(true)
    await flush()
    expect(activateKycFeature).not.toHaveBeenCalled()
})

it('blocks unauthenticated users without activating', async () => {
    auth(null)
    const { result } = renderActivation(() => useKycFeatureActivation('bank'))
    expect(result.current.allowed).toBe(false)
    await flush()
    expect(activateKycFeature).not.toHaveBeenCalled()
})

it('shows existing ARS provisioning without starting paperwork when QR already works', async () => {
    const profile = (state: 'setting_up' | 'on') =>
        ({
            user: {
                user: { userId: 'a' },
                identityVerification: { oneShot: true, status: 'verified' },
                capabilities: {
                    features: { local: { state: 'ready', accounts: { ARS: { state } } }, qr: { state: 'on' } },
                },
            },
        }) as unknown as ReturnType<typeof useAuth>
    jest.mocked(useAuth).mockReturnValue(profile('setting_up'))
    const { result, rerender } = renderHook(() =>
        useKycFeatureActivation('local', { scope: { channel: 'bank', country: 'AR' } })
    )
    expect(result.current.allowed).toBe(false)
    expect(result.current.result).toEqual(report('setting_up'))
    await act(async () => {
        await expect(result.current.activate()).resolves.toBe(false)
    })
    expect(activateKycFeature).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
    jest.mocked(useAuth).mockReturnValue(profile('on'))
    rerender()
    expect(result.current.allowed).toBe(true)
})

// TASK-25345: Manteca parked the ARS account for a missing email; the deposit flow asks for it.
it('lets the ARS deposit flow ask a verify-once user for a missing email', () => {
    const emailStep = { state: 'action_required', reason: 'email_required', action: 'provide-email' }
    jest.mocked(useAuth).mockReturnValue({
        user: {
            user: { userId: 'a' },
            identityVerification: { oneShot: true, status: 'verified' },
            capabilities: {
                features: { local: { ...emailStep, accounts: { ARS: emailStep } } },
                nextActions: [{ key: 'provide-email', kind: 'provide-email', purpose: 'submission-failed-no-email' }],
            },
        },
    } as unknown as ReturnType<typeof useAuth>)
    const { result } = renderHook(() =>
        useKycFeatureActivation('local', { selectedCurrency: 'ARS', scope: { channel: 'bank', country: 'AR' } })
    )
    expect(result.current.allowed).toBe(true)
    expect(result.current.selectedStatus).toBeUndefined()
    expect(activateKycFeature).not.toHaveBeenCalled()
})

// TASK-24968: the bank screen of a verify-once user Bridge refused as a duplicate.
it('bank refused for good shows the refusal from the report and never activates', async () => {
    const refused = {
        state: 'refused',
        reason: 'duplicate_customer_detected',
        message: 'Linked to another account',
        action: 'contact-support:bridge-duplicate',
    }
    jest.mocked(useAuth).mockReturnValue({
        user: {
            user: { userId: 'a' },
            identityVerification: { oneShot: true, status: 'verified' },
            capabilities: {
                features: { bank: { ...refused, accounts: { USD: refused } } },
                nextActions: [
                    {
                        key: 'contact-support:bridge-duplicate',
                        kind: 'contact-support',
                        purpose: 'bridge-duplicate-review',
                    },
                ],
            },
        },
    } as unknown as ReturnType<typeof useAuth>)
    const { result } = renderActivation(() => useKycFeatureActivation('bank'))
    expect(result.current.allowed).toBe(false)
    expect(result.current.selectedStatus).toEqual({ ...refused, accounts: { USD: refused } })
    await flush()
    expect(activateKycFeature).not.toHaveBeenCalled()
})

it('a bank refusal without a support action still asks the activation route', async () => {
    jest.mocked(useAuth).mockReturnValue({
        user: {
            user: { userId: 'a' },
            identityVerification: { oneShot: true, status: 'verified' },
            capabilities: {
                features: { bank: { state: 'refused', reason: 'geo-blocked', accounts: {} } },
                nextActions: [],
            },
        },
    } as unknown as ReturnType<typeof useAuth>)
    const { result } = renderActivation(() => useKycFeatureActivation('bank'))
    expect(result.current.selectedStatus).toBeUndefined()
    await flush()
    expect(activateKycFeature).toHaveBeenCalledTimes(1)
})

it.each(['on', 'ready'])('starts blocked and allows a confirmed %s report', async (state) => {
    const request = deferred()
    jest.mocked(activateKycFeature).mockReturnValue(request.promise)
    const { result } = renderActivation(() => useKycFeatureActivation('bank'))
    expect(result.current.allowed).toBe(false)
    expect(result.current.isLoading).toBe(true)
    expect(activateKycFeature).toHaveBeenCalledTimes(1)
    const response = report(state)
    await act(async () => {
        request.resolve(response)
    })
    await waitFor(() => expect(result.current.allowed).toBe(true))
    expect(result.current.result).toEqual(response)
    expect(result.current.isLoading).toBe(false)
})

it('card waits for its explicit action and deduplicates simultaneous callers', async () => {
    const request = deferred()
    jest.mocked(activateKycFeature).mockReturnValue(request.promise)
    const { result } = renderHook(() => useKycFeatureActivation('card', { automatic: false }))
    await flush()
    expect(result.current.allowed).toBe(false)
    expect(activateKycFeature).not.toHaveBeenCalled()
    let first!: Promise<boolean>
    let second!: Promise<boolean>
    act(() => {
        first = result.current.activate()
        second = result.current.activate()
    })
    expect(activateKycFeature).toHaveBeenCalledTimes(1)
    await act(async () => {
        request.resolve(report('action_required'))
    })
    await expect(first).resolves.toBe(true)
    await expect(second).resolves.toBe(true)
    expect(result.current.allowed).toBe(true)
})

it.each([
    ['bank', undefined],
    ['local', undefined],
    ['qr', undefined],
    ['bank', 'activate'],
    ['card', 'supplement:rain'],
    ['bank', 'supplement:bridge'],
    ['local', 'supplement:manteca'],
] as const)('%s remains blocked for action_required action=%s', async (feature, action) => {
    jest.mocked(activateKycFeature).mockResolvedValue(report('action_required', action))
    const { result } = renderActivation(() => useKycFeatureActivation(feature))
    await flush()
    expect(result.current.allowed).toBe(false)
})

it.each(['pending', 'setting_up'])('polls %s at 15 seconds and on focus without overlap', async (state) => {
    const next = deferred()
    jest.mocked(activateKycFeature).mockResolvedValueOnce(report(state)).mockReturnValueOnce(next.promise)
    const { result } = renderActivation(() => useKycFeatureActivation('local'))
    await flush()
    expect(result.current.allowed).toBe(false)
    await advance(14999)
    expect(activateKycFeature).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(activateKycFeature).toHaveBeenCalledTimes(2)
    act(() => {
        window.dispatchEvent(new Event('focus'))
    })
    await advance(45000)
    expect(activateKycFeature).toHaveBeenCalledTimes(2)
    await act(async () => {
        next.resolve(report(state))
    })
    jest.mocked(activateKycFeature).mockResolvedValue(report('on'))
    act(() => {
        window.dispatchEvent(new Event('focus'))
    })
    await flush()
    expect(activateKycFeature).toHaveBeenCalledTimes(3)
    expect(result.current.allowed).toBe(true)
    await advance(30000)
    expect(activateKycFeature).toHaveBeenCalledTimes(3)
})

it('failure stops polling and focus retries until an explicit retry', async () => {
    jest.mocked(activateKycFeature)
        .mockResolvedValueOnce(report('pending'))
        .mockResolvedValueOnce({ kind: 'failed' } as Reply)
    const { result } = renderActivation(() => useKycFeatureActivation('qr'))
    await flush()
    await advance(15000)
    expect(result.current.allowed).toBe(false)
    expect(result.current.result).toEqual({ kind: 'failed' })
    await advance(60000)
    act(() => {
        window.dispatchEvent(new Event('focus'))
    })
    await flush()
    expect(activateKycFeature).toHaveBeenCalledTimes(2)
    jest.mocked(activateKycFeature).mockResolvedValue(report('ready'))
    await act(async () => {
        expect(await result.current.activate()).toBe(true)
    })
    expect(result.current.allowed).toBe(true)
})

it('a caller URL write runs before the questions redirect, never after it', async () => {
    jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'conflict', code: 'questions_missing' } as Reply)
    const order: string[] = []
    mockPush.mockImplementation((path: string) => order.push(`push ${path}`))
    const { result } = renderHook(() => useKycFeatureActivation('card'))
    await act(async () => {
        await result.current.activate({
            beforeRedirect: async () => {
                order.push('caller clears its URL state')
            },
        })
    })
    expect(order).toEqual(['caller clears its URL state', 'push /verify?feature=card'])
    mockPush.mockReset()
})

it('questions_missing navigates to the matching verification feature', async () => {
    jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'conflict', code: 'questions_missing' } as Reply)
    const { result } = renderActivation(() => useKycFeatureActivation('local'))
    await flush()
    expect(result.current.allowed).toBe(false)
    expect(mockPush).toHaveBeenCalledWith('/verify?feature=local')
})

it('identity conflicts remain blocked and navigate to verification', async () => {
    jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'conflict', code: 'identity_not_approved' } as Reply)
    const { result } = renderActivation(() => useKycFeatureActivation('bank'))
    await flush()
    expect(result.current.allowed).toBe(false)
    expect(mockPush).toHaveBeenCalledWith('/verify')
})

it('a rejected identity is sent to its status screen once, with nothing left waiting to re-activate', async () => {
    const rejected = (status: string) =>
        jest.mocked(useAuth).mockReturnValue({
            user: {
                user: { userId: 'a' },
                identityVerification: { oneShot: true, status, canRetry: false, rejectLabels: ['DUPLICATE'] },
            },
            isFetchingUser: false,
        } as ReturnType<typeof useAuth>)
    rejected('failed')
    jest.mocked(activateKycFeature).mockResolvedValue({ kind: 'conflict', code: 'identity_not_approved' } as Reply)
    const { result, rerender } = renderActivation(() => useKycFeatureActivation('card'))
    await flush()
    expect(result.current.allowed).toBe(false)
    expect(mockPush).toHaveBeenCalledTimes(1)
    expect(mockPush).toHaveBeenCalledWith('/verify')
    rerender()
    rejected('verified')
    rerender()
    await flush()
    expect(activateKycFeature).toHaveBeenCalledTimes(1)
    expect(mockPush).toHaveBeenCalledTimes(1)
})

it('identity change ignores a prior user response', async () => {
    const old = deferred()
    const current = deferred()
    jest.mocked(activateKycFeature).mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const { result, rerender } = renderActivation(() => useKycFeatureActivation('bank'))
    auth('b', true)
    rerender()
    act(() => {
        void result.current.activate()
    })
    await flush()
    expect(activateKycFeature).toHaveBeenCalledTimes(2)
    await act(async () => {
        old.resolve(report('on'))
    })
    expect(result.current.allowed).toBe(false)
    await act(async () => {
        current.resolve(report('pending'))
    })
    expect(result.current.allowed).toBe(false)
    expect(result.current.result).toEqual(report('pending'))
})

it('a background auth refresh preserves confirmed access and avoids duplicate activation', async () => {
    jest.mocked(activateKycFeature).mockResolvedValue(report('on'))
    const { result, rerender } = renderActivation(() => useKycFeatureActivation('bank'))
    await flush()
    auth('a', true, true)
    rerender()
    expect(result.current.allowed).toBe(true)
    await flush()
    expect(activateKycFeature).toHaveBeenCalledTimes(1)
})

it('unmount ignores late conflict navigation and leaves no polling', async () => {
    const request = deferred()
    jest.mocked(activateKycFeature).mockReturnValue(request.promise)
    const { unmount } = renderActivation(() => useKycFeatureActivation('bank'))
    unmount()
    await act(async () => {
        request.resolve({ kind: 'conflict', code: 'questions_missing' } as Reply)
    })
    await advance(60000)
    act(() => {
        window.dispatchEvent(new Event('focus'))
    })
    expect(mockPush).not.toHaveBeenCalled()
    expect(activateKycFeature).toHaveBeenCalledTimes(1)
})

// API-CONTRACT-M3 section 3: the Pix account opens through `pix` for every residence. The report has
// no `pix` entry, and a resident abroad may already hold Manteca's BRL account, which says nothing
// about Avenia's: the activation is the only answer.
it("pix activates on mount even where the report's BRL account reads on, and asks a missing step in place", async () => {
    jest.mocked(useAuth).mockReturnValue({
        user: {
            user: { userId: 'a' },
            identityVerification: { oneShot: true, status: 'verified' },
            capabilities: { features: { local: { state: 'on', accounts: { BRL: { state: 'on' } } } } },
        },
        isFetchingUser: false,
    } as unknown as ReturnType<typeof useAuth>)
    jest.mocked(activateKycFeature).mockResolvedValue({
        kind: 'conflict',
        code: 'questions_missing',
        step: 'address',
    } as Reply)

    const { result } = renderHook(() => useKycFeatureActivation('pix', { automatic: true }))
    await flush()

    expect(activateKycFeature).toHaveBeenCalledWith('pix')
    expect(result.current.allowed).toBe(false)
    expect(result.current.result).toMatchObject({ kind: 'conflict', code: 'questions_missing', step: 'address' })
    expect(mockPush).not.toHaveBeenCalled()
})

// TASK-25749: legacy verified users on the residence address step must not probe /users/kyc/plan?feature=...
it.each([
    { state: 'action_required', action: 'sumsub:address_of_residence', reason: 'residence_unresolved' },
    { state: 'setting_up', reason: 'residence_address_in_review' },
    { state: 'setting_up', reason: 'residence_unresolved' },
])('skips the mount plan read when the feature is waiting on residence address (%o)', async (cardEntry) => {
    jest.mocked(findKycDocumentPlan).mockClear()
    jest.mocked(useAuth).mockReturnValue({
        user: {
            user: { userId: 'legacy-addr-user' },
            identityVerification: { oneShot: false, status: 'verified' },
            capabilities: { features: { card: cardEntry } },
        },
        isFetchingUser: false,
    } as unknown as ReturnType<typeof useAuth>)

    renderHook(() => useKycFeatureActivation('card', { automatic: false }))
    await flush()

    expect(findKycDocumentPlan).not.toHaveBeenCalled()
})

// TASK-25729: hold allowed=false while the mount plan probe is in flight so the claim screen never flashes
describe('legacy verified mount plan probe', () => {
    const legacyVerifiedAuth = () =>
        jest.mocked(useAuth).mockReturnValue({
            user: {
                user: { userId: 'legacy-verified' },
                identityVerification: { oneShot: false, status: 'verified' },
            },
            isFetchingUser: false,
        } as unknown as ReturnType<typeof useAuth>)

    it('holds allowed=false and planProbing=true while in flight, then switches to reverification without flashing', async () => {
        let resolvePlan!: (value: Awaited<ReturnType<typeof findKycDocumentPlan>>) => void
        jest.mocked(findKycDocumentPlan).mockReturnValueOnce(
            new Promise((resolve) => {
                resolvePlan = resolve
            })
        )
        legacyVerifiedAuth()

        const { result } = renderHook(() => useKycFeatureActivation('bank'))
        expect(result.current.allowed).toBe(false)
        expect(result.current.planProbing).toBe(true)
        expect(result.current.isLoading).toBe(true)

        const entry = {
            kind: 'reverify_for_feature' as const,
            feature: 'bank' as const,
            targetProvider: 'BRIDGE' as const,
            attemptId: null,
        }
        await act(async () => {
            resolvePlan({ entry } as Awaited<ReturnType<typeof findKycDocumentPlan>>)
        })

        expect(result.current.planProbing).toBe(false)
        expect(result.current.isLoading).toBe(false)
        expect(result.current.reverification).toEqual(entry)
        expect(result.current.allowed).toBe(false)
    })

    it('resolves to allowed=true once the plan probe finds no reverification entry', async () => {
        let resolvePlan!: (value: Awaited<ReturnType<typeof findKycDocumentPlan>>) => void
        jest.mocked(findKycDocumentPlan).mockReturnValueOnce(
            new Promise((resolve) => {
                resolvePlan = resolve
            })
        )
        legacyVerifiedAuth()

        const { result } = renderHook(() => useKycFeatureActivation('bank'))
        expect(result.current.allowed).toBe(false)
        expect(result.current.planProbing).toBe(true)

        await act(async () => {
            resolvePlan(null)
        })

        expect(result.current.planProbing).toBe(false)
        expect(result.current.reverification).toBeNull()
        expect(result.current.allowed).toBe(true)
    })

    it('falls back to allowed=true instead of infinite loading when the plan probe rejects', async () => {
        let rejectPlan!: (error: Error) => void
        jest.mocked(findKycDocumentPlan).mockReturnValueOnce(
            new Promise((_, reject) => {
                rejectPlan = reject
            })
        )
        legacyVerifiedAuth()

        const { result } = renderHook(() => useKycFeatureActivation('bank'))
        expect(result.current.allowed).toBe(false)
        expect(result.current.planProbing).toBe(true)

        await act(async () => {
            rejectPlan(new Error('network error'))
        })

        expect(result.current.planProbing).toBe(false)
        expect(result.current.isLoading).toBe(false)
        expect(result.current.allowed).toBe(true)
    })
})

it('does not poll on timer or focus when activation is waiting on an unsubmitted identity restart', async () => {
    jest.mocked(activateKycFeature).mockResolvedValue({
        kind: 'report',
        report: { state: 'pending', reason: 'identity_restart_pending' },
    } as unknown as Reply)
    const { result } = renderActivation(() => useKycFeatureActivation('bank'))
    await flush()
    expect(result.current.allowed).toBe(false)
    expect(activateKycFeature).toHaveBeenCalledTimes(1)
    await advance(60000)
    act(() => {
        window.dispatchEvent(new Event('focus'))
    })
    await flush()
    expect(activateKycFeature).toHaveBeenCalledTimes(1)
})
