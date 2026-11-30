/**
 * The Accounts drawer, rendered: a wait of over a week offers support (Release 171 review round 2, finding 5).
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import type { AccountRow, AccountsDrawerModel } from '../accountsDrawerModel'
import { AccountsDrawer } from '../components/AccountsDrawer'

jest.mock('@/components/Provider/ProviderHelp', () => ({ ProviderHelp: () => null }))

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
            onLimits={jest.fn()}
            {...handlers}
        />
    )
    return { drawer: screen.getByTestId('verification-accounts-drawer'), ...handlers }
}

const GETTING_READY: AccountRow = { corridor: 'ACH_US', currency: 'USD', word: 'getting_ready' }

describe('a wait of over a week', () => {
    it('a wait under a week says nothing more and offers no support', () => {
        const { drawer } = renderDrawer(model([GETTING_READY]))
        expect(drawer).not.toHaveTextContent(messages.verification.late.body)
        expect(screen.queryByText(messages.verification.late.messageUs)).toBeNull()
    })

    it('a late wait says so once and links to support, apart from the limit’s support', () => {
        const { drawer, onLateWait, onContactSupport } = renderDrawer(model([GETTING_READY], { lateWait: true }))
        expect(drawer).toHaveTextContent(messages.verification.late.body)
        fireEvent.click(screen.getByText(messages.verification.late.messageUs))
        expect(onLateWait).toHaveBeenCalled()
        expect(onContactSupport).not.toHaveBeenCalled()
    })
})
