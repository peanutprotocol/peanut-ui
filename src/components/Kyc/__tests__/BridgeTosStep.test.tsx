import { normalizeResidence } from '@/utils/residence-profile'
/**
 * The prompt names the account provider and links its terms before any consent
 * action, and its own button accepts nothing (TASK-23262, TASK-23295).
 *
 * The android system-browser detour (Capacitor's WebView cancels third-party
 * subframe navigations, so the ToS iframe painted blank) gives the step no
 * acceptance signal — only "the user came back". These cover the resulting
 * contract: Bridge's own answer, not the return itself, decides whether the
 * step is done.
 */
import React from 'react'
import { fireEvent, render, renderHook, screen, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { USER } from '@/constants/query.consts'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { IntlWrapper } from '@/test-utils/intl'
import { BridgeTosStep } from '../BridgeTosStep'
import { __resetBridgeTosAcceptedForTests, useAcceptedBridgeTosKeys } from '@/hooks/useBridgeTosAccepted'
// type-only imports — the modules themselves are mocked below
import { type IframeCloseSource } from '@/components/Global/IframeWrapper'
import type { resolveBridgeTosClose } from '@/hooks/useMultiPhaseKycFlow'
import messages from '@/i18n/app/messages/en.json'

type CloseOutcome = Awaited<ReturnType<typeof resolveBridgeTosClose>>
const TOS = messages.kyc.bridgeTos

const mockGetBridgeTosLink = jest.fn()
jest.mock('@/app/actions/users', () => ({
    getBridgeTosLink: () => mockGetBridgeTosLink(),
}))

const mockFetchUser = jest.fn().mockResolvedValue(null)
let mockVerifiedResidence: string | null = null
let mockUserId: string | undefined = 'user-1'
jest.mock('@/context/authContext', () => {
    const auth = () => ({
        fetchUser: mockFetchUser,
        user: {
            user: mockUserId ? { userId: mockUserId } : undefined,
            residence: normalizeResidence({ verified: mockVerifiedResidence }),
        },
    })
    return { useAuth: auth, useOptionalAuth: auth }
})

const mockResolveClose = jest.fn<Promise<CloseOutcome>, [unknown, IframeCloseSource]>()
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    resolveBridgeTosClose: (fetchUser: unknown, source: IframeCloseSource) => mockResolveClose(fetchUser, source),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

let closeIframe: ((source?: IframeCloseSource) => void) | undefined
jest.mock('@/components/Global/IframeWrapper', () => ({
    __esModule: true,
    default: ({ visible, onClose }: { visible: boolean; onClose: (source?: IframeCloseSource) => void }) => {
        closeIframe = onClose
        return visible ? <div data-testid="tos-iframe" /> : null
    },
}))

const openTos = async () => {
    await act(async () => {
        screen.getByRole('button', { name: 'Continue' }).click()
    })
}

describe('BridgeTosStep', () => {
    beforeEach(() => {
        __resetBridgeTosAcceptedForTests()
        closeIframe = undefined
        mockVerifiedResidence = null
        mockUserId = 'user-1'
        mockResolveClose.mockReset()
        mockGetBridgeTosLink.mockReset()
        mockGetBridgeTosLink.mockResolvedValue({ data: { tosLink: 'https://compliance.test/tos' } })
    })

    const renderStep = (
        onComplete = jest.fn(),
        onSkip = jest.fn(),
        onAccepted = jest.fn(),
        actionKey = 'accept-tos'
    ) => {
        const view = render(
            <IntlWrapper>
                <BridgeTosStep
                    visible
                    actionKey={actionKey}
                    onAccepted={onAccepted}
                    onComplete={onComplete}
                    onSkip={onSkip}
                />
            </IntlWrapper>
        )
        return { ...view, onComplete, onSkip, onAccepted }
    }

    it('names the account provider and links the terms of the verified residence before any consent action', () => {
        mockVerifiedResidence = 'DE'
        renderStep()

        expect(screen.getByText('Accept terms')).toBeInTheDocument()
        expect(screen.getByText('Account provider')).toBeInTheDocument()
        expect(screen.getByText('Bridge')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'About Bridge' })).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Bridge EEA user terms' })).toHaveAttribute(
            'href',
            'https://www.bridge.xyz/legal/eea-user-terms/bridge-building-s-a'
        )
        // the button leads to bridge's page; it accepts nothing itself
        expect(screen.queryByRole('button', { name: /accept/i })).not.toBeInTheDocument()
        expect(mockGetBridgeTosLink).not.toHaveBeenCalled()
        const cta = screen.getByRole('button', { name: 'Continue' })
        // the card sits between the description and the button
        expect(
            screen.getByRole('button', { name: 'About Bridge' }).compareDocumentPosition(cta) &
                Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy()
    })

    it('opens a document in a new tab without starting the acceptance flow', () => {
        renderStep()

        const terms = screen.getByRole('link', { name: 'Bridge terms' })
        expect(terms).toHaveAttribute('target', '_blank')
        // jsdom does not navigate; the click must reach no handler of ours
        terms.addEventListener('click', (e) => e.preventDefault())
        terms.click()

        expect(mockGetBridgeTosLink).not.toHaveBeenCalled()
        expect(screen.queryByTestId('tos-iframe')).not.toBeInTheDocument()
    })

    it('links the US terms for a US resident', () => {
        mockVerifiedResidence = 'US'
        renderStep()

        expect(screen.getByRole('link', { name: 'Bridge US terms' })).toHaveAttribute(
            'href',
            'https://www.bridge.xyz/legal/us-terms/bridge-building-inc'
        )
    })

    it('completes when Bridge confirms the terms were signed', async () => {
        mockResolveClose.mockResolvedValue('accepted')
        const { onComplete } = renderStep()
        await openTos()

        await act(async () => closeIframe?.('returned'))
        expect(onComplete).toHaveBeenCalled()
        // the close source is what tells the resolver how much the close proves
        expect(mockResolveClose).toHaveBeenCalledWith(expect.anything(), 'returned')
    })

    it.each(['returned', 'tos_accepted'] as const)(
        'keeps the prompt up when Bridge has no signature after the page closed as %s',
        async (source) => {
            mockResolveClose.mockResolvedValue('not-accepted')
            const { onComplete, onSkip } = renderStep()
            await openTos()

            await act(async () => closeIframe?.(source))
            expect(onComplete).not.toHaveBeenCalled()
            expect(onSkip).not.toHaveBeenCalled()
            expect(screen.getByText(TOS.notAcceptedYet)).toBeInTheDocument()
        }
    )

    // TASK-24909: a failed request is not a missing signature; the retry is real
    it('says the check failed when the confirm request failed, and offers a retry', async () => {
        mockResolveClose.mockResolvedValue('failed')
        const { onComplete } = renderStep()
        await openTos()

        await act(async () => closeIframe?.('returned'))
        expect(onComplete).not.toHaveBeenCalled()
        expect(screen.getByText(TOS.confirmError)).toBeInTheDocument()
        expect(screen.queryByText(TOS.notAcceptedYet)).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })

    // the closed page may hold a signature: a new terms page would ask for it again
    it('retries a failed confirm as a confirm, without a new terms page', async () => {
        mockResolveClose.mockResolvedValueOnce('failed').mockResolvedValueOnce('accepted')
        const { onComplete } = renderStep()
        await openTos()
        mockGetBridgeTosLink.mockClear()

        await act(async () => closeIframe?.('returned'))
        await act(async () => screen.getByRole('button', { name: 'Try again' }).click())
        expect(mockResolveClose).toHaveBeenCalledTimes(2)
        expect(mockResolveClose).toHaveBeenLastCalledWith(expect.anything(), 'returned')
        expect(mockGetBridgeTosLink).not.toHaveBeenCalled()
        await waitFor(() => expect(onComplete).toHaveBeenCalled())
    })

    // the caller resumes a withdrawal in onComplete, and must see the gate that the acceptance opened
    it('completes with the callback that the refreshed profile rendered, not the one from before it', async () => {
        const queryClient = new QueryClient()
        let gate = 'accept-tos'
        const seen: string[] = []
        const Caller = () => {
            const { data, refetch } = useQuery({ queryKey: ['profile'], queryFn: async () => gate })
            mockResolveClose.mockImplementation(async () => {
                await refetch()
                return 'accepted'
            })
            return <BridgeTosStep visible onComplete={() => seen.push(data!)} onSkip={jest.fn()} />
        }
        render(
            <QueryClientProvider client={queryClient}>
                <IntlWrapper>
                    <Caller />
                </IntlWrapper>
            </QueryClientProvider>
        )
        await waitFor(() => expect(queryClient.getQueryData(['profile'])).toBe('accept-tos'))
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
        await screen.findByTestId('tos-iframe')

        gate = 'ready'
        // no act() here: it would hold back the render that the step waits for
        closeIframe?.('tos_accepted')
        await waitFor(() => expect(seen).toEqual(['ready']))
        queryClient.clear()
    })

    // `tos_accepted`: the page reported a signature and Bridge still asks for terms (TASK-26090)
    it.each(['returned', 'tos_accepted'] as const)(
        'opens a new terms page after Bridge confirms there is no signature, closed as %s',
        async (source) => {
            mockResolveClose.mockResolvedValue('not-accepted')
            renderStep()
            await openTos()
            mockGetBridgeTosLink.mockClear()

            await act(async () => closeIframe?.(source))
            await act(async () => screen.getByRole('button', { name: 'Try again' }).click())
            expect(mockResolveClose).toHaveBeenCalledTimes(1)
            expect(mockGetBridgeTosLink).toHaveBeenCalledTimes(1)
            expect(screen.getByTestId('tos-iframe')).toBeInTheDocument()
        }
    )

    /*
     * TASK-24909: Bridge has the signature, the account still asks for terms
     * (one user accepted 30 times). Another terms page cannot change it, so the
     * step ends as an acceptance (TASK-25708 B3: no "Terms sent" modal).
     */
    it.each(['returned', 'tos_accepted'] as const)(
        'completes on a sent acceptance Bridge has not confirmed yet, closed as %s',
        async (source) => {
            mockResolveClose.mockResolvedValue('unconfirmed')
            const { onComplete, onSkip } = renderStep()
            await openTos()
            mockGetBridgeTosLink.mockClear()

            await act(async () => closeIframe?.(source))
            expect(onComplete).toHaveBeenCalledTimes(1)
            expect(onSkip).not.toHaveBeenCalled()
            expect(screen.queryByText(TOS.confirmError)).not.toBeInTheDocument()
            expect(screen.queryByText(TOS.notAcceptedYet)).not.toBeInTheDocument()
            expect(mockGetBridgeTosLink).not.toHaveBeenCalled()
        }
    )

    it("completes on Bridge's own signature report", async () => {
        mockResolveClose.mockResolvedValue('accepted')
        const { onComplete } = renderStep()
        await openTos()

        await act(async () => closeIframe?.('tos_accepted'))
        expect(onComplete).toHaveBeenCalled()
        expect(mockResolveClose).toHaveBeenCalledWith(expect.anything(), 'tos_accepted')
    })

    it('uses one confirmation for duplicate hosted-page callbacks', async () => {
        mockResolveClose.mockResolvedValue('accepted')
        const { onComplete } = renderStep()
        await openTos()
        const callback = closeIframe
        await act(async () => {
            await Promise.all([callback?.('tos_accepted'), callback?.('returned')])
        })
        expect(mockResolveClose).toHaveBeenCalledTimes(1)
        expect(onComplete).toHaveBeenCalledTimes(1)
    })

    it('skips the step on a manual exit without asking Bridge', async () => {
        // the user backed out: there is nothing to confirm
        const { onComplete, onSkip } = renderStep()
        await openTos()

        await act(async () => closeIframe?.('manual'))
        expect(onSkip).toHaveBeenCalled()
        expect(onComplete).not.toHaveBeenCalled()
        expect(mockResolveClose).not.toHaveBeenCalled()
    })

    it('keeps the modal visible with a loading button and disabled Not now while confirming terms', async () => {
        let resolveConfirm!: (value: CloseOutcome) => void
        mockResolveClose.mockImplementationOnce(
            () =>
                new Promise<CloseOutcome>((resolve) => {
                    resolveConfirm = resolve
                })
        )
        const { onComplete, onSkip, onAccepted } = renderStep()
        await openTos()

        let pendingClose!: Promise<void>
        await act(async () => {
            pendingClose = Promise.resolve(closeIframe?.('tos_accepted'))
            await Promise.resolve()
        })
        // Modal stays visibly on screen while Bridge confirms, so underlying rows are never left exposed to dead taps
        expect(screen.getByText(TOS.title)).toBeInTheDocument()
        const primaryBtn = screen.getByRole('button', { name: /Continue/i })
        expect(primaryBtn).toBeDisabled()
        expect(screen.getByRole('button', { name: TOS.notNow })).toBeDisabled()
        expect(onAccepted).not.toHaveBeenCalled()

        await act(async () => {
            resolveConfirm('accepted')
            await pendingClose
        })
        expect(onAccepted).toHaveBeenCalledTimes(1)
        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(onSkip).not.toHaveBeenCalled()
    })

    it('calls onAccepted on unconfirmed and marks only that exact accept-tos action key', async () => {
        mockResolveClose.mockResolvedValue('unconfirmed')
        const { onAccepted, onComplete } = renderStep(jest.fn(), jest.fn(), jest.fn(), 'accept-tos')
        await openTos()

        await act(async () => closeIframe?.('tos_accepted'))
        expect(onAccepted).toHaveBeenCalledTimes(1)
        expect(onComplete).toHaveBeenCalledTimes(1)

        const { result } = renderHook(() => useAcceptedBridgeTosKeys('user-1'))
        expect(result.current.has('accept-tos')).toBe(true)
        expect(result.current.has('accept-tos:sepa')).toBe(false)
    })

    it('keeps confirming and marks the original actionKey even if actionKey refreshes to SEPA v2 mid-confirmation', async () => {
        let resolveConfirm!: (value: CloseOutcome) => void
        mockResolveClose.mockImplementationOnce(
            () =>
                new Promise<CloseOutcome>((resolve) => {
                    resolveConfirm = resolve
                })
        )
        const { rerender, onAccepted, onComplete, onSkip } = renderStep(jest.fn(), jest.fn(), jest.fn(), 'accept-tos')
        await openTos()

        let pendingClose!: Promise<void>
        await act(async () => {
            pendingClose = Promise.resolve(closeIframe?.('tos_accepted'))
            await Promise.resolve()
        })

        // Simulate /users/me advancing to SEPA v2 while base terms confirmation is still polling
        rerender(
            <IntlWrapper>
                <BridgeTosStep
                    visible
                    actionKey="accept-tos:sepa"
                    onAccepted={onAccepted}
                    onComplete={onComplete}
                    onSkip={onSkip}
                />
            </IntlWrapper>
        )
        expect(screen.getByRole('button', { name: /Continue/i })).toBeDisabled()

        await act(async () => {
            resolveConfirm('unconfirmed')
            await pendingClose
        })
        expect(onAccepted).toHaveBeenCalledTimes(1)
        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(onComplete).toHaveBeenCalledWith('accept-tos')

        const { result } = renderHook(() => useAcceptedBridgeTosKeys('user-1'))
        expect(result.current.has('accept-tos')).toBe(true)
        expect(result.current.has('accept-tos:sepa')).toBe(false)
    })

    it('keeps the original actionKey when retrying a failed confirmation after actionKey refreshes', async () => {
        mockResolveClose.mockResolvedValueOnce('failed').mockResolvedValueOnce('unconfirmed')
        const { rerender, onAccepted, onComplete, onSkip } = renderStep(jest.fn(), jest.fn(), jest.fn(), 'accept-tos')
        await openTos()
        await act(async () => closeIframe?.('tos_accepted'))
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()

        // A live refresh changes actionKey before the user taps Try again
        rerender(
            <IntlWrapper>
                <BridgeTosStep
                    visible
                    actionKey="accept-tos:sepa"
                    onAccepted={onAccepted}
                    onComplete={onComplete}
                    onSkip={onSkip}
                />
            </IntlWrapper>
        )
        await act(async () => screen.getByRole('button', { name: 'Try again' }).click())

        const { result } = renderHook(() => useAcceptedBridgeTosKeys('user-1'))
        expect(result.current.has('accept-tos')).toBe(true)
        expect(result.current.has('accept-tos:sepa')).toBe(false)
    })

    it.each(['accepted', 'unconfirmed'] as const)(
        'invalidates USER and deposit accounts queries when Bridge terms resolve as %s',
        async (outcome) => {
            mockResolveClose.mockResolvedValue(outcome)
            const queryClient = new QueryClient()
            const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries')
            render(
                <QueryClientProvider client={queryClient}>
                    <IntlWrapper>
                        <BridgeTosStep visible actionKey="accept-tos:sepa" onComplete={jest.fn()} onSkip={jest.fn()} />
                    </IntlWrapper>
                </QueryClientProvider>
            )
            await openTos()
            await act(async () => closeIframe?.('tos_accepted'))
            expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [USER] })
            expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
            const { result } = renderHook(() => useAcceptedBridgeTosKeys('user-1'))
            expect(result.current.has('accept-tos:sepa')).toBe(true)
            queryClient.clear()
        }
    )
})
