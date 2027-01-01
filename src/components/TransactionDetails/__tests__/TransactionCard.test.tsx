/**
 * TransactionCard — clickable counterparty name.
 *
 * The counterparty name in a history row is a deep-link to that user's
 * profile (to repeat the send/request). The tap must:
 *   1. navigate to `/<username>` (via `profileUrl`) and NOT open the details
 *      drawer — `stopPropagation` keeps the name tap off the card's handler.
 *   2. leave the rest of the card opening the drawer as before.
 *   3. do nothing (no navigation) for an INELIGIBLE row — a link transaction
 *      or a raw 0x-address counterparty has no Peanut profile to link to.
 *
 * The real component is rendered; only leaf hooks/modules that don't matter to
 * the click wiring are mocked (router, haptic, drawer state, ENS lookup, auth).
 */
import React from 'react'
import { render as rtlRender, screen, fireEvent } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { personFrom } from '@/lib/person/person'
import TransactionCard from '../TransactionCard'
import { type TransactionDetails } from '../transactionTransformer'
import { type IconStatusType } from '@/components/Global/Badges/Badge'

const render = (ui: React.ReactElement) => rtlRender(ui, { wrapper: IntlWrapper })

const push = jest.fn()
const triggerHaptic = jest.fn()
const openTransactionDetails = jest.fn()

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push }),
}))

jest.mock('use-haptic', () => ({
    useHaptic: () => ({ triggerHaptic }),
}))

jest.mock('@/hooks/usePrimaryNameServer', () => ({
    usePrimaryNameServer: () => ({ primaryName: undefined }),
}))

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ invitedUsernamesSet: new Set(), user: null }),
}))

// The details drawer is lazy-loaded and never opened in these tests; stub it so
// the async Suspense resolution doesn't emit an act() warning.
jest.mock('../TransactionDetailsDrawer', () => ({
    TransactionDetailsDrawer: () => null,
}))

jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => {
        return React.createElement('img', props as Record<string, string>)
    },
}))

/** a completed payment to username `natalia` — the eligible (clickable) case. */
function eligibleTx(transactionCardType: 'send' | 'bank_request_fulfillment' = 'send'): TransactionDetails {
    return {
        id: 'tx-1',
        direction: transactionCardType === 'bank_request_fulfillment' ? 'bank_request_fulfillment' : 'send',
        status: 'completed',
        userName: 'natalia',
        isPeerActuallyUser: true,
        showFullName: false,
        isVerified: false,
        amount: 10,
        tokenSymbol: 'USDC',
        totalAmountCollected: 0,
        isRequestPotLink: false,
        extraDataForDrawer: {
            transactionCardType,
            isLinkTransaction: false,
        },
    } as unknown as TransactionDetails
}

function renderCard(transaction: TransactionDetails, type: 'send' | 'bank_request_fulfillment' = 'send') {
    return render(
        <TransactionCard
            type={type}
            name="natalia"
            amount={10}
            status="completed"
            transaction={transaction}
            isSelected={false}
            onOpen={openTransactionDetails}
            onClose={jest.fn()}
        />
    )
}

