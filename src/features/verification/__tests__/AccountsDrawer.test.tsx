/**
 * The Accounts drawer, rendered (Release 171 review round 2): a wait of over a week offers support (finding 5),
 * and an Available account opens its bank details (finding 6).
 */
import { fireEvent, screen, within } from '@testing-library/react'
import { createTranslator } from 'next-intl'
import { APP_LOCALES } from '@/i18n/app/config'
import { loadMessages } from '@/i18n/app/messages'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import type { WorkingRouteKind } from '@/features/add-money/workingRoute'
import type { AccountRow, AccountsDrawerModel } from '../accountsDrawerModel'
import { AccountsDrawer } from '../components/AccountsDrawer'

jest.mock('@/components/Provider/ProviderHelp', () => ({ ProviderHelp: () => null }))
// the nested "Providers and limits" drawer reads the limits and the routes; these cases are about the rows above it
jest.mock('@/hooks/useLimits', () => ({ useLimits: () => ({ limits: null }) }))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ capabilities: {} }) }))

const model = (mine: AccountRow[], more: Partial<AccountsDrawerModel> = {}): AccountsDrawerModel => ({
    word: mine[0]?.word ?? null,
    mine,
    holders: { user: mine.map((row) => row.currency), provider: [] },
    transfers: [],
    arsPay: null,
    pixSend: null,
    otherWays: false,
    hasWorkingBank: mine.some((row) => row.word === 'available'),
    lateWait: false,
    limit: 2,
    ...more,
})
const refusedCase = (...currencies: string[]): AccountsDrawerModel['supportCase'] => ({
    lines: [{ kind: 'refused', currencies }],
    about: '',
})
const renderDrawer = (m: AccountsDrawerModel, workingRoute?: WorkingRouteKind) => {
    const handlers = {
        onLink: jest.fn(),
        onContactSupport: jest.fn(),
        onSupportCase: jest.fn(),
        onLateWait: jest.fn(),
        onOtherWays: jest.fn(),
        onOpenWorkingRoute: jest.fn(),
    }
    renderWithIntl(
        <AccountsDrawer
            open
            onClose={jest.fn()}
            model={m}
            providers={{ accounts: 'bridge', transfers: [] }}
            workingRoute={workingRoute ? { kind: workingRoute, onOpen: handlers.onOpenWorkingRoute } : undefined}
            onLink={handlers.onLink}
            onContactSupport={handlers.onContactSupport}
            onSupportCase={handlers.onSupportCase}
            onLateWait={handlers.onLateWait}
            onOtherWays={handlers.onOtherWays}
        />
    )
    return { drawer: screen.getByTestId('verification-accounts-drawer'), ...handlers }
}

const GETTING_READY: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'getting_ready' }

describe('a wait of over a week', () => {
    it('a wait under a week explains the setup and offers no support', () => {
        const { drawer } = renderDrawer(model([GETTING_READY]))
        expect(drawer).toHaveTextContent(
            `${messages.verification.drawers.settingUp} ${messages.verification.drawers.nothingToDo}`
        )
        expect(drawer).not.toHaveTextContent(messages.verification.late.body)
        expect(screen.queryByText(messages.verification.late.messageUs)).toBeNull()
    })

    // a review can take days, and people deleted their account to retry it (Dec 19 China wave)
    it('an under-review row says the review can take days, with no date, and that deleting does not help', () => {
        const underReview: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'under_review' }
        renderDrawer(model([underReview]))
        const wait = screen.getByTestId('verification-accounts-wait')
        expect(wait).toHaveTextContent(
            `${messages.verification.drawers.bankReviewing} ${messages.verification.drawers.nothingToDo} ${messages.depositAccounts.gate.reviewDeleteNote}`
        )
        expect(wait).not.toHaveTextContent(/Jan|Dec|minute/)
    })

    it('a late wait says so once and links to support, apart from the limit’s support', () => {
        const { drawer, onLateWait, onContactSupport } = renderDrawer(model([GETTING_READY], { lateWait: true }))
        expect(drawer).toHaveTextContent(messages.verification.late.body)
        expect(drawer).not.toHaveTextContent(messages.verification.drawers.settingUp)
        fireEvent.click(screen.getByText(messages.verification.late.messageUs))
        expect(onLateWait).toHaveBeenCalled()
        expect(onContactSupport).not.toHaveBeenCalled()
    })
})

