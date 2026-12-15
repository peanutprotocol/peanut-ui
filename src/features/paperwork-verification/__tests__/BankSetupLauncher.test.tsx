/** TASK-25694: the launcher a bank row's tap mounts starts the set-up once and shows the terms drawer it owes. */
import { render, screen } from '@testing-library/react'
import { useBankSetup } from '../useBankSetup'
import { BankSetupLauncher } from '../components/BankSetupLauncher'

jest.mock('../useBankSetup', () => ({ useBankSetup: jest.fn() }))
jest.mock('../components/BankSetupDrawer', () => ({
    BankSetupDrawer: ({ nested, open }: { nested?: boolean; open: boolean }) => (
        <div data-testid="bank-setup-drawer" data-nested={String(!!nested)} data-open={String(open)} />
    ),
}))

const start = jest.fn()
const openPage = jest.fn()
beforeEach(() => jest.clearAllMocks())

it('starts the set-up once on mount, forwards onDone, and shows nothing while no terms are owed', () => {
    const onDone = jest.fn()
    jest.mocked(useBankSetup).mockReturnValue({ start, drawer: null })
    const { rerender } = render(<BankSetupLauncher openPage={openPage} onDone={onDone} />)
    rerender(<BankSetupLauncher openPage={openPage} onDone={onDone} />)
    expect(start).toHaveBeenCalledTimes(1)
    expect(useBankSetup).toHaveBeenCalledWith(openPage, onDone)
    expect(screen.queryByTestId('bank-setup-drawer')).toBeNull()
})

it("renders Bridge's terms drawer nested in the drawer it was opened from", () => {
    jest.mocked(useBankSetup).mockReturnValue({
        start,
        drawer: {
            open: true,
            onOpenChange: jest.fn(),
            documents: { terms: 't', privacy: 'p' },
            outcome: null,
            busy: false,
            failed: false,
            onAccept: jest.fn(),
            onRetry: jest.fn(),
            onContinueIdCheck: jest.fn(),
        },
    })
    render(<BankSetupLauncher nested openPage={openPage} />)
    expect(screen.getByTestId('bank-setup-drawer')).toHaveAttribute('data-nested', 'true')
})