describe('TransactionCard — clickable counterparty name', () => {
    beforeEach(() => {
        push.mockClear()
        triggerHaptic.mockClear()
        openTransactionDetails.mockClear()
    })

    it('AC1: clicking the name navigates to /<username> and does NOT open the drawer', () => {
        renderCard(eligibleTx())

        fireEvent.click(screen.getByText('natalia'))

        expect(push).toHaveBeenCalledWith('/natalia')
        expect(openTransactionDetails).not.toHaveBeenCalled()
    })

    it('AC1b: a bank-fulfilled request payer name navigates to the Peanut profile', () => {
        renderCard(eligibleTx('bank_request_fulfillment'), 'bank_request_fulfillment')

        fireEvent.click(screen.getByText('natalia'))

        expect(push).toHaveBeenCalledWith('/natalia')
        expect(openTransactionDetails).not.toHaveBeenCalled()
    })

    it('AC2: clicking elsewhere on the card (the amount) opens the drawer', () => {
        renderCard(eligibleTx())

        // displayAmount for a completed send of $10 renders as "-$10"
        fireEvent.click(screen.getByText('-$10'))

        expect(openTransactionDetails).toHaveBeenCalledTimes(1)
        expect(push).not.toHaveBeenCalled()
    })

    // Ineligible rows: the name must not be a nav target. Eligibility itself
    // (link tx / raw address / non-user peer / empty username) is exhaustively
    // locked by transaction-predicates.test.ts; here we only confirm the
    // component honors it — one representative ineligible case (a link tx).
    it('AC3 (ineligible — link tx): the name is not a nav target — clicking it does not navigate', () => {
        const tx = eligibleTx()
        ;(tx.extraDataForDrawer as { isLinkTransaction: boolean }).isLinkTransaction = true

        renderCard(tx)

        fireEvent.click(screen.getByText('natalia'))

        expect(push).not.toHaveBeenCalled()
        // the click still bubbles to the card, which opens the drawer
        expect(openTransactionDetails).toHaveBeenCalledTimes(1)
    })
})

// TASK-21887: a received request is inbound money (the viewer created the
// request), so the row must carry the "+" — it used to render a negative amount.
// TASK-22452 moved the leading bubble off a fixed direction arrow onto the
// link's own state, so the arrow it used to draw is now the state glyph.
describe('TransactionCard — received request renders as inbound', () => {
    function requestTx(status: IconStatusType = 'pending'): TransactionDetails {
        const tx = eligibleTx()
        tx.direction = 'request_received'
        tx.status = status
        ;(tx.extraDataForDrawer as { transactionCardType: string }).transactionCardType = 'request'
        return tx
    }

    function renderRequest(status: IconStatusType) {
        return render(
            <TransactionCard
                type="request"
                name="natalia"
                amount={10}
                status={status}
                transaction={requestTx(status)}
                isSelected={false}
                onOpen={() => {}}
                onClose={() => {}}
            />
        )
    }

    it('draws a positive amount and never the outbound arrow', () => {
        const { container } = renderRequest('pending')

        expect(container.querySelector('svg.lucide-arrow-up-right')).toBeNull()
        expect(screen.getByText('+$10')).toBeInTheDocument()
    })

    // the state→bubble map (TASK-22452). one case per ruled row, so a changed
    // glyph or colour fails here rather than in a screenshot.
    it.each([
        ['pending', 'lucide-clock', 'bg-background-icon-bubble-gray'],
        ['processing', 'lucide-clock', 'bg-background-icon-bubble-gray'],
        ['completed', 'lucide-check', 'bg-background-icon-bubble-green'],
        ['cancelled', 'lucide-ban', 'bg-background-icon-bubble-gray'],
        ['refunded', 'lucide-ban', 'bg-background-icon-bubble-gray'],
        ['failed', 'lucide-triangle-alert', 'bg-background-icon-bubble-red'],
    ] as const)('a %s link row shows the %s bubble', (status, iconClass, bgClass) => {
        const { container } = renderRequest(status)

        const icon = container.querySelector(`svg.${iconClass}`)
        expect(icon).not.toBeNull()
        expect(icon!.closest(`.${bgClass}`)).not.toBeNull()
    })
})

