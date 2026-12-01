import React from 'react'
import { act, render, screen } from '@testing-library/react'
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import { AuthContext } from '@/context/authContext'
import type { Address } from 'viem'
import { useDirectSendFlowContext, type DirectSendRecipient } from '../DirectSendFlowContext'
import { clearRepeatDraft, offerRepeatDraft, peekRepeatDraft } from '@/features/payments/shared/repeat-draft'

// the input view's own deps (wallet, balance, charges) are not under test:
// it only has to show what the flow context was seeded with
jest.mock('../views/SendInputView', () => ({
    SendInputView: () => {
        const { amount, usdAmount, attachment, setAmount, setAttachment } = useDirectSendFlowContext()
        return (
            <div>
                <button
                    onClick={() => {
                        setAmount('25')
                        setAttachment({ message: 'Dinner' })
                    }}
                >
                    edit
                </button>
                <span data-testid="amount">{amount}</span>
                <span data-testid="usd-amount">{usdAmount}</span>
                <span data-testid="message">{attachment.message ?? ''}</span>
            </div>
        )
    },
}))
jest.mock('../views/SendSuccessView', () => ({ SendSuccessView: () => null }))

import { DirectSendPage } from '../DirectSendPage'

const recipient = {
    username: 'hugo',
    address: '0x0000000000000000000000000000000000000001' as Address,
} as DirectSendRecipient

describe('DirectSendPage with a Send again draft (TASK-25462)', () => {
    beforeEach(() => {
        clearRepeatDraft()
        // the unsent draft for a person lives in session storage (sendDraft.ts); each case starts with none
        window.sessionStorage.clear()
    })

    test('seeds the amount and note for the same recipient, then forgets the draft', () => {
        offerRepeatDraft({ to: 'user', username: 'Hugo', amount: '20.5', message: 'Lunch' })

        render(<DirectSendPage recipient={recipient} />, { wrapper: withNuqsTestingAdapter() })

        expect(screen.getByTestId('amount')).toHaveTextContent('20.5')
        expect(screen.getByTestId('usd-amount')).toHaveTextContent('20.5')
        expect(screen.getByTestId('message')).toHaveTextContent('Lunch')
        // a later send to the same person opens empty
        expect(peekRepeatDraft('user')).toBeNull()
    })

    test('a draft for someone else is not used and stays for them', () => {
        offerRepeatDraft({ to: 'user', username: 'konrad', amount: '12' })

        render(<DirectSendPage recipient={recipient} />, { wrapper: withNuqsTestingAdapter() })

        expect(screen.getByTestId('amount')).toBeEmptyDOMElement()
        expect(screen.getByTestId('message')).toBeEmptyDOMElement()
        expect(peekRepeatDraft('user')?.username).toBe('konrad')
    })

    test('without a draft the screen opens empty', () => {
        render(<DirectSendPage recipient={recipient} />, { wrapper: withNuqsTestingAdapter() })

        expect(screen.getByTestId('amount')).toBeEmptyDOMElement()
    })

    // TASK-25467: the amount in the URL is the step coming back from adding money, so it wins
    test('an amount already in the URL wins over a draft', () => {
        offerRepeatDraft({ to: 'user', username: 'hugo', amount: '20.5' })

        render(<DirectSendPage recipient={recipient} />, {
            wrapper: withNuqsTestingAdapter({ searchParams: '?amount=7' }),
        })

        expect(screen.getByTestId('amount')).toHaveTextContent('7')
        expect(screen.getByTestId('usd-amount')).toHaveTextContent('7')
    })
})

// blind QA, Release 171: Back from Send with the Add sheet open lost the amount and the comment
// drafts belong to a signed-in account (sendDraft.ts)
const signedIn = { isFetchingUser: false, user: { user: { userId: 'u1' } } } as unknown as React.ContextType<
    typeof AuthContext
>
const SignedIn = ({ children }: { children: React.ReactNode }) => {
    const Nuqs = withNuqsTestingAdapter()
    return (
        <Nuqs>
            <AuthContext.Provider value={signedIn}>{children}</AuthContext.Provider>
        </Nuqs>
    )
}

describe('DirectSendPage with an unsent draft', () => {
    beforeEach(() => {
        clearRepeatDraft()
        window.sessionStorage.clear()
    })

    test('brings back the amount and comment typed for the same person, and only for them', () => {
        const first = render(<DirectSendPage recipient={recipient} />, { wrapper: SignedIn })
        act(() => screen.getByText('edit').click())
        first.unmount()

        // back to the contact list, then the same person again: a fresh page with no amount in its URL
        const again = render(<DirectSendPage recipient={recipient} />, { wrapper: SignedIn })
        expect(screen.getByTestId('amount')).toHaveTextContent('25')
        expect(screen.getByTestId('message')).toHaveTextContent('Dinner')
        // the comment is free text: it never goes into the URL
        expect(window.location.search).not.toContain('Dinner')
        again.unmount()

        render(<DirectSendPage recipient={{ ...recipient, username: 'konrad' }} />, { wrapper: SignedIn })
        expect(screen.getByTestId('amount')).toBeEmptyDOMElement()
        expect(screen.getByTestId('message')).toBeEmptyDOMElement()
    })
})
