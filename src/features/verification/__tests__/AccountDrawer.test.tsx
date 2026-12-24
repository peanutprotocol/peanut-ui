/**
 * A held account that was closed opens its own drawer: the Closed pill and "Contact support" (design.md, a method or
 * an account).
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { AccountDrawer, isAccountDrawerWord } from '../components/AccountDrawer'

jest.mock('@/components/Provider/ProviderRow', () => ({ ProviderRow: () => null }))

it('accepts a closed account', () => {
    expect(isAccountDrawerWord('closed')).toBe(true)
})

it('a closed account reads Closed and offers Contact support', () => {
    const onContactSupport = jest.fn()
    renderWithIntl(
        <AccountDrawer
            open
            onClose={jest.fn()}
            title="USD account"
            word="closed"
            feature="bank"
            providerId="bridge"
            addressStep={false}
            onStep={jest.fn()}
            onOtherWays={jest.fn()}
            onContactSupport={onContactSupport}
        />
    )
    const drawer = screen.getByTestId('verification-account-drawer')
    expect(drawer).toHaveTextContent(messages.verification.status.closed)
    expect(screen.queryByText(messages.verification.drawers.otherWays)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: messages.common.contactSupport }))
    expect(onContactSupport).toHaveBeenCalled()
})

it('the Bridge postal code reads Action needed, says why, and its button is the correction', () => {
    const onStep = jest.fn()
    renderWithIntl(
        <AccountDrawer
            open
            onClose={jest.fn()}
            title="USD account"
            word="action_needed"
            feature="bank"
            providerId="bridge"
            addressStep={false}
            postalStep
            onStep={onStep}
            onOtherWays={jest.fn()}
            onContactSupport={jest.fn()}
        />
    )
    const drawer = screen.getByTestId('verification-account-drawer')
    expect(drawer).toHaveTextContent(messages.kyc.actionNeeded)
    // the pill and the button name the step; a sentence here would break the screen's word budget
    expect(drawer).not.toHaveTextContent(messages.identity.reasons.invalid_bank_postal_code)
    fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.postalCorrection.title }))
    expect(onStep).toHaveBeenCalled()
})

const stepDrawer = (reasonCode: string | undefined, onStep = jest.fn()) =>
    renderWithIntl(
        <AccountDrawer
            open
            onClose={jest.fn()}
            title="ARS account"
            word="action_needed"
            feature="local"
            providerId="manteca-ar"
            addressStep={false}
            reasonCode={reasonCode}
            onStep={onStep}
            onOtherWays={jest.fn()}
            onContactSupport={jest.fn()}
        />
    )

it.each([
    ['tax_identification_number', messages.identity.reasons.tax_identification_number],
    ['tax_id_unresolved', messages.identity.reasons.tax_id_unresolved],
    ['requirements_missing', messages.identity.reasons.requirements_missing],
    ['id_expired', messages.identity.reasons.id_expired],
])('a step the provider names (%s) reads its line, and Continue starts the step', (reasonCode, line) => {
    const onStep = jest.fn()
    stepDrawer(reasonCode, onStep)
    expect(screen.getByTestId('verification-account-drawer')).toHaveTextContent(line)
    fireEvent.click(screen.getByRole('button', { name: messages.verification.drawers.stepCta }))
    expect(onStep).toHaveBeenCalled()
})

it('a step the app has no line for keeps the pill and Continue only', () => {
    const onStep = jest.fn()
    stepDrawer('document_rejected', onStep)
    const drawer = screen.getByTestId('verification-account-drawer')
    expect(drawer).toHaveTextContent(messages.kyc.actionNeeded)
    expect(drawer.querySelector('p')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: messages.verification.drawers.stepCta }))
    expect(onStep).toHaveBeenCalled()
})

describe('a wait escalates after a week (Release 171 UX audit R3, as production did)', () => {
    const DAY = 24 * 60 * 60 * 1000
    const renderWait = (word: 'getting_ready' | 'under_review', daysAgo: number) => {
        const onContactSupport = jest.fn()
        renderWithIntl(
            <AccountDrawer
                open
                onClose={jest.fn()}
                title="ARS"
                word={word}
                feature="local"
                providerId="manteca-ar"
                addressStep={false}
                since={new Date(Date.now() - daysAgo * DAY).toISOString()}
                onStep={jest.fn()}
                onOtherWays={jest.fn()}
                onContactSupport={onContactSupport}
            />
        )
        return { drawer: screen.getByTestId('verification-account-drawer'), onContactSupport }
    }

    it.each([
        ['getting_ready', `${messages.verification.drawers.settingUp} ${messages.verification.drawers.nothingToDo}`],
        ['under_review', `${messages.verification.drawers.reviewing} ${messages.verification.drawers.nothingToDo}`],
    ] as const)('%s on day 6 says there is nothing to do and offers no support', (word, expected) => {
        const { drawer } = renderWait(word, 6)
        expect(drawer).toHaveTextContent(expected)
        expect(drawer).not.toHaveTextContent(messages.verification.late.body)
        expect(screen.queryByText(messages.verification.late.messageUs)).toBeNull()
    })

    it.each([
        ['getting_ready', messages.verification.drawers.settingUp],
        ['under_review', messages.verification.drawers.reviewing],
    ] as const)('%s on day 8 says it is late and links to support', (word, line) => {
        const { drawer, onContactSupport } = renderWait(word, 8)
        expect(drawer).toHaveTextContent(`${line} ${messages.verification.late.body}`)
        expect(drawer).not.toHaveTextContent(messages.verification.drawers.nothingToDo)
        fireEvent.click(screen.getByText(messages.verification.late.messageUs))
        expect(onContactSupport).toHaveBeenCalled()
        const gotIt = screen.getByRole('button', { name: messages.common.gotIt })
        // the support link is the tertiary under the button (design.md, tertiary CTA)
        expect(gotIt.compareDocumentPosition(screen.getByText(messages.verification.late.messageUs))).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING
        )
    })

    // adversarial review, ui#4716: the days-long review and the deletion note are about a bank account
    it.each([2, 8])('a transfer in review for %s days never gets the bank wording or the deletion note', (daysAgo) => {
        const { drawer } = renderWait('under_review', daysAgo)
        expect(drawer).not.toHaveTextContent(messages.verification.drawers.bankReviewing)
        expect(drawer).not.toHaveTextContent(messages.depositAccounts.gate.reviewDeleteNote)
    })

    it('a wait with no since never escalates', () => {
        renderWithIntl(
            <AccountDrawer
                open
                onClose={jest.fn()}
                title="ARS"
                word="getting_ready"
                feature="local"
                providerId="manteca-ar"
                addressStep={false}
                onStep={jest.fn()}
                onOtherWays={jest.fn()}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.queryByText(messages.verification.late.messageUs)).toBeNull()
    })
})

describe('working route and accept-terms CTA (Release 172)', () => {
    const renderReview = (daysAgo: number) => {
        const onOpenWorking = jest.fn()
        const onContactSupport = jest.fn()
        renderWithIntl(
            <AccountDrawer
                open
                onClose={jest.fn()}
                title="USD account"
                word="under_review"
                feature="bank"
                providerId="bridge"
                addressStep={false}
                since={new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString()}
                workingRoute={{ kind: 'crypto', onOpen: onOpenWorking }}
                onStep={jest.fn()}
                onOtherWays={jest.fn()}
                onContactSupport={onContactSupport}
            />
        )
        return { drawer: screen.getByTestId('verification-account-drawer'), onOpenWorking, onContactSupport }
    }

    it('leads with the working route on an under_review account, without "Nothing to do for now."', () => {
        const { drawer, onOpenWorking } = renderReview(2)
        expect(drawer).toHaveTextContent(
            `${messages.verification.drawers.bankReviewing} ${messages.depositAccounts.gate.reviewDeleteNote}`
        )
        expect(drawer).not.toHaveTextContent(messages.verification.drawers.nothingToDo)
        expect(screen.queryByRole('button', { name: messages.common.gotIt })).toBeNull()
        const cta = screen.getByTestId('account-drawer-working-route')
        expect(cta).toHaveTextContent('Add money with crypto')
        fireEvent.click(cta)
        expect(onOpenWorking).toHaveBeenCalledTimes(1)
    })

    it('keeps the late support link beside the working route on a review over a week old', () => {
        const { drawer, onContactSupport } = renderReview(9)
        expect(drawer).toHaveTextContent(
            `${messages.verification.drawers.bankReviewing} ${messages.verification.late.body}`
        )
        const route = screen.getByTestId('account-drawer-working-route')
        const support = screen.getByRole('button', { name: messages.verification.late.messageUs })
        // the support link is the tertiary under the button (design.md, tertiary CTA)
        expect(route.compareDocumentPosition(support)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        fireEvent.click(support)
        expect(onContactSupport).toHaveBeenCalledTimes(1)
    })

    it('keeps a closed account on Contact support alone with no add-money link', () => {
        const onContactSupport = jest.fn()
        renderWithIntl(
            <AccountDrawer
                open
                onClose={jest.fn()}
                title="USD account"
                word="closed"
                feature="bank"
                providerId="bridge"
                addressStep={false}
                workingRoute={{ kind: 'crypto', onOpen: jest.fn() }}
                onStep={jest.fn()}
                onOtherWays={jest.fn()}
                onContactSupport={onContactSupport}
            />
        )
        expect(screen.queryByText(/Add money with/i)).toBeNull()
        expect(screen.queryByText(messages.verification.drawers.otherWays)).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: messages.common.contactSupport }))
        expect(onContactSupport).toHaveBeenCalledTimes(1)
    })

    const renderRefused = (refusalKey?: string) => {
        const onOpenWorking = jest.fn()
        const onContactSupport = jest.fn()
        renderWithIntl(
            <AccountDrawer
                open
                onClose={jest.fn()}
                title="EUR account"
                word="not_approved"
                feature="bank"
                providerId="bridge"
                addressStep={false}
                refusalKey={refusalKey}
                workingRoute={{ kind: 'pix', onOpen: onOpenWorking }}
                onStep={jest.fn()}
                onOtherWays={jest.fn()}
                onContactSupport={onContactSupport}
            />
        )
        return { drawer: screen.getByTestId('verification-account-drawer'), onOpenWorking, onContactSupport }
    }

    // TASK-26181: the same order as the Accounts drawer
    it('leads with Contact support on a refused account, and the working route follows', () => {
        const { drawer, onOpenWorking, onContactSupport } = renderRefused()
        expect(drawer).toHaveTextContent(messages.verification.drawers.refusedBody)
        const support = screen.getByRole('button', { name: messages.common.contactSupport })
        const route = screen.getByTestId('account-drawer-working-route')
        expect(route).toHaveTextContent('Add money with Pix')
        expect(support.compareDocumentPosition(route)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        fireEvent.click(route)
        expect(onOpenWorking).toHaveBeenCalledTimes(1)
        fireEvent.click(support)
        expect(onContactSupport).toHaveBeenCalledTimes(1)
    })

    it('a refusal the provider did not make reads its own reason', () => {
        const { drawer } = renderRefused('identity.reasons.duplicate_account')
        expect(drawer).toHaveTextContent(messages.identity.reasons.duplicate_account)
        expect(drawer).not.toHaveTextContent(messages.verification.drawers.refusedBody)
    })

    it('shows the review-terms summary and keeps Continue on the pre-iframe action button', () => {
        const onStep = jest.fn()
        renderWithIntl(
            <AccountDrawer
                open
                onClose={jest.fn()}
                title="EUR account"
                word="action_needed"
                feature="bank"
                providerId="bridge"
                addressStep={false}
                actionSummary="acceptTerms"
                onStep={onStep}
                onOtherWays={jest.fn()}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByTestId('verification-account-drawer')).toHaveTextContent('Review provider terms')
        fireEvent.click(screen.getByRole('button', { name: messages.verification.drawers.stepCta }))
        expect(onStep).toHaveBeenCalledTimes(1)
    })
})
