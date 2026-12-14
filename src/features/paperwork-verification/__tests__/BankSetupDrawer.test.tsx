/** TASK-25694: the bank set-up drawer shows Bridge's terms, or a set-up that did not start with a way on. */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { BankSetupDrawer } from '../components/BankSetupDrawer'

jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
    DrawerContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

const US = { terms: 'https://example.com/terms', privacy: 'https://example.com/privacy' }
const props = {
    open: true,
    busy: false,
    failed: false,
    onOpenChange: jest.fn(),
    onAccept: jest.fn(),
    onRetry: jest.fn(),
    onContinueIdCheck: jest.fn(),
}
const copy = messages.kyc.paperworkVerification

beforeEach(() => jest.clearAllMocks())

it('a failed set-up shows the bank page failure, and Try again asks again', () => {
    renderWithIntl(<BankSetupDrawer {...props} documents={US} outcome="failed" />)
    expect(screen.getByText(copy.loadFailed.description)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Terms of Service' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: copy.loadFailed.retry }))
    expect(props.onRetry).toHaveBeenCalledTimes(1)
    expect(props.onAccept).not.toHaveBeenCalled()
})

it('a feature the API does not open says why, and Done closes the drawer', () => {
    renderWithIntl(<BankSetupDrawer {...props} documents={null} outcome="unavailable" />)
    expect(screen.getByText(/isn’t available with the current verification/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: copy.addLater.doneCta }))
    expect(props.onOpenChange).toHaveBeenCalledWith(false)
})

it("Bridge's terms: the sentence with the links, and Accept", () => {
    renderWithIntl(<BankSetupDrawer {...props} documents={US} />)
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', US.terms)
    fireEvent.click(screen.getByRole('button', { name: messages.kyc.bridgeTerms.accept }))
    expect(props.onAccept).toHaveBeenCalledTimes(1)
})

it('an open ID restart explains that identity must finish and Continue calls onContinueIdCheck', () => {
    renderWithIntl(<BankSetupDrawer {...props} documents={null} outcome="restart_pending" />)
    expect(screen.getByText(copy.activation.identityRequired)).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('bank-setup-restart_pending'))
    expect(props.onContinueIdCheck).toHaveBeenCalledTimes(1)
    expect(props.onAccept).not.toHaveBeenCalled()
})
