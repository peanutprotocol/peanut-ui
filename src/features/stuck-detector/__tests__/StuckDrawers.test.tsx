import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import enMessages from '@/i18n/app/messages/en.json'
import { ActiveIssueDrawer } from '../components/ActiveIssueDrawer'
import { AddMoneyHelpDrawer } from '../components/AddMoneyHelpDrawer'
import { HomeFundedDrawer } from '../components/HomeFundedDrawer'

let mockIsCapacitor = false
jest.mock('@/utils/capacitor', () => ({
    isCapacitor: () => mockIsCapacitor,
}))

jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
    DrawerContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    DrawerDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}))

const renderWithIntl = (ui: React.ReactElement) =>
    render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
            {ui}
        </NextIntlClientProvider>
    )

describe('Stuck intervention DRY Bruddle drawers', () => {
    // The user is on the bank details screen and has likely just copied an IBAN or CVU: never overwrite the clipboard.
    it('AddMoneyHelpDrawer opens support with the deposit topic and copies nothing', () => {
        const onContactSupport = jest.fn()
        const onClose = jest.fn()
        renderWithIntl(
            <AddMoneyHelpDrawer open isArsCorridor={false} onClose={onClose} onContactSupport={onContactSupport} />
        )

        fireEvent.click(screen.getByTestId('stuck-drawer-primary'))
        expect(onContactSupport).toHaveBeenCalledWith(enMessages.stuckBuddy.supportTopics.addMoney)
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('AddMoneyHelpDrawer names the alias and CVU only on the ARS corridor', () => {
        const { unmount } = renderWithIntl(
            <AddMoneyHelpDrawer open isArsCorridor={false} onClose={jest.fn()} onContactSupport={jest.fn()} />
        )
        expect(screen.getByText(enMessages.stuckBuddy.drawers.addMoney.step1)).toBeTruthy()
        expect(screen.queryByText(enMessages.stuckBuddy.drawers.addMoney.step1Ars)).toBeNull()
        unmount()

        renderWithIntl(<AddMoneyHelpDrawer open isArsCorridor onClose={jest.fn()} onContactSupport={jest.fn()} />)
        expect(screen.getByText(enMessages.stuckBuddy.drawers.addMoney.step1Ars)).toBeTruthy()
        expect(screen.queryByText(enMessages.stuckBuddy.drawers.addMoney.step1)).toBeNull()
    })

    // The drawer follows the server's first-payment route, as the Home checklist does: a funded SEPA user
    // whose QR route is closed must not see "Pay by QR" first.
    it.each([
        ['card_qr', false, ['stuck-drawer-card', 'stuck-drawer-qr']],
        ['card', false, ['stuck-drawer-card', 'stuck-drawer-send']],
        ['qr', false, ['stuck-drawer-qr', 'stuck-drawer-send']],
        ['none', false, ['stuck-drawer-send']],
        ['pending', false, ['stuck-drawer-send']],
        [null, false, ['stuck-drawer-send']],
    ] as const)('HomeFundedDrawer on route %s offers %#', (route, cardHeld, expected) => {
        renderWithIntl(
            <HomeFundedDrawer
                open
                firstPaymentRoute={route}
                cardHeld={cardHeld}
                onClose={jest.fn()}
                onOpenQrScanner={jest.fn()}
                onNavigate={jest.fn()}
                onContactSupport={jest.fn()}
            />
        )
        const offered = screen
            .getAllByRole('button')
            .map((button) => button.getAttribute('data-testid'))
            .filter((id): id is string => !!id?.startsWith('stuck-drawer-'))
        expect(offered).toEqual(expected)
    })

    it('HomeFundedDrawer says "pay with" to a card holder and opens the QR scanner, never bare /qr-pay', () => {
        const onNavigate = jest.fn()
        const onOpenQrScanner = jest.fn()
        const onClose = jest.fn()
        renderWithIntl(
            <HomeFundedDrawer
                open
                firstPaymentRoute="card_qr"
                cardHeld
                onClose={onClose}
                onOpenQrScanner={onOpenQrScanner}
                onNavigate={onNavigate}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.getByTestId('stuck-drawer-card').textContent).toBe(
            enMessages.stuckBuddy.drawers.homeFunded.cardHeldCta
        )

        fireEvent.click(screen.getByTestId('stuck-drawer-qr'))
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(onOpenQrScanner).toHaveBeenCalledTimes(1)
        expect(onNavigate).not.toHaveBeenCalled()
    })

    it('ActiveIssueDrawer submits category, label, and note to route into in-app support and closes cleanly', () => {
        const onSubmitBugReport = jest.fn()
        const onClose = jest.fn()
        renderWithIntl(<ActiveIssueDrawer open onClose={onClose} onSubmitBugReport={onSubmitBugReport} />)

        fireEvent.click(screen.getByTestId('bug-chip-screen_stuck'))
        fireEvent.change(screen.getByLabelText('Optional note'), { target: { value: 'Stuck on QR screen' } })
        fireEvent.click(screen.getByTestId('stuck-bug-submit'))

        expect(onSubmitBugReport).toHaveBeenCalledWith('screen_stuck', 'Screen stuck', 'Stuck on QR screen')
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    // Native Crisp cannot send for the user, so the native button promises only what it does.
    it('ActiveIssueDrawer says "send" on web and "open the chat" on native', () => {
        mockIsCapacitor = false
        const { unmount } = renderWithIntl(<ActiveIssueDrawer open onClose={jest.fn()} onSubmitBugReport={jest.fn()} />)
        expect(screen.getByTestId('stuck-bug-submit').textContent).toBe(
            enMessages.stuckBuddy.drawers.activeIssue.submitCta
        )
        expect(screen.getByText(enMessages.stuckBuddy.drawers.activeIssue.description)).toBeTruthy()
        unmount()

        mockIsCapacitor = true
        renderWithIntl(<ActiveIssueDrawer open onClose={jest.fn()} onSubmitBugReport={jest.fn()} />)
        expect(screen.getByTestId('stuck-bug-submit').textContent).toBe(
            enMessages.stuckBuddy.drawers.activeIssue.submitCtaNative
        )
        expect(screen.getByText(enMessages.stuckBuddy.drawers.activeIssue.descriptionNative)).toBeTruthy()
        mockIsCapacitor = false
    })

    it('ActiveIssueDrawer starts with no category and sends only after the user picks one', () => {
        const onSubmitBugReport = jest.fn()
        renderWithIntl(<ActiveIssueDrawer open onClose={jest.fn()} onSubmitBugReport={onSubmitBugReport} />)

        for (const id of ['payment_failed', 'screen_stuck', 'something_wrong']) {
            expect(screen.getByTestId(`bug-chip-${id}`).getAttribute('aria-pressed')).toBe('false')
        }
        const submit = screen.getByTestId('stuck-bug-submit') as HTMLButtonElement
        expect(submit.disabled).toBe(true)
        fireEvent.click(submit)
        expect(onSubmitBugReport).not.toHaveBeenCalled()

        fireEvent.click(screen.getByTestId('bug-chip-screen_stuck'))
        fireEvent.click(screen.getByTestId('stuck-bug-submit'))
        expect(onSubmitBugReport).toHaveBeenCalledWith(
            'screen_stuck',
            enMessages.stuckBuddy.bugCategories.screenStuck,
            ''
        )
    })
})