// TASK-20700: the name's ellipsis only engages when every flex ancestor can
// shrink (min-w-0) and the leading slot and the trailing block refuse to
// (shrink-0). The DS ListItem owns that chain now, so this locks the invariant
// where it actually lives. A leading slot that could shrink let a long name
// squeeze the Pix logo out of the icon column.
describe('TransactionCard — long-name overflow containment', () => {
    it('keeps a min-w-0 chain around the name and shrink-0 on the leading slot and the amount block', () => {
        const tx = eligibleTx()
        ;(tx.extraDataForDrawer as Record<string, unknown>).isPix = true
        renderCard(tx)

        const nameEl = screen.getByText('natalia')
        const card = nameEl.closest('[data-testid="transaction-card"]') as HTMLElement

        // every flex ancestor between the row and the name can shrink
        let node: HTMLElement | null = nameEl.parentElement
        const flexAncestors: HTMLElement[] = []
        while (node && node !== card) {
            if (node.className.includes('flex')) flexAncestors.push(node)
            node = node.parentElement
        }
        expect(flexAncestors.length).toBeGreaterThan(0)
        flexAncestors.forEach((el) => expect(el.className).toContain('min-w-0'))

        // the Pix logo's slot and the amount cluster refuse to shrink
        const leadingSlot = screen.getByAltText('Icon').closest('.shrink-0')
        expect(card).toContainElement(leadingSlot as HTMLElement)
        expect(leadingSlot).not.toContainElement(nameEl)
        const trailing = screen.getByText('-$10').closest('.shrink-0')
        expect(card).toContainElement(trailing as HTMLElement)
        expect(trailing).not.toContainElement(nameEl)
    })

    it('sets no nowrap around the name, so its line clamp can draw the ellipsis', () => {
        renderCard(eligibleTx())

        const nameEl = screen.getByText('natalia')
        expect(nameEl).toHaveClass('line-clamp-1')
        const card = nameEl.closest('[data-testid="transaction-card"]') as HTMLElement
        let node: HTMLElement | null = nameEl.parentElement
        while (node && node !== card) {
            expect(node).not.toHaveClass('truncate')
            expect(node).not.toHaveClass('whitespace-nowrap')
            node = node.parentElement
        }
    })
})

/** A Rain card spend row; `cardPayment` overrides shape the flag cases. */
function cardSpendTx(cardPayment: Record<string, unknown>): TransactionDetails {
    const tx = eligibleTx()
    ;(tx.extraDataForDrawer as Record<string, unknown>).cardPayment = {
        merchantName: 'Savannah Taphouse',
        isRefund: false,
        settlementAdjusted: false,
        ...cardPayment,
    }
    return tx
}

// The '· Adjusted' feed flag — settlement cleared at a different amount than
// authorized. Refunds are excluded even when the BE forwards the flag on a
// negative-auth refund clear (they'd read "Refund · Adjusted" otherwise).
describe('TransactionCard — settlement-adjusted flag', () => {
    it('shows · Adjusted for an adjusted card spend', () => {
        renderCard(cardSpendTx({ settlementAdjusted: true }))
        expect(screen.getByText('· Adjusted')).toBeInTheDocument()
    })

    it('hides it for a non-adjusted card spend', () => {
        renderCard(cardSpendTx({ settlementAdjusted: false }))
        expect(screen.queryByText('· Adjusted')).not.toBeInTheDocument()
    })

    it('hides it for an adjusted card REFUND', () => {
        renderCard(cardSpendTx({ settlementAdjusted: true, isRefund: true }))
        expect(screen.queryByText('· Adjusted')).not.toBeInTheDocument()
    })
})

// The Rain-enriched merchant logo replaces the generic yellow card icon in the
// row's leading slot. A missing logo or a broken URL falls back to the generic
// icon (never a broken-image glyph).
describe('TransactionCard — merchant logo', () => {
    const img = (container: HTMLElement) => container.querySelector('img')

    it('renders the merchant logo as the row image when present', () => {
        const { container } = renderCard(cardSpendTx({ merchantLogo: 'https://logos.example/uber.png' }))
        expect(img(container)).toHaveAttribute('src', 'https://logos.example/uber.png')
    })

    it('renders the generic card icon (no image) when there is no logo', () => {
        const { container } = renderCard(cardSpendTx({ merchantLogo: null }))
        expect(img(container)).toBeNull()
        expect(container.querySelector('svg')).not.toBeNull()
    })

    it('falls back to the generic card icon when the logo URL fails to load', () => {
        const { container } = renderCard(cardSpendTx({ merchantLogo: 'https://logos.example/broken.png' }))
        const logo = img(container)
        expect(logo).not.toBeNull()

        fireEvent.error(logo!)

        expect(img(container)).toBeNull()
        expect(container.querySelector('svg')).not.toBeNull()
    })
})