describe('a transfer in review (Chip, ui#4716)', () => {
    it('keeps the generic review line, with no bank wording or deletion note', () => {
        const ars = { corridor: 'BANK_TRANSFER_AR' as const, currency: 'ARS', word: 'under_review' as const }
        renderDrawer(model([], { transfers: [ars] }))
        const wait = screen.getByTestId('verification-accounts-wait')
        expect(wait).toHaveTextContent(
            `${messages.verification.drawers.reviewing} ${messages.verification.drawers.nothingToDo}`
        )
        expect(wait).not.toHaveTextContent(messages.depositAccounts.gate.reviewDeleteNote)
    })
})

describe('the account limit before Set up (Dec 19 China wave)', () => {
    const notSetUp: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'not_set_up', link: 'set-up' }

    it('says how many accounts are left and that a currency cannot be changed later', () => {
        renderDrawer(model([notSetUp], { slotsLeft: 2 }))
        expect(screen.getByTestId('verification-accounts-limit')).toHaveTextContent(
            'You can open 2 bank accounts, and you can’t change their currencies later.'
        )
    })

    it('names the last account as one more', () => {
        renderDrawer(model([notSetUp], { slotsLeft: 1 }))
        expect(screen.getByTestId('verification-accounts-limit')).toHaveTextContent(
            'You can open 1 more bank account, and you can’t change its currency later.'
        )
    })

    it('says nothing when no account can be set up', () => {
        renderDrawer(model([notSetUp]))
        expect(screen.queryByTestId('verification-accounts-limit')).toBeNull()
    })
})

describe('an Available account', () => {
    it('opens its bank details on a tap of the row, with no link of its own', () => {
        const available: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'available', link: 'details' }
        const { onLink } = renderDrawer(model([available]))
        expect(screen.queryByTestId('verification-account-link-USD')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: /USD account/ }))
        expect(onLink).toHaveBeenCalledWith('details', available)
    })

    it('a paused account opens the paused drawer on a tap of the row, with no link of its own', () => {
        const paused: AccountRow = { corridor: 'BANK_TRANSFER_CO', currency: 'COP', word: 'paused', link: 'paused' }
        const { onLink } = renderDrawer(model([paused]))
        expect(screen.queryByTestId('verification-account-link-COP')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: /COP account/ }))
        expect(onLink).toHaveBeenCalledWith('paused', paused)
    })

    it('a row that is still getting ready does not open', () => {
        renderDrawer(model([GETTING_READY]))
        expect(screen.queryByRole('button', { name: /USD account/ })).toBeNull()
    })
})

