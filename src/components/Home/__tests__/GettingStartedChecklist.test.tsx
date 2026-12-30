/** @jest-environment jsdom */
/**
 * GettingStartedChecklist — the Home onboarding checklist (TASK-23054).
 *
 * Contract: four rows — Create account ✓ · Verify identity · Add money · Make
 * the first payment. Every open row stays tappable in any order; the first
 * row has the same border (no highlight on the next step); an ID check in
 * review says so. The first-payment row follows the one route
 * selector: card_qr → chooser, card → /card, qr → scanner, none → no row;
 * with no money, card_qr opens /card (it funds itself) and qr, or card_qr for
 * a user who chose QR at signup, opens Add money, or the ID check before it is done.
 */
import type { KycGate } from '@/features/paperwork-verification/kycGate'
import React from 'react'
import { render as rtlRender, screen, fireEvent } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import GettingStartedChecklist, { type ChecklistVerification } from '@/components/Home/GettingStartedChecklist'
import { idCheckRow } from '@/features/home/homeVerification'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import type { KycGate } from '@/features/paperwork-verification/kycGate'
import type { OnboardingState } from '@/utils/activation-step.utils'

const NEW_USER: OnboardingState = {
    verify: 'todo',
    addMoneyDone: false,
    firstPaymentDone: false,
    firstPaymentRoute: 'card_qr',
    step: 'verify',
}

const mockStartIdentityCheck = jest.fn()
const mockAccountStep = jest.fn()
/** what the checklist says about verification when the identity adds nothing to the onboarding rule */
const verificationOf = (onboarding: OnboardingState): ChecklistVerification => ({
    idRow: idCheckRow({ verify: onboarding.verify, identity: undefined, isTerminalFailure: false }),
    addMoney: { kind: 'default' },
    cardWord: null,
})
const render = (
    onboarding: Partial<OnboardingState> = {},
    showWelcome = true,
    signupPaymentChannel?: 'card' | 'qr' | 'bank' | null,
    verification: Partial<ChecklistVerification> = {}
) =>
    rtlRender(
        <NuqsTestingAdapter searchParams="?returnTo=%2Fprofile">
            <GettingStartedChecklist
                onboarding={{ ...NEW_USER, ...onboarding }}
                showWelcome={showWelcome}
                onStartIdentityCheck={mockStartIdentityCheck}
                signupPaymentChannel={signupPaymentChannel}
                verification={{ ...verificationOf({ ...NEW_USER, ...onboarding }), ...verification }}
                onAccountStep={mockAccountStep}
            />
        </NuqsTestingAdapter>,
        { wrapper: IntlWrapper }
    )

const mockPush = jest.fn()
const mockSetHomeDrawer = jest.fn()
const mockSetIsQRScannerOpen = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/features/home/useHomeDrawer', () => ({
    useHomeDrawer: () => [null, mockSetHomeDrawer],
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsQRScannerOpen: mockSetIsQRScannerOpen }),
}))
const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))

// the standing-accounts flag rewrites the add-money subtitle; off by default
let mockDepositAccounts = false
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({
    useDepositAccountsEnabled: () => mockDepositAccounts,
}))

// the live spendable balance: $5 by default, so the payment row keeps its route
let mockWallet: { spendableBalance: bigint | undefined; isSpendableBalanceSettled: boolean }
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => mockWallet }))

let mockRestrictions = { banking: false, card: false }
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => mockRestrictions,
}))

// icons are SVG components; here each one names itself
jest.mock('@/components/Global/Icons/Icon', () => ({
    ...jest.requireActual('@/components/Global/Icons/Icon'),
    Icon: ({ name }: { name: string }) => <span data-icon={name} />,
}))

// the mascot is a lottie animation; here it is a marker
jest.mock('@/components/Global/PeanutMascot', () => ({
    __esModule: true,
    default: () => <span data-testid="mascot" />,
}))

// the identity status drawer is its own component; here it is a marker that says whether it is open
jest.mock('@/components/Kyc/KycStatusDrawer', () => ({
    KycStatusDrawer: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div>identity-status-drawer</div> : null),
}))

// the chooser is its own component; here it is a marker that says whether it is open, with its Scan QR button
jest.mock('@/components/Home/FirstPaymentChooser', () => ({
    __esModule: true,
    default: ({ open, onScanQr }: { open: boolean; onScanQr: () => void }) =>
        open ? (
            <div>
                first-payment-chooser
                <button onClick={onScanQr}>chooser-scan-qr</button>
            </div>
        ) : null,
}))