// States board 17966:12128: failed amounts strike through — EXCEPT a failed
// card REFUND (credit still owed to the user; striking it reads as "this
// credit never counted"). Locks the carve-out kept from isDeclinedCardSpend.
describe('TransactionCard — failed strike-through and the refund carve-out', () => {
    function renderFailed(tx: TransactionDetails) {
        const failedTx = { ...tx, status: 'failed' } as TransactionDetails
        return render(
            <TransactionCard
                type="card_pay"
                name="natalia"
                amount={10}
                status="failed"
                transaction={failedTx}
                isSelected={false}
                onOpen={openTransactionDetails}
                onClose={jest.fn()}
            />
        )
    }

    it('strikes the amount of a failed card spend', () => {
        renderFailed(cardSpendTx({}))
        expect(screen.getByText('$10')).toHaveClass('line-through')
    })

    it('does NOT strike the amount of a failed card refund', () => {
        renderFailed(cardSpendTx({ isRefund: true }))
        expect(screen.getByText('$10')).not.toHaveClass('line-through')
    })
})

// PR #2813 review: open requests (unfulfilled request links + pots) never get
// the pending treatment in the feed row — no pending chip, no greyed amount.
// A settling request FULFILMENT (direction receive/send) keeps both.
describe('TransactionCard — open-request pending exemption', () => {
    // the icon-only Badge has no text; its pending background class is
    // the stable hook to assert presence/absence
    const pendingPill = (container: HTMLElement) => container.querySelector('.bg-background-badge-attention')

    function pendingTx(overrides: Partial<TransactionDetails>): TransactionDetails {
        return { ...eligibleTx(), status: 'pending', ...overrides } as TransactionDetails
    }

    function renderPending(tx: TransactionDetails, type: 'request' | 'send' | 'receive' = 'request') {
        return render(
            <TransactionCard
                type={type}
                name="natalia"
                amount={10}
                status="pending"
                transaction={tx}
                isSelected={false}
                onOpen={openTransactionDetails}
                onClose={jest.fn()}
            />
        )
    }

    it('shows no pending chip and no greyed amount for an open request', () => {
        const { container } = renderPending(pendingTx({ direction: 'request_received' }))
        expect(pendingPill(container)).toBeNull()
        expect(screen.getByText('+$10')).not.toHaveClass('opacity-40')
    })

    it('exempts request-pot rollups too', () => {
        const { container } = renderPending(pendingTx({ direction: 'receive', isRequestPotLink: true }), 'receive')
        expect(pendingPill(container)).toBeNull()
    })

    it('keeps the pending chip + greyed amount for a real pending payment', () => {
        const { container } = renderPending(pendingTx({ direction: 'send' }), 'send')
        expect(pendingPill(container)).not.toBeNull()
        expect(screen.getByText('-$10')).toHaveClass('opacity-40')
    })

    // ruled 2026-09-03 (Kush): a pending card payment keeps its full-strength
    // amount — the spend is already committed — while the pending chip stays
    it('keeps the amount full-strength for a pending card payment', () => {
        const tx = { ...cardSpendTx({}), status: 'pending' } as TransactionDetails
        const { container } = renderPending(tx, 'send')
        expect(pendingPill(container)).not.toBeNull()
        expect(screen.getByText('-$10')).not.toHaveClass('opacity-40')
    })

    // a pending refund CREDIT has not settled — full-strength would overpromise
    it('keeps a pending card refund greyed', () => {
        const tx = { ...cardSpendTx({ isRefund: true }), status: 'pending', direction: 'receive' } as TransactionDetails
        renderPending(tx, 'receive')
        expect(screen.getByText('+$10')).toHaveClass('opacity-40')
    })
})

