/**
 * The Accounts drawer, rendered (Release 171 review round 2): a wait of over a week offers support (finding 5),
 * and an Available account opens its bank details (finding 6).
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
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
    lateWait: false,
    ...more,
})
const renderDrawer = (m: AccountsDrawerModel) => {
    const handlers = { onLink: jest.fn(), onContactSupport: jest.fn(), onLateWait: jest.fn() }
    renderWithIntl(
        <AccountsDrawer
            open
            onClose={jest.fn()}
            model={m}
            providers={{ accounts: 'bridge', transfers: [] }}
            onOtherWays={jest.fn()}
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

    it('an under-review row explains the partner review', () => {
        const underReview: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'under_review' }
        const { drawer } = renderDrawer(model([underReview]))
        expect(drawer).toHaveTextContent(
            `${messages.verification.drawers.reviewing} ${messages.verification.drawers.nothingToDo}`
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