let mockKycGate: KycGate | null = null
jest.mock('@/features/paperwork-verification/useKycGate', () => ({
    useKycGate: () => mockKycGate,
}))

jest.mock('@/components/Home/KycGateDepositDrawer', () => ({
    KycGateDepositDrawer: ({ targetUsd, onClose }: { targetUsd: number; onClose: () => void }) => (
        <div data-testid="kyc-gate-deposit-drawer">
            gate-deposit-drawer:{targetUsd}
            <button onClick={onClose}>close-gate-drawer</button>
        </div>
    ),
}))

describe('GettingStartedChecklist', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockRestrictions = { banking: false, card: false }
        mockDepositAccounts = false
        mockKycGate = null
        mockWallet = { spendableBalance: 5_000_000n, isSpendableBalanceSettled: true }
    })

    it('renders four rows, account pre-checked, 1 of 4 done for a new user', () => {
        render()
        expect(screen.getAllByTestId(/^checklist-/)).toHaveLength(4)
        expect(screen.getByText('Create account')).toBeInTheDocument()
        expect(screen.getByText('Verify identity')).toBeInTheDocument()
        expect(screen.getByText('Add money')).toBeInTheDocument()
        expect(screen.getByText('First payment')).toBeInTheDocument()
        expect(screen.getByText('1 of 4 done')).toBeInTheDocument()
        // the three open rows are tappable; the done account row is not
        expect(screen.getAllByRole('button')).toHaveLength(3)
    })

    it('every row has the same border: no highlight on the next step', () => {
        render({ verify: 'in_review', addMoneyDone: false, step: 'add_money' })
        for (const row of screen.getAllByTestId(/^checklist-/)) {
            // focus-visible outlines are the focus state, not a highlight
            expect(row.className).not.toMatch(/(^|\s)(outline-2|outline-action-primary|border-action-primary)/)
            expect(row).toHaveClass('border-border-default')
        }
    })

    it('an ID check in review says so on its subtitle line', () => {
        render({ verify: 'in_review', step: 'add_money' })
        expect(screen.getByText('Documents in review')).toBeInTheDocument()
        expect(screen.queryByText('One-time ID check')).not.toBeInTheDocument()
    })

    describe('the Verify row, per state (never the Accounts list)', () => {
        it('not started: starts the ID check in place', () => {
            render()
            fireEvent.click(screen.getByText('Verify identity'))
            expect(mockStartIdentityCheck).toHaveBeenCalled()
            expect(mockPush).not.toHaveBeenCalled()
        })

        it('not started, wherever bank rails or the card are closed: the same start, never a route of its own', () => {
            for (const restrictions of [
                { banking: true, card: false },
                { banking: true, card: true },
            ]) {
                mockStartIdentityCheck.mockClear()
                mockRestrictions = restrictions
                const { unmount } = render()
                fireEvent.click(screen.getByText('Verify identity'))
                expect(mockStartIdentityCheck).toHaveBeenCalledTimes(1)
                expect(mockPush).not.toHaveBeenCalled()
                unmount()
            }
        })

        it('in review: "Documents in review", the tap shows the status and starts nothing', () => {
            render({ verify: 'in_review', step: 'add_money' })
            expect(screen.getByText('Documents in review')).toBeInTheDocument()
            fireEvent.click(screen.getByText('Verify identity'))
            expect(screen.getByText('identity-status-drawer')).toBeInTheDocument()
            expect(mockStartIdentityCheck).not.toHaveBeenCalled()
            expect(mockPush).not.toHaveBeenCalled()
        })

        it('action needed: says so, and the tap opens the fix (the status drawer with resubmit)', () => {
            render({ verify: 'action_required' })
            expect(screen.getByText('Action needed')).toBeInTheDocument()
            expect(screen.queryByText('One-time ID check')).not.toBeInTheDocument()
            fireEvent.click(screen.getByText('Verify identity'))
            expect(screen.getByText('identity-status-drawer')).toBeInTheDocument()
            expect(mockStartIdentityCheck).not.toHaveBeenCalled()
            expect(mockPush).not.toHaveBeenCalled()
        })

        it('failed on a duplicate ID: the row reads the one rule’s title', () => {
            rtlRender(
                <NuqsTestingAdapter>
                    <GettingStartedChecklist
                        onboarding={{ ...NEW_USER, verify: 'failed' }}
                        verification={verificationOf({ ...NEW_USER, verify: 'failed' })}
                        onAccountStep={mockAccountStep}
                        refusalTitleKey="kyc.rejectLabels.DUPLICATE.title"
                    />
                </NuqsTestingAdapter>,
                { wrapper: IntlWrapper }
            )
            expect(screen.getByText('Duplicate account')).toBeInTheDocument()
            expect(screen.queryByText('The documents were not accepted')).not.toBeInTheDocument()
        })

        it('failed: says the documents were not accepted, not "Failed", and is not tappable', () => {
            render({ verify: 'failed' })
            expect(screen.getByText('The documents were not accepted')).toBeInTheDocument()
            expect(screen.queryByText('Failed')).not.toBeInTheDocument()
            fireEvent.click(screen.getByText('Verify identity'))
            expect(mockStartIdentityCheck).not.toHaveBeenCalled()
            expect(screen.queryByText('identity-status-drawer')).not.toBeInTheDocument()
        })

        // Staging, 2026-11-03: the card asked for a proof of address after the ID check passed,
        // and the done row was the way back to the check's status, which names it.
        it('done: "ID verified", and tapping it opens the check status, never a new check', () => {
            render({ verify: 'done', step: 'add_money' })
            expect(screen.getByText('ID verified')).toBeInTheDocument()
            expect(screen.getByTestId('checklist-verify-identity')).toHaveAttribute('role', 'button')
            fireEvent.click(screen.getByText('Verify identity'))
            expect(screen.getByText('identity-status-drawer')).toBeInTheDocument()
            expect(mockStartIdentityCheck).not.toHaveBeenCalled()
        })
    })

    it('Add money is tappable before verify and opens the full picker', () => {
        render()
        fireEvent.click(screen.getByText('Add money'))
        expect(mockPush).toHaveBeenCalledWith('/add-money')
        expect(mockSetHomeDrawer).not.toHaveBeenCalled()
    })

    it('money in before the ID check: Add money done, verify still open, 2 of 4', () => {
        render({ addMoneyDone: true })
        expect(screen.getByTestId('checklist-add-money')).not.toHaveAttribute('role')
        expect(screen.getByText('2 of 4 done')).toBeInTheDocument()
    })

    it('verified and funded: the first payment is the one open row, 3 of 4', () => {
        render({ verify: 'done', addMoneyDone: true, step: 'first_payment' })
        expect(screen.getByText('3 of 4 done')).toBeInTheDocument()
    })

    describe('first-payment row follows the route', () => {
        it('card and QR: both named, the tap opens the chooser', () => {
            render({ firstPaymentRoute: 'card_qr' })
            expect(screen.getByText('Get the card or pay a QR')).toBeInTheDocument()
            fireEvent.click(screen.getByText('First payment'))
            expect(screen.getByText('first-payment-chooser')).toBeInTheDocument()
        })

        it("the chooser's Scan QR, with money in: the scanner", () => {
            render({ firstPaymentRoute: 'card_qr', verify: 'done' })
            fireEvent.click(screen.getByText('First payment'))
            fireEvent.click(screen.getByText('chooser-scan-qr'))
            expect(mockSetIsQRScannerOpen).toHaveBeenCalledWith(true)
            expect(mockPush).not.toHaveBeenCalled()
        })

        // Release 171 review round 2: the chooser's Scan QR opened the scanner at $0, the replays' largest drop-off
        it.each([
            ['done', () => expect(mockPush).toHaveBeenCalledWith('/add-money')],
            ['todo', () => expect(mockStartIdentityCheck).toHaveBeenCalledTimes(1)],
        ] as const)(
            "the chooser's Scan QR once the balance settles at $0, ID check %s: money first, as the row does",
            (verify, expectMoneyFirst) => {
                // the chooser opened while the balance was still loading
                mockWallet = { spendableBalance: undefined, isSpendableBalanceSettled: false }
                const onboarding = { ...NEW_USER, firstPaymentRoute: 'card_qr' as const, verify }
                const tree = () => (
                    <NuqsTestingAdapter>
                        <GettingStartedChecklist
                            onboarding={onboarding}
                            verification={verificationOf(onboarding)}
                            onAccountStep={mockAccountStep}
                            onStartIdentityCheck={mockStartIdentityCheck}
                        />
                    </NuqsTestingAdapter>
                )
                const view = rtlRender(tree(), { wrapper: IntlWrapper })
                fireEvent.click(screen.getByText('First payment'))
                mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
                view.rerender(tree())
                fireEvent.click(screen.getByText('chooser-scan-qr'))
                expectMoneyFirst()
                expect(mockSetIsQRScannerOpen).not.toHaveBeenCalled()
            }
        )

        it('qr: QR copy, the tap opens the scanner', () => {
            render({ firstPaymentRoute: 'qr' })
            expect(screen.getByText('Pay a QR code')).toBeInTheDocument()
            fireEvent.click(screen.getByText('First payment'))
            expect(mockSetIsQRScannerOpen).toHaveBeenCalledWith(true)
        })

        // Release 171 replays, pattern 1: 243 people opened the scanner with $0 and left
        it('qr, verified, with no money: the tap opens Add money, not the scanner', () => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
            render({ firstPaymentRoute: 'qr', verify: 'done' })
            fireEvent.click(screen.getByText('First payment'))
            expect(mockPush).toHaveBeenCalledWith('/add-money')
            expect(mockSetIsQRScannerOpen).not.toHaveBeenCalled()
        })

        // R171 journey review: before the ID check every Add money way says to verify first
        it('qr, not verified, with no money: the tap starts the ID check, not Add money', () => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
            render({ firstPaymentRoute: 'qr', verify: 'todo' })
            fireEvent.click(screen.getByText('First payment'))
            expect(mockStartIdentityCheck).toHaveBeenCalledTimes(1)
            expect(mockPush).not.toHaveBeenCalled()
            expect(mockSetIsQRScannerOpen).not.toHaveBeenCalled()
        })

        // Release 171 review round 2: Add money took the card away from a user the card is open to,
        // though the card's own flow funds its $10 in place
        it.each(['done', 'todo'] as const)('card_qr, ID check %s, with no money: the tap opens the card', (verify) => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
            render({ firstPaymentRoute: 'card_qr', verify })
            fireEvent.click(screen.getByText('First payment'))
            expect(mockPush).toHaveBeenCalledWith('/card')
            expect(mockPush).not.toHaveBeenCalledWith('/add-money')
            expect(mockStartIdentityCheck).not.toHaveBeenCalled()
            expect(screen.queryByText('first-payment-chooser')).toBeNull()
        })

        it.each(['card', 'bank', null, undefined] as const)(
            'card_qr with no money and signup choice %s: the card icon, and the tap opens the card',
            (channel) => {
                mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
                render({ firstPaymentRoute: 'card_qr', verify: 'done' }, true, channel)
                expect(firstPaymentIcon()).toBe('credit-card')
                fireEvent.click(screen.getByText('First payment'))
                expect(mockPush).toHaveBeenCalledWith('/card')
            }
        )

        it('card_qr with no money, verified, QR chosen at signup: the QR icon, and the tap opens Add money', () => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
            render({ firstPaymentRoute: 'card_qr', verify: 'done' }, true, 'qr')
            expect(firstPaymentIcon()).toBe('qr-code')
            fireEvent.click(screen.getByText('First payment'))
            expect(mockPush.mock.calls).toEqual([['/add-money']])
            expect(mockSetIsQRScannerOpen).not.toHaveBeenCalled()
            expect(screen.queryByText('first-payment-chooser')).toBeNull()
        })

        it('card_qr with no money, not verified, QR chosen at signup: the tap starts the ID check', () => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
            render({ firstPaymentRoute: 'card_qr', verify: 'todo' }, true, 'qr')
            fireEvent.click(screen.getByText('First payment'))
            expect(mockStartIdentityCheck).toHaveBeenCalledTimes(1)
            expect(mockPush).not.toHaveBeenCalled()
        })

        it('card_qr with no money, QR chosen at signup, card under review: the row and the tap are the card', () => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
            render({ firstPaymentRoute: 'card_qr', verify: 'done' }, true, 'qr', { cardWord: 'under_review' })
            expect(firstPaymentIcon()).toBe('credit-card')
            fireEvent.click(screen.getByText('First payment'))
            expect(mockPush).toHaveBeenCalledWith('/card')
        })

        it('card_qr with money in, QR chosen at signup: the tap still opens the chooser', () => {
            render({ firstPaymentRoute: 'card_qr', verify: 'done' }, true, 'qr')
            fireEvent.click(screen.getByText('First payment'))
            expect(screen.getByText('first-payment-chooser')).toBeInTheDocument()
            expect(mockPush).not.toHaveBeenCalled()
        })

        it('a check that needs the user, with no money: the tap opens its status, as the Verify row does', () => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
            render({ firstPaymentRoute: 'qr', verify: 'action_required' })
            fireEvent.click(screen.getByText('First payment'))
            expect(screen.getByText('identity-status-drawer')).toBeInTheDocument()
            expect(mockStartIdentityCheck).not.toHaveBeenCalled()
            expect(mockPush).not.toHaveBeenCalled()
        })

        it('with no money and an account that asks for a step, the tap starts that step, as Add money does', () => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
            render({ firstPaymentRoute: 'qr', verify: 'done' }, true, undefined, {
                addMoney: { kind: 'account', account: { currency: 'USD', transfer: false }, word: 'action_needed' },
            })
            fireEvent.click(screen.getByText('First payment'))
            expect(mockAccountStep).toHaveBeenCalledWith('USD')
            expect(mockSetIsQRScannerOpen).not.toHaveBeenCalled()
        })

        // Chip on #4364: a deposit landing refreshes the balance while the last settled read was zero
        it('a balance refreshing keeps the route: the tap opens the scanner', () => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: false }
            render({ firstPaymentRoute: 'qr' })
            fireEvent.click(screen.getByText('First payment'))
            expect(mockSetIsQRScannerOpen).toHaveBeenCalledWith(true)
            expect(mockPush).not.toHaveBeenCalled()
        })

        it('a balance still loading keeps the route: the tap opens the scanner', () => {
            mockWallet = { spendableBalance: undefined, isSpendableBalanceSettled: false }
            render({ firstPaymentRoute: 'qr' })
            fireEvent.click(screen.getByText('First payment'))
            expect(mockSetIsQRScannerOpen).toHaveBeenCalledWith(true)
        })

        it('the card route keeps /card with no money: the card flow asks for its own funding', () => {
            mockWallet = { spendableBalance: 0n, isSpendableBalanceSettled: true }
            render({ firstPaymentRoute: 'card', cardHeld: true })
            fireEvent.click(screen.getByText('First payment'))
            expect(mockPush).toHaveBeenCalledWith('/card')
        })

        it('a held card (issued or applied for) says pay with it, never get it again', () => {
            render({ firstPaymentRoute: 'card', cardHeld: true })
            expect(screen.getByText('Pay with the card')).toBeInTheDocument()
            fireEvent.click(screen.getByText('First payment'))
            expect(mockPush).toHaveBeenCalledWith('/card')
        })

        it('switches copy when the card becomes held (application submitted mid-session)', () => {
            const onboarding = { ...NEW_USER, firstPaymentRoute: 'card' as const, cardHeld: false }
            const view = rtlRender(
                <NuqsTestingAdapter>
                    <GettingStartedChecklist
                        onboarding={onboarding}
                        verification={verificationOf(onboarding)}
                        onAccountStep={mockAccountStep}
                    />
                </NuqsTestingAdapter>,
                { wrapper: IntlWrapper }
            )
            expect(screen.getByText('Get the Peanut Card')).toBeInTheDocument()
            view.rerender(
                <NuqsTestingAdapter>
                    <GettingStartedChecklist
                        onboarding={{ ...onboarding, cardHeld: true }}
                        verification={verificationOf(onboarding)}
                        onAccountStep={mockAccountStep}
                    />
                </NuqsTestingAdapter>
            )
            expect(screen.getByText('Pay with the card')).toBeInTheDocument()
            expect(screen.queryByText('Get the Peanut Card')).not.toBeInTheDocument()
        })

        it('a held card with QR open', () => {
            render({ firstPaymentRoute: 'card_qr', cardHeld: true })
            expect(screen.getByText('Pay with the card or a QR')).toBeInTheDocument()
        })

        it('card only: card copy, the tap opens /card', () => {
            render({ firstPaymentRoute: 'card' })
            expect(screen.getByText('Get the Peanut Card')).toBeInTheDocument()
            fireEvent.click(screen.getByText('First payment'))
            expect(mockPush).toHaveBeenCalledWith('/card')
        })

        const firstPaymentIcon = () =>
            screen.getByTestId('checklist-first-payment').querySelector('[data-icon]')?.getAttribute('data-icon')

        it.each([
            ['card_qr', 'card', 'credit-card'],
            ['card_qr', 'qr', 'qr-code'],
            // an account made before the signup question
            ['card_qr', null, 'credit-card'],
            ['card_qr', undefined, 'credit-card'],
            ['card', null, 'credit-card'],
            ['qr', 'card', 'qr-code'],
            ['pending', 'card', 'credit-card'],
            ['pending', 'qr', 'qr-code'],
            ['pending', null, 'credit-card'],
        ] as const)('route %s with signup choice %s draws %s', (firstPaymentRoute, channel, icon) => {
            render({ firstPaymentRoute }, true, channel)
            expect(firstPaymentIcon()).toBe(icon)
        })

        it('none: no payment row — 3 of 3 done once verified and funded, one done row shown', () => {
            render({ firstPaymentRoute: 'none', verify: 'done', addMoneyDone: true, step: 'completed' })
            expect(screen.getAllByTestId(/^checklist-/)).toHaveLength(1)
            expect(screen.queryByText('First payment')).not.toBeInTheDocument()
            expect(screen.getByText('3 of 3 done')).toBeInTheDocument()
        })
    })

    it('pending card eligibility: the payment row holds its place with a placeholder and no tap', () => {
        render({ verify: 'done', addMoneyDone: true, firstPaymentRoute: 'pending', step: 'first_payment' })
        const row = screen.getByTestId('checklist-first-payment')
        expect(row).not.toHaveAttribute('role')
        expect(row.querySelector('.animate-pulse')).not.toBeNull()
        expect(screen.getByText('3 of 4 done')).toBeInTheDocument()
    })

    describe('every row is one height: title plus one subtitle line, in every state', () => {
        const states: Array<[string, Partial<OnboardingState>]> = [
            ['new user', {}],
            ['in review', { verify: 'in_review', step: 'add_money' }],
            ['verified and funded', { verify: 'done', addMoneyDone: true, step: 'first_payment' }],
            ['pending card', { verify: 'done', addMoneyDone: true, firstPaymentRoute: 'pending' }],
        ]
        it.each(states)('%s', (_label, onboarding) => {
            render(onboarding)
            for (const row of screen.getAllByTestId(/^checklist-/)) {
                const lines = row.querySelectorAll('span.text-body-m-semibold, span.text-body-s, .animate-pulse')
                // one title line, one subtitle line (text or placeholder)
                expect(lines).toHaveLength(2)
                for (const line of row.querySelectorAll('span.text-body-m-semibold, span.text-body-s')) {
                    expect(line).toHaveClass('truncate')
                }
            }
        })

        it('done rows keep a subtitle', () => {
            render()
            expect(screen.getByText('Username ready')).toBeInTheDocument()
            render({ verify: 'done', step: 'add_money' })
            expect(screen.getByText('ID verified')).toBeInTheDocument()
            render({ verify: 'done', addMoneyDone: true, step: 'first_payment' })
            expect(screen.getByText('Money received')).toBeInTheDocument()
        })

        it('the in-review row says so on its subtitle line', () => {
            render({ verify: 'in_review', step: 'add_money' })
            expect(screen.getByText('Documents in review')).toBeInTheDocument()
        })
    })

    describe('add-money subtitle', () => {
        it('names both routes', () => {
            render()
            expect(screen.getByText('Bank transfer or crypto')).toBeInTheDocument()
        })

        it('names the standing account once deposit accounts are live', () => {
            mockDepositAccounts = true
            render()
            expect(screen.getByText('Bank details or crypto')).toBeInTheDocument()
        })

        it('drops the bank half for a residence no bank provider onboards', () => {
            mockRestrictions = { banking: true, card: false }
            render()
            expect(screen.getByText('Crypto from any wallet')).toBeInTheDocument()
            expect(screen.queryByText(/Bank/)).not.toBeInTheDocument()
        })
    })
})