// completeHistoryEntry blanks `currency.amount` to '' for a still-pending
// Bridge OFFRAMP row (history.utils.ts) rather than leaving the mirrored
// crypto-leg figure in place. The card must not render that blank/invalid
// amount as if it were a real converted "≈ CODE x" figure.
describe('TransactionCard — secondary currency line requires a valid amount', () => {
    function currencyTx(currency: TransactionDetails['currency']): TransactionDetails {
        return { ...eligibleTx(), currency } as TransactionDetails
    }

    it('renders the "≈ CODE x" line for a real converted amount', () => {
        renderCard(currencyTx({ amount: '105.9', code: 'EUR' }))
        expect(screen.getByText('≈ EUR 105.90')).toBeInTheDocument()
    })

    it('shows no ".00" on a round converted amount', () => {
        renderCard(currencyTx({ amount: '20.00', code: 'EUR' }))
        expect(screen.getByText('≈ EUR 20')).toBeInTheDocument()
    })

    it('hides the line for a blanked (pending, unconverted) amount', () => {
        renderCard(currencyTx({ amount: '', code: 'ARS' }))
        expect(screen.queryByText(/≈ ARS/)).toBeNull()
    })

    it('hides the line when currency.amount is missing entirely', () => {
        renderCard(currencyTx({ code: 'ARS' } as any)) // deliberately missing `amount`
        expect(screen.queryByText(/≈ ARS/)).toBeNull()
    })
})

// TASK-23856: a request asked in euros showed only its dollar figures, so the
// requester never saw the currency they asked in.
describe('TransactionCard — a request asked in another currency', () => {
    function potTx(extra: Record<string, string>): TransactionDetails {
        const base = eligibleTx()
        return {
            ...base,
            amount: 99.16,
            totalAmountCollected: 73.65,
            isRequestPotLink: true,
            extraDataForDrawer: { ...base.extraDataForDrawer, ...extra },
        } as TransactionDetails
    }

    it('adds the asked amount under the dollar figures', () => {
        renderCard(potTx({ requestedAmount: '88', requestCurrency: 'EUR' }))
        expect(screen.getByText('€88 requested')).toBeInTheDocument()
    })

    it('adds nothing for a dollar request, or an API that sends no currency', () => {
        renderCard(potTx({ requestedAmount: '99.16', requestCurrency: 'USD' }))
        expect(screen.queryByText(/requested/)).toBeNull()
    })
})

