jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * An older account /verify cannot ask questions for yet answers signup's own
 * screens first: the residence, then how they add money and spend. Same
 * components and saves as signup, then /verify reloads.
 */
import { type ReactNode, useEffect, useState } from 'react'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl } from '@/test-utils/intl'
import { AppLocaleContext } from '@/i18n/app/locale-context'
import { copy, copyRx } from '@/components/Setup/redesign/Accounts/__tests__/redesignHarness'
import { updateUserById } from '@/app/actions/users'
import { getKycDetails, savePaperworkVerificationFeatures } from '@/app/actions/kyc-paperwork-verification'
import { RESIDENCE_RESTRICTION_SETS } from '@/test-utils/residenceRestrictions.fixture'
import { VerifySetupPrelude } from '../components/VerifySetupPrelude'

// The real shell draws the footer and the top-bar Back.
jest.mock('framer-motion', () =>
    require('@/components/Setup/redesign/Accounts/__tests__/framerMock').framerMotionForShell()
)
jest.mock('lottie-web/build/player/lottie_light', () => ({
    __esModule: true,
    default: { loadAnimation: () => ({ addEventListener: jest.fn(), destroy: jest.fn(), goToAndStop: jest.fn() }) },
}))
jest.mock('@/app/actions/users', () => ({ updateUserById: jest.fn(async () => ({ data: {} })) }))
let mockGivenNationality: string | null = null
jest.mock('@/app/actions/kyc-paperwork-verification', () => ({
    savePaperworkVerificationFeatures: jest.fn(async () => ({ kind: 'saved' })),
    getKycDetails: jest.fn(async () => ({ nationality: mockGivenNationality, heldBySumsub: [] })),
}))
let mockDeclared: string | null = null
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => null,
    useAuth: () => ({ user: { user: { userId: 'user-1' }, residence: { declared: mockDeclared } } }),
}))
jest.mock('@/hooks/useKycIntents', () => ({
    useKycIntents: (country: string) => ({
        intents: jest.requireActual('@/test-utils/kycIntents.fixture').KYC_INTENTS_BY_COUNTRY[country],
        settled: true,
    }),
}))
jest.mock('@/hooks/useResidenceRestrictionSets', () => ({
    ...jest.requireActual('@/hooks/useResidenceRestrictionSets'),
    useResidenceRestrictionSetsWithStatus: () => ({ sets: RESIDENCE_RESTRICTION_SETS, settled: true }),
}))
jest.mock('@/features/setup/useSetupCountrySignals', () => ({
    useSetupCountrySignals: () => ({ ipCountry: 'PT', edgeSettled: true }),
}))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
const mockToastError = jest.fn()
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: mockToastError }) }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn(), setPersonProperties: jest.fn() } }))

// The nuqs testing adapter resets its URL memory in its own mount effect, which runs
// after a child's: the prelude mounts once it has, as it would under the app's adapter.
function AfterAdapter({ children }: { children: ReactNode }) {
    const [mounted, setMounted] = useState(false)
    useEffect(() => setMounted(true), [])
    return mounted ? children : null
}

const render = (needs: ('residence' | 'features')[]) => {
    const onDone = jest.fn(async () => {})
    const onExit = jest.fn()
    renderWithIntl(
        <QueryClientProvider client={new QueryClient()}>
            <AppLocaleContext.Provider value={{ locale: 'en', setLocale: async () => {} }}>
                <NuqsTestingAdapter hasMemory>
                    <AfterAdapter>
                        <VerifySetupPrelude needs={needs} onDone={onDone} onExit={onExit} />
                    </AfterAdapter>
                </NuqsTestingAdapter>
            </AppLocaleContext.Provider>
        </QueryClientProvider>
    )
    return { onDone, onExit }
}

const RESIDENCE_TITLE = () => copyRx('setupRedesign.residence.sheetResidence')
const back = () => screen.getByRole('button', { name: copy('setup.navigation.goBack') })
const continueButton = () => screen.getByRole('button', { name: copyRx('setupRedesign.common.continue'), hidden: true })

/** The shell drops taps while a step slides in (one step per tap gesture, R2-01): tap once it has come to rest. */
const settled = () =>
    waitFor(() => expect(document.querySelector('[data-setup-shell]')).not.toHaveAttribute('data-nav-locked'), {
        timeout: 3000,
    })

async function choose(kind: 'sheetFunding' | 'sheetPayment', choice: string) {
    const name = `${copy(`setupRedesign.plan.${kind}`)}: ${copy('setupRedesign.plan.choose')}`
    fireEvent.click(await screen.findByRole('button', { name, hidden: true }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: choice }))
    await waitFor(() => expect(dialog).toHaveAttribute('data-state', 'closed'))
}

beforeEach(() => {
    jest.clearAllMocks()
    mockDeclared = null
    mockGivenNationality = null
})

it('asks the residence, then the payment plan, saves both and reloads /verify', async () => {
    const { onDone } = render(['residence', 'features'])

    expect(await screen.findByRole('heading', { name: RESIDENCE_TITLE() })).toBeInTheDocument()
    await act(async () => {
        fireEvent.click(screen.getByTestId('setup-residence-continue'))
    })

    await choose('sheetFunding', copy('setupRedesign.plan.fundBankCurrencies', { currencies: 'USD, EUR, GBP, MXN' }))
    await choose('sheetPayment', copy('setupRedesign.plan.payQr'))
    await settled()
    await act(async () => {
        fireEvent.click(continueButton())
    })

    expect(updateUserById).toHaveBeenCalledWith({ userId: 'user-1', residenceCountry: 'PT', nationality: 'PT' })
    expect(savePaperworkVerificationFeatures).toHaveBeenCalledWith({ qr: true, bank: true, local: false, card: false })
    expect(onDone).toHaveBeenCalled()
})