describe('review, action and refusal states (Release 172)', () => {
    it('a review with no working account leads with the working route, without "Nothing to do for now."', () => {
        const reviewRow: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'under_review' }
        const { drawer, onOpenWorkingRoute } = renderDrawer(model([reviewRow], { otherWays: true }), 'crypto')
        expect(screen.getByTestId('verification-accounts-wait')).toHaveTextContent(
            `${messages.verification.drawers.bankReviewing} ${messages.depositAccounts.gate.reviewDeleteNote}`
        )
        expect(drawer).not.toHaveTextContent(messages.verification.drawers.nothingToDo)
        expect(screen.queryByRole('button', { name: messages.common.gotIt })).toBeNull()
        const cta = screen.getByTestId('verification-working-route-cta')
        expect(cta).toHaveTextContent('Add money with crypto')
        fireEvent.click(cta)
        expect(onOpenWorkingRoute).toHaveBeenCalledTimes(1)
    })

    it('a review next to a working account keeps "Nothing to do for now." and Got it', () => {
        const working: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'available', link: 'details' }
        const reviewRow: AccountRow = { corridor: 'SEPA_EU', currency: 'EUR', word: 'under_review' }
        const { drawer } = renderDrawer(model([working, reviewRow]), 'crypto')
        expect(drawer).toHaveTextContent(
            `${messages.verification.drawers.bankReviewing} ${messages.verification.drawers.nothingToDo}`
        )
        expect(screen.queryByTestId('verification-working-route-cta')).toBeNull()
        expect(screen.queryByText(messages.verification.drawers.otherWays)).toBeNull()
        expect(screen.getByRole('button', { name: messages.common.gotIt })).toBeInTheDocument()
    })

    it('all refused: the reason, support first, then the enabled local rail (ARS)', () => {
        const refused: AccountRow[] = [
            { corridor: 'ACH_US', currency: 'USD', word: 'not_approved' },
            { corridor: 'SEPA_EU', currency: 'EUR', word: 'not_approved' },
        ]
        const { drawer, onOpenWorkingRoute, onSupportCase, onContactSupport } = renderDrawer(
            model(refused, { otherWays: true, supportCase: refusedCase('USD', 'EUR') }),
            'ars'
        )
        // under a list of two, the line names the accounts it is about
        expect(screen.getByTestId('verification-accounts-reason').textContent).toBe(
            `USD, EUR: ${messages.verification.drawers.refusedManyBody}`
        )
        // support is one button, not a link per row
        expect(within(drawer).getAllByText(messages.common.contactSupport)).toHaveLength(1)
        expect(screen.queryByRole('button', { name: /USD account/ })).toBeNull()
        const support = screen.getByTestId('verification-support-cta')
        const route = screen.getByTestId('verification-working-route-cta')
        expect(route).toHaveTextContent('Add money with ARS')
        expect(support.compareDocumentPosition(route)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        fireEvent.click(route)
        expect(onOpenWorkingRoute).toHaveBeenCalledTimes(1)
        fireEvent.click(support)
        expect(onSupportCase).toHaveBeenCalledTimes(1)
        expect(onContactSupport).not.toHaveBeenCalled()
    })

    it('one refused beside an account that works: support is the only button, the other ways stay a link', () => {
        const working: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'available', link: 'details' }
        const refused: AccountRow = { corridor: 'SEPA_EU', currency: 'EUR', word: 'not_approved' }
        const { onOtherWays } = renderDrawer(
            model([working, refused], { otherWays: true, supportCase: refusedCase('EUR') }),
            'crypto'
        )
        expect(screen.getByTestId('verification-accounts-reason').textContent).toBe(
            `EUR: ${messages.verification.drawers.refusedBody}`
        )
        expect(screen.getByTestId('verification-support-cta')).toBeInTheDocument()
        expect(screen.queryByTestId('verification-working-route-cta')).toBeNull()
        expect(screen.queryByRole('button', { name: messages.common.gotIt })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: messages.verification.drawers.otherWays }))
        expect(onOtherWays).toHaveBeenCalledTimes(1)
    })

    it('the reason sits under the bank accounts, before the transfers, which can work', () => {
        const refused: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'not_approved' }
        renderDrawer(model([refused], { arsPay: 'available', supportCase: refusedCase('USD') }), 'crypto')
        const reason = screen.getByTestId('verification-accounts-reason')
        // under a list of one account, "this account" is clear without the currency
        expect(reason.textContent).toBe(messages.verification.drawers.refusedBody)
        const transfers = screen.getByText(messages.verification.drawers.transfersTitle)
        expect(reason.compareDocumentPosition(transfers)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    })

    it('a closed account says so, with support', () => {
        const row: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'closed' }
        renderDrawer(
            model([row], { supportCase: { lines: [{ kind: 'closed', currencies: ['USD'] }], about: '' } }),
            'crypto'
        )
        expect(screen.getByTestId('verification-accounts-reason').textContent).toBe('This account was closed.')
        expect(screen.getByTestId('verification-support-cta')).toBeInTheDocument()
        expect(screen.getByTestId('verification-working-route-cta')).toHaveTextContent('Add money with crypto')
    })

    it.each(APP_LOCALES)('the closed line has its own words for one account and for several (%s)', async (locale) => {
        const t = createTranslator({ locale, messages: await loadMessages(locale), namespace: 'verification.drawers' })
        expect(t('closedBody', { count: 1 })).not.toBe(t('closedBody', { count: 2 }))
    })

    it('two reasons name their accounts, and a reason of its own replaces the provider sentence', () => {
        const rows: AccountRow[] = [
            { corridor: 'ACH_US', currency: 'USD', word: 'closed' },
            { corridor: 'SEPA_EU', currency: 'EUR', word: 'not_approved' },
        ]
        renderDrawer(
            model(rows, {
                supportCase: {
                    lines: [
                        { kind: 'closed', currencies: ['USD'] },
                        { kind: 'refused', reasonKey: 'identity.reasons.duplicate_account', currencies: ['EUR'] },
                    ],
                    about: '',
                },
            })
        )
        const reason = screen.getByTestId('verification-accounts-reason')
        expect(reason).toHaveTextContent('USD: This account was closed.')
        expect(reason).toHaveTextContent(`EUR: ${messages.identity.reasons.duplicate_account}`)
        expect(reason).not.toHaveTextContent(messages.verification.drawers.refusedBody)
    })

    it('a refusal beside a review names the refused account, keeps the review line and drops "Nothing to do"', () => {
        const rows: AccountRow[] = [
            { corridor: 'ACH_US', currency: 'USD', word: 'not_approved' },
            { corridor: 'SEPA_EU', currency: 'EUR', word: 'under_review' },
        ]
        const { drawer } = renderDrawer(model(rows, { otherWays: true, supportCase: refusedCase('USD') }), 'crypto')
        expect(screen.getByTestId('verification-accounts-reason').textContent).toBe(
            `USD: ${messages.verification.drawers.refusedBody}`
        )
        expect(screen.getByTestId('verification-accounts-wait')).toHaveTextContent(
            messages.verification.drawers.bankReviewing
        )
        expect(drawer).not.toHaveTextContent(messages.verification.drawers.nothingToDo)
    })

    it('a late wait beside a refusal offers support once', () => {
        const rows: AccountRow[] = [
            { corridor: 'ACH_US', currency: 'USD', word: 'not_approved' },
            { corridor: 'SEPA_EU', currency: 'EUR', word: 'under_review' },
        ]
        const { drawer } = renderDrawer(
            model(rows, { otherWays: true, lateWait: true, supportCase: refusedCase('USD') }),
            'crypto'
        )
        expect(drawer).toHaveTextContent(messages.verification.late.body)
        expect(within(drawer).getAllByText(messages.common.contactSupport)).toHaveLength(1)
    })

    it('at the limit the whole row opens the limit drawer, with no link, and Got it stays', () => {
        const row: AccountRow = {
            corridor: 'FASTER_PAYMENTS_GB',
            currency: 'GBP',
            word: 'not_set_up',
            link: 'ask-support',
        }
        const { drawer, onLink, onContactSupport } = renderDrawer(model([row]))
        expect(within(drawer).queryByText(messages.common.contactSupport)).toBeNull()
        expect(screen.getByRole('button', { name: messages.common.gotIt })).toBeInTheDocument()
        fireEvent.click(within(drawer).getByRole('button', { name: /GBP account/ }))
        expect(onLink).not.toHaveBeenCalled()
        const limit = screen.getByTestId('verification-limit-drawer')
        fireEvent.click(within(limit).getByText(messages.common.contactSupport))
        expect(onContactSupport).toHaveBeenCalledTimes(1)
    })

    it.each(['available', 'not_set_up'] as const)(
        'at the limit an account never opened (%s) shows no pill and still opens the limit drawer; an open one keeps its pill',
        (word) => {
            const { drawer } = renderDrawer(
                model([
                    { corridor: 'ACH_US', currency: 'USD', word: 'available', link: 'details' },
                    { corridor: 'FASTER_PAYMENTS_GB', currency: 'GBP', word, link: 'ask-support' },
                ])
            )
            expect(within(drawer).getByRole('button', { name: /USD account/ })).toHaveTextContent(
                /^USD accountAvailable$/
            )
            const row = within(drawer).getByRole('button', { name: /GBP account/ })
            expect(row).toHaveTextContent(/^GBP account$/)
            fireEvent.click(row)
            expect(screen.getByTestId('verification-limit-drawer')).toBeInTheDocument()
        }
    )

    it('keeps bank rows single-line with no second summary repeating or contradicting the step link', () => {
        const addressRow: AccountRow = {
            corridor: 'ACH_US',
            currency: 'USD',
            word: 'action_needed',
            link: 'step',
            addressStep: true,
        }
        const postalRow: AccountRow = {
            corridor: 'SEPA_EU',
            currency: 'EUR',
            word: 'action_needed',
            link: 'step',
            postalStep: true,
        }
        const { drawer, onLink } = renderDrawer(model([addressRow, postalRow]))
        expect(screen.getAllByText(messages.kyc.supplement.proofOfAddressCta)).toHaveLength(1)
        expect(screen.getAllByText(messages.depositAccounts.postalCorrection.title)).toHaveLength(1)
        expect(drawer).not.toHaveTextContent('Confirm postal code')
        fireEvent.click(screen.getByTestId('verification-account-link-EUR'))
        expect(onLink).toHaveBeenCalledWith('step', postalRow)
    })

    it('replaces Got it with the shared actionSummary primary CTA, hides duplicate row step links, and keeps Set up links', () => {
        const usdPoa: AccountRow = {
            corridor: 'ACH_US',
            currency: 'USD',
            word: 'action_needed',
            link: 'step',
            actionSummary: 'addProofOfAddress',
        }
        const eurPoa: AccountRow = {
            corridor: 'SEPA_EU',
            currency: 'EUR',
            word: 'action_needed',
            link: 'step',
            actionSummary: 'addProofOfAddress',
        }
        const copSetup: AccountRow = {
            corridor: 'BANK_TRANSFER_CO',
            currency: 'COP',
            word: 'not_set_up',
            link: 'set-up',
        }
        const onClose = jest.fn()
        const onLink = jest.fn()
        renderWithIntl(
            <AccountsDrawer
                open
                onClose={onClose}
                model={model([usdPoa, eurPoa, copSetup], { sharedStep: usdPoa, sharedStepMultiple: true })}
                providers={{ accounts: 'bridge', transfers: [] }}
                onLink={onLink}
                onContactSupport={jest.fn()}
                onSupportCase={jest.fn()}
                onLateWait={jest.fn()}
                onOtherWays={jest.fn()}
            />
        )
        expect(screen.queryByRole('button', { name: messages.common.gotIt })).toBeNull()
        // Duplicate inline step links on USD and EUR hide because the primary CTA owns the shared step
        expect(screen.queryByTestId('verification-account-link-USD')).toBeNull()
        expect(screen.queryByTestId('verification-account-link-EUR')).toBeNull()
        // Unrelated row links (e.g. COP Set up) stay visible
        expect(screen.getByTestId('verification-account-link-COP')).toHaveTextContent(
            messages.depositAccounts.list.badgeSetUp
        )
        expect(screen.getByTestId('verification-accounts-shared-step')).toHaveTextContent(
            messages.verification.drawers.sharedStepBody
        )
        const primary = screen.getByTestId('verification-shared-step-cta')
        expect(primary).toHaveTextContent(messages.verification.actionSummary.addProofOfAddress)
        fireEvent.click(primary)
        expect(onLink).toHaveBeenCalledWith('step', usdPoa)

        fireEvent.click(screen.getByTestId('verification-accounts-not-now'))
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['BANK_TRANSFER_AR', 'ARS'],
        ['PIX_BR', 'BRL'],
    ] as const)('a transfer keeps the link of its own step beside a shared bank step (%s)', (corridor, currency) => {
        const usd: AccountRow = {
            corridor: 'ACH_US',
            currency: 'USD',
            word: 'action_needed',
            link: 'step',
            addressStep: true,
        }
        const transfer = { corridor, currency, word: 'action_needed' as const, link: 'step' as const }
        const { onLink } = renderDrawer(model([usd], { sharedStep: usd, transfers: [transfer] }))
        expect(screen.getByTestId('verification-shared-step-cta')).toBeInTheDocument()
        expect(screen.queryByTestId('verification-account-link-USD')).toBeNull()
        fireEvent.click(screen.getByTestId(`verification-account-link-${currency}`))
        expect(onLink).toHaveBeenCalledWith('step', transfer)
    })

    it('a step beside a refusal leads, support follows, and there is no third way out', () => {
        const refusedUsd: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'not_approved' }
        const eurTerms: AccountRow = {
            corridor: 'SEPA_EU',
            currency: 'EUR',
            word: 'action_needed',
            link: 'step',
            actionSummary: 'acceptTerms',
        }
        const gbpStep: AccountRow = {
            corridor: 'FASTER_PAYMENTS_GB',
            currency: 'GBP',
            word: 'action_needed',
            link: 'step',
        }
        const { onLink, onSupportCase } = renderDrawer(
            model([refusedUsd, eurTerms, gbpStep], {
                otherWays: true,
                sharedStep: eurTerms,
                otherSteps: true,
                supportCase: refusedCase('USD'),
            }),
            'crypto'
        )
        const step = screen.getByTestId('verification-shared-step-cta')
        const support = screen.getByTestId('verification-support-cta')
        expect(step).toHaveTextContent(messages.verification.actionSummary.acceptTerms)
        expect(step.compareDocumentPosition(support)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        expect(screen.queryByTestId('verification-working-route-cta')).toBeNull()
        expect(screen.queryByTestId('verification-accounts-not-now')).toBeNull()
        // the promoted step is not repeated on its row; the other step keeps its link
        expect(screen.queryByTestId('verification-account-link-EUR')).toBeNull()
        expect(screen.getByTestId('verification-account-link-GBP')).toBeInTheDocument()
        fireEvent.click(step)
        expect(onLink).toHaveBeenCalledWith('step', eurTerms)
        fireEvent.click(support)
        expect(onSupportCase).toHaveBeenCalledTimes(1)
    })
})

