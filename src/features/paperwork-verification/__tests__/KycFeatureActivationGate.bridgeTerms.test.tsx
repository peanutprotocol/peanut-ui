/**
 * TASK-25694 (Aleks, 2026-12-04): a bank page shows no set-up page. With no Bridge terms owed it starts the
 * activation on arrival; with terms owed it opens `BankSetupDrawer` over itself, whose Accept records the
 * acceptance and then activates. A dismiss goes back, or Home with no history (useSafeBack).
 */
import { act, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { acceptBridgeTerms } from '@/app/actions/users'
import { useKycFeatureActivation } from '../useKycFeatureActivation'
import { KycFeatureActivationGate } from '../KycFeatureActivationGate'

const mockBack = jest.fn()
jest.mock('../useKycFeatureActivation', () => ({ useKycFeatureActivation: jest.fn() }))
jest.mock('@/app/actions/users', () => ({ acceptBridgeTerms: jest.fn() }))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => mockBack }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContextOptional: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div>loading</div> }))
// the drawer's own markup: vaul's portal and animation are not what these cases check
jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({
        open,
        nested,
        onOpenChange,
        children,
    }: {
        open: boolean
        nested?: boolean
        onOpenChange: (open: boolean) => void
        children: React.ReactNode
    }) =>
        open ? (
            <div data-testid="drawer" data-nested={String(!!nested)}>
                <button onClick={() => onOpenChange(false)}>swipe down</button>
                {children}
            </div>
        ) : null,
    DrawerContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

const EEA = {
    terms: 'https://www.bridge.xyz/legal/eea-user-terms/bridge-building-s-a',
    privacy: 'https://www.bridge.xyz/legal/eea-privacy-policy/bridge-building-s-a',
}
const activate = jest.fn(async () => true)

function gate(feature: 'bank' | 'card', bridgeTerms: typeof EEA | null, extra: Record<string, unknown> = {}) {
    jest.mocked(useKycFeatureActivation).mockReturnValue({
        allowed: false,
        userReady: true,
        selectedStatus: undefined,
        result: null,
        isLoading: false,
        arsProvisioning: false,
        activate,
        bridgeTerms,
        ...extra,
    } as unknown as ReturnType<typeof useKycFeatureActivation>)
    renderWithIntl(
        <KycFeatureActivationGate feature={feature}>
            <div>claim</div>
        </KycFeatureActivationGate>
    )
}

beforeEach(() => jest.clearAllMocks())

it("terms owed: the drawer over the page with Bridge's sentence, the region links and Accept; no set-up page", () => {
    gate('bank', EEA)

    expect(screen.getByTestId('bank-setup-drawer')).toBeInTheDocument()
    expect(screen.getByText(messages.kyc.paperworkVerification.activation.title.bank)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', EEA.terms)
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', EEA.privacy)
    expect(screen.queryByText(messages.kyc.paperworkVerification.activation.description)).toBeNull()
    expect(screen.queryByTestId('kyc-activation-continue')).toBeNull()
    expect(screen.getByTestId('drawer')).toHaveAttribute('data-nested', 'false')
})

it('Accept records the acceptance before it activates', async () => {
    const order: string[] = []
    jest.mocked(acceptBridgeTerms).mockImplementation(async () => {
        order.push('accept')
        return { accepted: true }
    })
    activate.mockImplementation(async () => {
        order.push('activate')
        return true
    })
    gate('bank', EEA)
    await act(async () => fireEvent.click(screen.getByTestId('bank-setup-accept')))
    expect(order).toEqual(['accept', 'activate'])
})

it('a record that was not saved stays in the drawer, says so and does not activate', async () => {
    jest.mocked(acceptBridgeTerms).mockResolvedValue({ accepted: false })
    gate('bank', EEA)
    await act(async () => fireEvent.click(screen.getByTestId('bank-setup-accept')))
    expect(screen.getByText(messages.kyc.bridgeTerms.saveFailed)).toBeInTheDocument()
    expect(activate).not.toHaveBeenCalled()
})

it('a dismiss leaves the page: back, or Home with no history', () => {
    gate('bank', EEA)
    fireEvent.click(screen.getByRole('button', { name: 'swipe down' }))
    expect(mockBack).toHaveBeenCalledTimes(1)
})

it('no terms owed: the activation starts on arrival and no set-up page shows while it runs', () => {
    gate('bank', null, { isLoading: true })
    expect(jest.mocked(useKycFeatureActivation).mock.calls[0][1]).toMatchObject({ startOnArrival: true })
    expect(screen.getByText('loading')).toBeInTheDocument()
    expect(screen.queryByTestId('bank-setup-drawer')).toBeNull()
    expect(screen.queryByTestId('kyc-activation-continue')).toBeNull()
})

it("the activation's answer shows as before (setting up)", () => {
    gate('bank', null, { result: { kind: 'report', report: { state: 'setting_up' } } })
    expect(screen.queryByText('loading')).toBeNull()
    expect(screen.getByTestId('verify-feature-done')).toBeInTheDocument()
})

it('holds loading instead of flashing children or terms drawer while planProbing is true', () => {
    gate('bank', EEA, { planProbing: true, isLoading: true })
    expect(screen.getByText('loading')).toBeInTheDocument()
    expect(screen.queryByText('claim')).toBeNull()
    expect(screen.queryByTestId('bank-setup-drawer')).toBeNull()
})

it('card keeps its set-up page', () => {
    gate('card', EEA)
    expect(jest.mocked(useKycFeatureActivation).mock.calls[0][1]).toMatchObject({ startOnArrival: false })
    expect(screen.queryByTestId('bank-setup-drawer')).toBeNull()
    expect(
        screen.getByRole('button', { name: messages.kyc.paperworkVerification.activation.cta.card })
    ).toBeInTheDocument()
})