// TASK-22625: the counterparty's picked avatar reaches the feed row. Only the
// person branch — a merchant logo still wins, and a bank row keeps its icon.
describe('TransactionCard — counterparty avatar', () => {
    // The list always passes `transactionDetails.initials`; the person branch
    // of TransactionAvatarBadge is gated on it.
    const renderRow = (transaction: TransactionDetails, type: 'send' | 'bank_request_fulfillment' = 'send') =>
        render(
            <TransactionCard
                type={type}
                name="natalia"
                amount={10}
                status="completed"
                initials="N"
                transaction={transaction}
                isSelected={false}
                onOpen={openTransactionDetails}
                onClose={jest.fn()}
            />
        )

    const img = (container: HTMLElement) => container.querySelector('img')

    it('renders the picked sticker for a person row', () => {
        const { container } = renderRow({
            ...eligibleTx(),
            peer: personFrom({ username: 'natalia', avatarKey: 'basic.frog' }),
        } as TransactionDetails)

        expect(img(container)).toHaveAttribute('src', '/avatars/basic/frog.webp')
    })

    it('falls back to the letter sticker of the displayed name without a pick', () => {
        const { container } = renderRow({
            ...eligibleTx(),
            peer: personFrom({ username: 'natalia', avatarKey: null }),
        } as TransactionDetails)

        expect(img(container)).toHaveAttribute('src', '/avatars/letter/n.webp')
    })

    it('lets a merchant logo win over the sticker', () => {
        const tx = {
            ...eligibleTx(),
            peer: personFrom({ username: 'natalia', avatarKey: 'basic.frog' }),
        } as TransactionDetails
        ;(tx.extraDataForDrawer as Record<string, unknown>).rewardData = { avatarUrl: '/merchant-logo.png' }

        const { container } = renderRow(tx)

        expect(img(container)).toHaveAttribute('src', '/merchant-logo.png')
    })

    // The person's handle drives the letter, not the name the row displays —
    // one person looks the same in the feed, in contacts and on their profile.
    it('draws the letter from the handle even when the row shows a full name', () => {
        const tx = {
            ...eligibleTx(),
            userName: 'satoshi',
            fullName: 'Hal Finney',
            showFullName: true,
            peer: personFrom({ username: 'satoshi', fullName: 'Hal Finney', showFullName: true, avatarKey: null }),
        } as TransactionDetails

        const { container } = renderRow(tx)

        expect(img(container)).toHaveAttribute('src', '/avatars/letter/s.webp')
    })

    // A display name with no handle behind it resolves no Person (TASK-23756):
    // the row keeps the initials circle, the DS rule for "no real person".
    it('keeps the initials circle for a display name with no handle', () => {
        const tx = {
            ...eligibleTx(),
            userName: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
            fullName: 'Nancy Drew',
            showFullName: true,
            peer: null,
        } as TransactionDetails

        const { container } = renderRow(tx)

        expect(img(container)).toBeNull()
        expect(container).toHaveTextContent('ND')
    })

    // A reaper-failed transfer has its name rewritten to system copy ("Send
    // didn't complete"): named, not an address, and nobody behind it.
    it('draws no person avatar for a system failure label', () => {
        const tx = {
            ...eligibleTx(),
            userName: "Send didn't complete",
            isPeerActuallyUser: false,
            // isPeer wins even over a person: the name on screen is system copy
            peer: personFrom({ username: 'natalia', avatarKey: 'basic.frog' }),
        } as TransactionDetails

        const { container } = renderRow(tx)

        expect(img(container)).toBeNull()
        // the initials circle it had before this PR, not a letter sticker
        expect(container).toHaveTextContent('SD')
    })

    it('leaves a bank row on its bank icon', () => {
        const tx = {
            ...eligibleTx('bank_request_fulfillment'),
            peer: personFrom({ username: 'natalia', avatarKey: 'basic.frog' }),
        } as TransactionDetails

        const { container } = renderRow(tx, 'bank_request_fulfillment')

        expect(img(container)).toBeNull()
        expect(container.querySelector('svg')).not.toBeNull()
    })
})

// TASK-23054: the row uses the receipt's amount format, cents shown and no
// ".00" on a round amount. It used to drop a trailing zero ("$12.5").
describe('TransactionCard — amount format', () => {
    function renderAmount(amount: number, overrides: Partial<TransactionDetails> = {}) {
        const tx = { ...eligibleTx(), amount, ...overrides } as TransactionDetails
        return render(
            <TransactionCard
                type="send"
                name="natalia"
                amount={amount}
                status="completed"
                transaction={tx}
                isSelected={false}
                onOpen={openTransactionDetails}
                onClose={jest.fn()}
            />
        )
    }

    it.each([
        [12.5, '-$12.50'],
        [30, '-$30'],
        [1234.56, '-$1,234.56'],
    ])('shows %p as %s', (amount, expected) => {
        renderAmount(amount)
        expect(screen.getByText(expected)).toBeInTheDocument()
    })

    it('skips the collection total when an ordinary payment returns to Activity', () => {
        const payment = eligibleTx()
        const readCollected = jest.fn(() => 0)
        Object.defineProperty(payment, 'totalAmountCollected', { get: readCollected })
        renderCard(payment)
        expect(screen.getByText('-$10')).toBeInTheDocument()
        expect(readCollected).not.toHaveBeenCalled()
    })

    it('shows just the collected total for a request pot without a target', () => {
        renderAmount(0, { isRequestPotLink: true, totalAmountCollected: 16.2 })
        expect(screen.getByText('$16.20')).toBeInTheDocument()
    })

    it('shows a request pot as collected / asked in the same format', () => {
        renderAmount(22.3, { isRequestPotLink: true, totalAmountCollected: 0 })
        expect(screen.getByText('$0 / $22.30')).toBeInTheDocument()
    })
})