it('back from the two-country comparison returns to the residence sentence, not out of the flow', async () => {
    const { onExit } = render(['residence', 'features'])

    await screen.findByRole('heading', { name: RESIDENCE_TITLE() })
    fireEvent.click(screen.getByTestId('setup-nationality-country'))
    fireEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Brazil' }))
    fireEvent.click(screen.getByTestId('setup-residence-continue'))
    expect(
        await screen.findByRole('heading', { name: copyRx('setupRedesign.residence.compareTitle') })
    ).toBeInTheDocument()

    fireEvent.click(back())
    expect(await screen.findByRole('heading', { name: RESIDENCE_TITLE() })).toBeInTheDocument()
    expect(onExit).not.toHaveBeenCalled()
})

// TASK-25678: a verified Portuguese user who moved to Brazil picks the new residence; the nationality stays PT.
it('a new residence keeps the nationality the user gave', async () => {
    mockGivenNationality = 'PT'
    const { onDone } = render(['residence'])

    await screen.findByRole('heading', { name: RESIDENCE_TITLE() })
    fireEvent.click(screen.getByTestId('setup-residence-country'))
    fireEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Brazil' }))
    fireEvent.click(screen.getByTestId('setup-residence-continue'))
    // a nationality that differs from the residence opens signup's comparison: Peanut is set up in Brazil
    await screen.findByRole('heading', { name: copyRx('setupRedesign.residence.compareTitle') })
    await act(async () => {
        fireEvent.click(screen.getByTestId('setup-residence-select-BR'))
    })

    expect(updateUserById).toHaveBeenCalledWith({ userId: 'user-1', residenceCountry: 'BR', nationality: 'PT' })
    expect(onDone).toHaveBeenCalled()
})

it('a failed nationality read never saves the residence over it: Try again reads it again', async () => {
    mockGivenNationality = 'PT'
    jest.mocked(getKycDetails)
        .mockRejectedValueOnce(new Error('KYC details unavailable'))
        .mockRejectedValueOnce(new Error('KYC details unavailable'))
    render(['residence'])

    const retry = await screen.findByRole(
        'button',
        { name: copyRx('kyc.paperworkVerification.loadFailed.retry') },
        { timeout: 4000 }
    )
    expect(screen.queryByTestId('setup-residence-continue')).toBeNull()
    expect(updateUserById).not.toHaveBeenCalled()
    fireEvent.click(retry)
    expect(await screen.findByRole('heading', { name: RESIDENCE_TITLE() })).toBeInTheDocument()
    expect(screen.getByTestId('setup-nationality-country')).toHaveTextContent('Portugal')
})

it('with no nationality given, the picked residence is saved as the nationality, as before', async () => {
    const { onDone } = render(['residence'])

    await screen.findByRole('heading', { name: RESIDENCE_TITLE() })
    fireEvent.click(screen.getByTestId('setup-residence-country'))
    fireEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Brazil' }))
    await act(async () => {
        fireEvent.click(screen.getByTestId('setup-residence-continue'))
    })

    expect(screen.queryByRole('heading', { name: copyRx('setupRedesign.residence.compareTitle') })).toBeNull()
    expect(updateUserById).toHaveBeenCalledWith({ userId: 'user-1', residenceCountry: 'BR', nationality: 'BR' })
    expect(onDone).toHaveBeenCalled()
})

it('a known residence asks only the payment plan, and back from it leaves the flow', async () => {
    mockDeclared = 'PT'
    const { onExit, onDone } = render(['features'])

    const fundingPill = `${copy('setupRedesign.plan.sheetFunding')}: ${copy('setupRedesign.plan.choose')}`
    expect(await screen.findByRole('button', { name: fundingPill, hidden: true })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: RESIDENCE_TITLE() })).not.toBeInTheDocument()
    fireEvent.click(back())
    expect(onExit).toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
})

it('a residence that does not save stays on screen with an error, and /verify does not reload', async () => {
    jest.mocked(updateUserById).mockResolvedValueOnce({ error: 'nope' } as never)
    mockDeclared = null
    const { onDone } = render(['residence'])

    await screen.findByRole('heading', { name: RESIDENCE_TITLE() })
    await act(async () => {
        fireEvent.click(screen.getByTestId('setup-residence-continue'))
    })

    expect(mockToastError).toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
})

// Smoke test 30 Nov (TASK-25133): every ID check screen has the close; these answers save only at the end.
it('the payment plan has the close; its drawer says the answers are not saved yet, and Exit leaves', async () => {
    const { onExit, onDone } = render(['residence', 'features'])

    await screen.findByRole('heading', { name: RESIDENCE_TITLE() })
    await act(async () => {
        fireEvent.click(screen.getByTestId('setup-residence-continue'))
    })
    await choose('sheetFunding', copy('setupRedesign.plan.fundBankCurrencies', { currencies: 'USD, EUR, GBP, MXN' }))
    await settled()

    fireEvent.click(screen.getByTestId('verify-id-exit'))
    const drawer = within(screen.getByTestId('verify-id-exit-drawer'))
    expect(drawer.getByText(copy('kyc.wrapper.exitForNowUnsavedDescription'))).toBeVisible()
    expect(drawer.queryByText(copy('kyc.wrapper.exitForNowDescription'))).not.toBeInTheDocument()
    fireEvent.click(drawer.getByTestId('verify-id-exit-confirm'))
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(updateUserById).not.toHaveBeenCalled()
    expect(savePaperworkVerificationFeatures).not.toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
})