// Release 175 review: on a phone the refusal was in view and Contact support below the edge, with no sign of scroll
describe('the buttons stay in view while the list scrolls', () => {
    const REFUSED: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'not_approved' }
    const STEP: AccountRow = { corridor: 'SEPA_EU', currency: 'EUR', word: 'action_needed', link: 'step' }

    it('Contact support sits outside the part that scrolls; the rows, the reason and the links are in it', () => {
        renderDrawer(model([REFUSED], { supportCase: refusedCase('USD') }))
        const list = screen.getByTestId('verification-accounts-list')
        expect(list).toHaveClass('overflow-auto')
        // one scroll area: the drawer's own would carry the button away with the list
        expect(list.closest('.overflow-hidden')).not.toBeNull()
        expect(list).toContainElement(screen.getByTestId('verification-accounts-reason'))
        expect(list).toContainElement(screen.getByTestId('verification-providers-link'))
        expect(list).not.toContainElement(screen.getByTestId('verification-support-cta'))
    })

    it('the shared step and Not now sit outside it too', () => {
        renderDrawer(model([STEP], { sharedStep: STEP }))
        const list = screen.getByTestId('verification-accounts-list')
        expect(list).not.toContainElement(screen.getByTestId('verification-shared-step-cta'))
        expect(list).not.toContainElement(screen.getByTestId('verification-accounts-not-now'))
    })
})
