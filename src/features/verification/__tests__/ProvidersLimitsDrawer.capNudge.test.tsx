jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * "Increase limits" at Manteca's monthly limit (Aleks, 30 Nov 2026): it was on the old limits page and now
 * shows in Manteca's info drawer, the (?) beside Manteca in "Providers and limits". Below the limit it
 * does not show, and no other provider's info drawer carries it.
 */
import { fireEvent, screen, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { NextAction, RailCapability } from '@/types/capabilities'
import CapNudgeNotice from '@/features/limits/components/CapNudgeNotice'
import { useCapNudge } from '@/features/limits/useCapNudge'
import { providerIdFor } from '@/utils/provider.utils'
import { ProvidersLimitsDrawer } from '../components/ProvidersLimitsDrawer'
import type { ProviderId } from '@/types/provider.types'

let mockRails: RailCapability[] = []
let mockNextActions: NextAction[] = []
const mockStartKycAction = jest.fn()
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: { routes: [], rails: mockRails, nextActions: mockNextActions },
        rails: mockRails,
        nextActions: mockNextActions,
    }),
}))
jest.mock('@/hooks/useLimits', () => ({ useLimits: () => ({ limits: null, refetch: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-1' } }, fetchUser: jest.fn() }),
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/app/actions/sumsub', () => ({ startKycAction: (key: string) => mockStartKycAction(key) }))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({
    SumsubKycWrapper: (props: { visible: boolean }) => (props.visible ? <div data-testid="sumsub-sdk" /> : null),
}))
jest.mock('@/utils/general.utils', () => ({
    ...jest.requireActual('@/utils/general.utils'),
    getUserPreferences: () => ({}),
    updateUserPreferences: jest.fn(),
}))

const mantecaRail: RailCapability = {
    id: 'manteca.bank_transfer_ar',
    provider: 'manteca',
    method: 'BANK_TRANSFER_AR',
    channel: 'bank',
    country: 'AR',
    currency: 'ARS',
    status: 'enabled',
}
const raiseAction: NextAction = {
    key: 'sumsub:source_of_funds',
    kind: 'sumsub',
    purpose: 'raise-manteca-limit',
    levelKey: 'source_of_funds',
}

/** What the verification host passes: the notice of its own cap-nudge flow, the SDK beside it. */
function Harness({
    beforeOpen,
    transferProviders = ['manteca-ar', 'manteca-br', 'avenia-br'],
}: {
    beforeOpen: () => Promise<void>
    transferProviders?: ProviderId[]
}) {
    const flow = useCapNudge()
    return (
        <>
            <ProvidersLimitsDrawer
                open
                onClose={jest.fn()}
                accountsProvider="bridge-eea"
                transferProviders={transferProviders}
                mantecaHelp={{
                    providerId: flow.nudge ? providerIdFor('manteca', flow.nudge.currency) : null,
                    content: <CapNudgeNotice flow={flow} onVerify={() => void flow.start(beforeOpen)} />,
                    hasAction: !!flow.nudge && flow.showsCta,
                    onSheetChange: flow.clearError,
                }}
            />
            {flow.sdk}
        </>
    )
}

const openInfo = (providerId: string) => {
    const drawer = screen.getByTestId('verification-providers-drawer')
    fireEvent.click(drawer.querySelector(`[data-provider="${providerId}"]`) as HTMLElement)
}

describe("Manteca's info drawer in Providers and limits", () => {
    beforeEach(() => {
        mockStartKycAction.mockReset()
        mockStartKycAction.mockResolvedValue({ data: { token: 'tok-1' } })
    })

    it('at the monthly limit, offers "Increase limits" and opens the SDK after the drawers close', async () => {
        mockRails = [{ ...mantecaRail, hintActions: [raiseAction.key] }]
        mockNextActions = [raiseAction]
        const beforeOpen = jest.fn(() => Promise.resolve())
        renderWithIntl(<Harness beforeOpen={beforeOpen} />)
        openInfo('manteca-ar')

        expect(screen.getByText(/hit your monthly limit/i)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Increase limits' }))
        expect(await screen.findByTestId('sumsub-sdk')).toBeInTheDocument()
        expect(mockStartKycAction).toHaveBeenCalledWith('sumsub:source_of_funds')
        expect(beforeOpen).toHaveBeenCalledTimes(1)
    })

    // design.md: a dismiss is the primary only when it is the only action; beside another it is the tertiary link
    const isLink = (button: HTMLElement) => button.className.includes('underline')

    it('at the monthly limit, "Increase limits" is the one primary and "Got it" the tertiary link', () => {
        mockRails = [{ ...mantecaRail, hintActions: [raiseAction.key] }]
        mockNextActions = [raiseAction]
        renderWithIntl(<Harness beforeOpen={jest.fn()} />)
        openInfo('manteca-ar')

        const sheet = screen.getByRole('dialog', { name: 'Manteca' })
        expect(isLink(within(sheet).getByRole('button', { name: 'Increase limits' }))).toBe(false)
        expect(isLink(within(sheet).getByRole('button', { name: 'Got it' }))).toBe(true)
    })

    it("a failed start's message is gone once the sheet closes and opens again", async () => {
        mockRails = [{ ...mantecaRail, hintActions: [raiseAction.key] }]
        mockNextActions = [raiseAction]
        mockStartKycAction.mockResolvedValue({ error: 'The check could not start.' })
        renderWithIntl(<Harness beforeOpen={jest.fn()} />)
        openInfo('manteca-ar')
        fireEvent.click(screen.getByRole('button', { name: 'Increase limits' }))
        expect(await screen.findByText('The check could not start.')).toBeInTheDocument()

        fireEvent.click(within(screen.getByRole('dialog', { name: 'Manteca' })).getByRole('button', { name: 'Got it' }))
        openInfo('manteca-ar')
        expect(screen.queryByText('The check could not start.')).not.toBeInTheDocument()
    })

    it('below the limit, shows no nudge, and "Got it" stays the one primary', () => {
        mockRails = [mantecaRail]
        mockNextActions = []
        renderWithIntl(<Harness beforeOpen={jest.fn()} />)
        openInfo('manteca-ar')

        expect(screen.queryByText(/hit your monthly limit/i)).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Increase limits' })).not.toBeInTheDocument()
        const sheet = screen.getByRole('dialog', { name: 'Manteca' })
        expect(isLink(within(sheet).getByRole('button', { name: 'Got it' }))).toBe(false)
    })

    it('shows the nudge only on the sheet of the Manteca entity whose rail hit the limit (ARS here, not BRL)', () => {
        mockRails = [{ ...mantecaRail, hintActions: [raiseAction.key] }]
        mockNextActions = [raiseAction]
        renderWithIntl(<Harness beforeOpen={jest.fn()} />)
        openInfo('manteca-br')

        const sheet = screen.getAllByRole('dialog').at(-1) as HTMLElement
        expect(within(sheet).queryByRole('button', { name: 'Increase limits' })).not.toBeInTheDocument()
        expect(screen.queryByText(/hit your monthly limit/i)).not.toBeInTheDocument()
    })

    // Neon risk review, 1 Dec: the old limits page offered this to residents of Brazil, whose BRL row reads
    // Avenia. Without a Manteca Brazil row the step had nowhere to show.
    it('a resident of Brazil at the BRL limit gets Manteca Brazil under Limits, not under Transfers', async () => {
        mockRails = [
            { ...mantecaRail, method: 'PIX_BR', country: 'BR', currency: 'BRL', hintActions: [raiseAction.key] },
        ]
        mockNextActions = [raiseAction]
        renderWithIntl(<Harness beforeOpen={jest.fn(() => Promise.resolve())} transferProviders={['avenia-br']} />)
        const drawer = screen.getByTestId('verification-providers-drawer')
        expect(within(drawer).getAllByText('Transfers')).toHaveLength(1)
        expect(within(drawer).getAllByText('Limits').length).toBeGreaterThan(0)
        openInfo('manteca-br')
        fireEvent.click(screen.getByRole('button', { name: 'Increase limits' }))
        expect(await screen.findByTestId('sumsub-sdk')).toBeInTheDocument()
    })

    it('below the limit, a resident of Brazil sees no Manteca row', () => {
        mockRails = []
        mockNextActions = []
        renderWithIntl(<Harness beforeOpen={jest.fn()} transferProviders={['avenia-br']} />)
        const drawer = screen.getByTestId('verification-providers-drawer')
        expect(drawer.querySelector('[data-provider="manteca-br"]')).toBeNull()
    })

    it("at the limit, another provider's info drawer shows no nudge", () => {
        mockRails = [{ ...mantecaRail, hintActions: [raiseAction.key] }]
        mockNextActions = [raiseAction]
        renderWithIntl(<Harness beforeOpen={jest.fn()} />)
        openInfo('avenia-br')

        const sheet = screen.getByRole('dialog', { name: 'Avenia' })
        expect(within(sheet).queryByRole('button', { name: 'Increase limits' })).not.toBeInTheDocument()
    })
})