describe('GettingStartedChecklist — no Hide (TASK-23340)', () => {
    it('keeps the list with only the payment row left: it goes away only when every row is done', () => {
        render({ verify: 'done', addMoneyDone: true, step: 'first_payment' })
        expect(screen.queryByText('Hide')).not.toBeInTheDocument()
    })
})

describe('GettingStartedChecklist — welcome card and one done row', () => {
    it('heads the list with the progress: the top card, the first row joined under it', () => {
        render()
        expect(screen.getByTestId('onboarding-progress')).toHaveClass('rounded-t-sm')
        expect(screen.getByTestId('onboarding-progress')).toContainElement(screen.getByTestId('onboarding-welcome'))
        expect(screen.getAllByTestId(/^checklist-/)[0]).toHaveClass('border-t-0')
    })

    it('keeps the progress and every checklist step after the welcome expires', () => {
        render({}, false)
        expect(screen.queryByTestId('onboarding-welcome')).not.toBeInTheDocument()
        expect(screen.getByTestId('onboarding-progress')).toHaveTextContent('1 of 4 done')
        expect(screen.getAllByTestId(/^checklist-/)).toHaveLength(4)
        fireEvent.click(screen.getByText('Add money'))
        expect(mockPush).toHaveBeenCalledWith('/add-money')
        expect(mockSetHomeDrawer).not.toHaveBeenCalled()
    })

    it('welcomes with the real step count and the progress', () => {
        render()
        // visible title (hidden from screen readers) plus its spoken form
        expect(screen.getAllByText('Welcome to Peanut!')).toHaveLength(2)
        expect(screen.getByText('3 steps left to pay, send and receive')).toBeInTheDocument()
        expect(screen.getByText('1 of 4 done')).toBeInTheDocument()
    })

    it('counts the steps left when there is no payment row', () => {
        render({ firstPaymentRoute: 'none' })
        expect(screen.getByText('2 steps left to pay, send and receive')).toBeInTheDocument()
        expect(screen.getByText('1 of 3 done')).toBeInTheDocument()
    })

    it('shows only the latest done row, and every open row in order', () => {
        render({ verify: 'done', addMoneyDone: true, step: 'first_payment' })
        const ids = screen.getAllByTestId(/^checklist-/).map((row) => row.getAttribute('data-testid'))
        expect(ids).toEqual(['checklist-add-money', 'checklist-first-payment'])
    })

    it('a done row after an open one: the open row stays, the latest done one shows', () => {
        render({ addMoneyDone: true })
        const ids = screen.getAllByTestId(/^checklist-/).map((row) => row.getAttribute('data-testid'))
        expect(ids).toEqual(['checklist-verify-identity', 'checklist-add-money', 'checklist-first-payment'])
    })

    // TASK-25133, spec 6.1: the checklist carries every verification state on the row of its step
    describe('verification states on their rows', () => {
        beforeEach(() => jest.clearAllMocks())

        const yellow = (id: string) =>
            !!screen.getByTestId(`checklist-${id}`).querySelector('.bg-background-icon-bubble-yellow')

        it.each([
            ['start', 'One-time ID check'],
            ['continue', 'Continue the ID check'],
            ['in_review', 'Documents in review'],
            ['selfie_retake', 'The selfie needs a retake'],
            ['action_needed', 'Action needed'],
        ] as const)('the Verify row, %s: "%s"', (idRow, line) => {
            render({ verify: idRow === 'in_review' ? 'in_review' : 'action_required' }, true, undefined, { idRow })
            expect(screen.getByText(line)).toBeInTheDocument()
            expect(yellow('verify-identity')).toBe(idRow === 'selfie_retake' || idRow === 'action_needed')
            // the yellow bubble is the whole signal, as on Add money and in the mock: no attention chip too
            expect(
                screen.getByTestId('checklist-verify-identity').querySelector('.bg-background-badge-attention')
            ).toBeNull()
        })

        it('a selfie retake opens the identity status, which starts it', () => {
            render({ verify: 'action_required' }, true, undefined, { idRow: 'selfie_retake' })
            fireEvent.click(screen.getByText('Verify identity'))
            expect(screen.getByText('identity-status-drawer')).toBeInTheDocument()
        })

        it.each([
            ['under_review', 'USD account · Under review'],
            ['getting_ready', 'USD account · Getting ready'],
            ['not_set_up', 'USD account · Not set up'],
            ['not_approved', 'USD account · Not approved'],
        ] as const)('the Add money row names the declared account, %s, and opens Add money', (word, line) => {
            render({ verify: 'done', step: 'add_money' }, true, undefined, {
                addMoney: { kind: 'account', account: { currency: 'USD', transfer: false }, word },
            })
            expect(screen.getByText(line)).toBeInTheDocument()
            expect(yellow('add-money')).toBe(false)
            fireEvent.click(screen.getByText('Add money'))
            expect(mockPush).toHaveBeenCalledWith('/add-money')
            expect(mockAccountStep).not.toHaveBeenCalled()
        })

        it('Action needed on the declared account: a yellow row that opens its step', () => {
            render({ verify: 'done', step: 'add_money' }, true, undefined, {
                addMoney: { kind: 'account', account: { currency: 'USD', transfer: false }, word: 'action_needed' },
            })
            expect(screen.getByText('USD account · Action needed')).toBeInTheDocument()
            expect(yellow('add-money')).toBe(true)
            fireEvent.click(screen.getByText('Add money'))
            expect(mockAccountStep).toHaveBeenCalledWith('USD')
            expect(mockPush).not.toHaveBeenCalled()
        })

        it('a local transfer is named by its currency', () => {
            render({ verify: 'done', step: 'add_money' }, true, undefined, {
                addMoney: { kind: 'account', account: { currency: 'ARS', transfer: true }, word: 'getting_ready' },
            })
            expect(screen.getByText('ARS · Getting ready')).toBeInTheDocument()
        })

        it('money received keeps the done line, whatever an account says', () => {
            render({ verify: 'done', addMoneyDone: true, step: 'first_payment' }, true, undefined, {
                addMoney: { kind: 'account', account: { currency: 'USD', transfer: false }, word: 'action_needed' },
            })
            expect(screen.getByText('Money received')).toBeInTheDocument()
        })

        it.each([
            ['under_review', 'Peanut Card · Under review'],
            ['not_approved', 'Peanut Card · Not approved'],
        ] as const)('the First payment row with a declared card, %s', (cardWord, line) => {
            render({ verify: 'done', step: 'add_money' }, true, 'card', { cardWord })
            expect(screen.getByText(line)).toBeInTheDocument()
            expect(screen.queryByText('Get the card or pay a QR')).not.toBeInTheDocument()
        })

        it('an already-opened EUR account at $0 names EUR ready and opens its bank details directly', () => {
            render({ verify: 'done', step: 'add_money' }, true, undefined, {
                addMoney: { kind: 'open_account', account: { currency: 'EUR', corridor: 'SEPA_EU' } },
            })
            expect(screen.getByText('EUR account ready · Copy details')).toBeInTheDocument()
            fireEvent.click(screen.getByText('Add money'))
            expect(mockPush).toHaveBeenCalledWith('/add-money?method=bank&step=details&corridor=SEPA_EU')
        })

        it('deposit-arm gated user tapping Add money opens the gate $10 crypto drawer instead of /add-money', () => {
            mockKycGate = { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0 }
            render({ verify: 'todo', addMoneyDone: false, step: 'verify' })
            fireEvent.click(screen.getByText('Add money'))
            expect(screen.getByTestId('kyc-gate-deposit-drawer')).toHaveTextContent('gate-deposit-drawer:10')
            expect(mockPush).not.toHaveBeenCalled()
        })

        it('deposit-arm gated user who may pay by card goes to the gate, which offers both ways', () => {
            mockKycGate = { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0, cardOffered: true }
            render({ verify: 'todo', addMoneyDone: false, step: 'verify' })
            expect(screen.getByText('10 USD unlocks the account')).toBeInTheDocument()
            fireEvent.click(screen.getByText('Add money'))
            expect(mockPush).toHaveBeenCalledWith('/verify')
            expect(screen.queryByTestId('kyc-gate-deposit-drawer')).not.toBeInTheDocument()
        })

        it.each([
            [
                'chosen',
                {
                    mode: 'payment' as const,
                    choice: {
                        payment: { requiredUsd: 10, paidUsd: 0, status: 'confirming' as const },
                        deposit: { requiredUsd: 100, depositedUsd: 0 },
                    },
                },
            ],
            ['assigned', { mode: 'payment' as const, paymentStatus: 'PROCESSING' as const }],
        ])('a payment on its way is named, and no more money is asked for: %s', (_name, over) => {
            mockKycGate = { required: true, requiredUsd: 10, depositedUsd: 0, ...over }
            render({ verify: 'todo', addMoneyDone: false, step: 'verify' })
            expect(screen.getByText('Payment on its way')).toBeInTheDocument()
            expect(screen.queryByText('Pay or add money first')).not.toBeInTheDocument()
        })

        it('deposit-arm gated user tapping Verify identity opens /verify gate splash', () => {
            mockKycGate = { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0 }
            render({ verify: 'todo', addMoneyDone: false, step: 'verify' })
            fireEvent.click(screen.getByText('Verify identity'))
            expect(mockPush).toHaveBeenCalledWith('/verify')
        })
    })
})
