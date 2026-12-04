/**
 * The Accounts drawer, rendered (Release 171 review round 2): a wait of over a week offers support (finding 5),
 * and an Available account opens its bank details (finding 6).
 */
import { fireEvent, screen } from '@testing-library/react'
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
    underReview: mine.some((row) => row.word === 'under_review'),
    hasWorkingBank: mine.some((row) => row.word === 'available'),
    lateWait: false,
    ...more,
})
const renderDrawer = (m: AccountsDrawerModel, workingRoute?: WorkingRouteKind) => {
    const handlers = { onLink: jest.fn(), onContactSupport: jest.fn(), onLateWait: jest.fn(), onOtherWays: jest.fn() }
    renderWithIntl(
        <AccountsDrawer
            open
            onClose={jest.fn()}
            model={m}
            providers={{ accounts: 'bridge', transfers: [] }}
            workingRoute={workingRoute}
            {...handlers}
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

    it('an under-review row explains the partner review with typical wait', () => {
        const underReview: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'under_review' }
        renderDrawer(model([underReview]))
        expect(screen.getByTestId('verification-accounts-wait')).toHaveTextContent(
            `${messages.verification.drawers.reviewing} ${messages.verification.drawers.reviewTypicalWait} ${messages.verification.drawers.nothingToDo}`
        )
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
    it('explains partner review with typical wait and offers a working add-money route as primary CTA', () => {
        const reviewRow: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'under_review' }
        const { drawer, onOtherWays } = renderDrawer(
            model([reviewRow], { otherWays: true, underReview: true }),
            'crypto'
        )
        expect(drawer).toHaveTextContent(messages.verification.drawers.reviewing)
        expect(drawer).toHaveTextContent(messages.verification.drawers.reviewTypicalWait)
        const cta = screen.getByTestId('verification-working-route-cta')
        expect(cta).toHaveTextContent('Add money with crypto')
        fireEvent.click(cta)
        expect(onOtherWays).toHaveBeenCalledTimes(1)
    })

    it('offers the enabled local rail (ARS) when all bank rows are refused', () => {
        const refused: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'not_approved', link: 'support' }
        const { onOtherWays } = renderDrawer(model([refused], { otherWays: true }), 'ars')
        const cta = screen.getByTestId('verification-working-route-cta')
        expect(cta).toHaveTextContent('Add money with ARS')
        fireEvent.click(cta)
        expect(onOtherWays).toHaveBeenCalledTimes(1)
    })

    it('shows the one-line action summary on an action_needed row and keeps Continue for pre-iframe terms', () => {
        const tosRow: AccountRow = {
            corridor: 'SEPA_EU',
            currency: 'EUR',
            word: 'action_needed',
            link: 'step',
            actionSummary: 'acceptTerms',
        }
        const { drawer, onLink } = renderDrawer(model([tosRow]))
        expect(drawer).toHaveTextContent('Review provider terms')
        const link = screen.getByTestId('verification-account-link-EUR')
        expect(link).toHaveTextContent(messages.verification.drawers.stepCta)
        fireEvent.click(link)
        expect(onLink).toHaveBeenCalledWith('step', tosRow)
    })
})