// TASK-25708: a Bridge one-time deposit whose money has not arrived keeps the default Pending clock on Home. design.md
// "a money movement" allows only the Badge default words; the receipt carries the next step.
describe('TransactionCard — bank deposit not received yet', () => {
    const deposit = (awaitingTransfer: boolean) =>
        ({
            ...eligibleTx(),
            direction: 'bank_deposit',
            status: 'pending',
            extraDataForDrawer: { transactionCardType: 'bank_deposit', isLinkTransaction: false, awaitingTransfer },
        }) as unknown as TransactionDetails

    const renderDeposit = (tx: TransactionDetails) =>
        render(
            <TransactionCard
                type="bank_deposit"
                name="Bank deposit"
                amount={100}
                status="pending"
                transaction={tx}
                isSelected={false}
                onOpen={openTransactionDetails}
                onClose={jest.fn()}
            />
        )

    it.each([true, false])('shows the pending clock and no word of its own (awaiting the transfer: %s)', (awaiting) => {
        const { container } = renderDeposit(deposit(awaiting))
        expect(container.querySelector('.bg-background-badge-attention')).not.toBeNull()
        expect(screen.queryByText('Not received yet')).toBeNull()
        expect(screen.queryByText('Pending')).toBeNull()
    })
})

// TASK-25833: the payback showed "PR" initials and "Receive", as if a person had sent the money
describe('TransactionCard — a Rewards payback row', () => {
    const payback = {
        id: 'payback-1',
        direction: 'receive',
        status: 'completed',
        userName: 'Peanut Reward',
        fullName: 'Peanut Rewards',
        initials: 'PR',
        isPeerActuallyUser: false,
        amount: 0.89,
        tokenSymbol: 'USDC',
        totalAmountCollected: 0,
        extraDataForDrawer: { kind: 'REWARD_PAYOUT', transactionCardType: 'receive', isLinkTransaction: false },
    } as unknown as TransactionDetails

    it('shows the rewards star and the Reward label, not initials and Receive', () => {
        const { container } = render(
            <TransactionCard
                type="receive"
                name="Peanut Reward"
                amount={0.89}
                status="completed"
                transaction={payback}
                isSelected={false}
                onOpen={openTransactionDetails}
                onClose={jest.fn()}
            />
        )

        expect(screen.getByText('Reward')).toBeInTheDocument()
        expect(screen.queryByText('Receive')).not.toBeInTheDocument()
        expect(screen.queryByText('PR')).not.toBeInTheDocument()
        // the rewards concept bubble: the star image on yellow
        const bubble = container.querySelector('.bg-background-icon-bubble-yellow')
        expect(bubble?.querySelector('img')).toBeInTheDocument()
    })
})

// Release 175 item 44: "Refund from Corner Coffee / Refund" and "Refund / Refund" said the same thing twice
describe('TransactionCard — refund rows', () => {
    const refundRow = (more: Partial<TransactionDetails>) =>
        render(
            <TransactionCard
                type="refund"
                name="Refund"
                amount={4.5}
                status="completed"
                transaction={
                    {
                        ...eligibleTx(),
                        direction: 'receive',
                        isPeerActuallyUser: false,
                        extraDataForDrawer: { transactionCardType: 'refund', isLinkTransaction: false },
                        ...more,
                    } as TransactionDetails
                }
                isSelected={false}
                onOpen={openTransactionDetails}
                onClose={jest.fn()}
            />
        )

    it('a card refund leads with the shop, and Refund under it', () => {
        refundRow({
            userName: 'Refund from Corner Coffee',
            nameKey: 'name.refundFrom',
            nameParams: { name: 'Corner Coffee' },
        })
        expect(screen.getByText('Corner Coffee')).toBeInTheDocument()
        expect(screen.queryByText('Refund from Corner Coffee')).toBeNull()
        expect(screen.getByText('Refund')).toBeInTheDocument()
    })

    it('any other refund says Refund once', () => {
        refundRow({ userName: 'Refund', nameKey: 'name.refund' })
        expect(screen.getAllByText('Refund')).toHaveLength(1)
    })
})
