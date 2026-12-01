const mockToastError = jest.fn()
// Remind me later's profile write is useRemindLater's own suite
jest.mock('@/components/Setup/redesign/VerifyStart/useRemindLater', () => ({ useRemindLater: () => jest.fn() }))
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: mockToastError }) }))
jest.mock('@/constants/dev-tools.consts', () => ({ DEV_TOOLS_ENABLED: true }))
import { setAuthToken } from '@/utils/auth-token'
import * as authToken from '@/utils/auth-token'
import { markVerifySource } from '../verifySource'
import posthog from 'posthog-js'
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NuqsTestingAdapter, type OnUrlUpdateFunction } from 'nuqs/adapters/testing'
import { renderWithIntl } from '@/test-utils/intl'
import type { PaperworkVerificationQuestions } from '@/app/actions/types/kyc-paperwork-verification.types'
import {
    getIdentityDocumentMismatch,
    getKycQuestions,
    saveKycAnswers,
    skipProofOfAddress,
    startPaperworkVerificationIdentity,
} from '@/app/actions/kyc-paperwork-verification'
import { updateUserById } from '@/app/actions/users'
import { findKycDocumentPlan, getKycDocumentStatus, refreshKycIdentityStatus } from '@/app/actions/kyc-workflow'
import { useSumsubKycFlow } from '@/hooks/useSumsubKycFlow'
import { PaperworkVerificationFlow } from '../PaperworkVerificationFlow'
import {
    PAPERWORK_VERIFICATION_PLAN_QUERY_KEY,
    PAPERWORK_VERIFICATION_QUESTIONS_QUERY_KEY,
} from '../usePaperworkVerificationStart'

const mockPush = jest.fn()
const mockReplace = jest.fn()
const mockExit = jest.fn()
let mockAuthUserId = 'user-a'
const mockFetchUser = jest.fn()
jest.mock('@/utils/confetti', () => ({ confettiPresets: { success: jest.fn() } }))
jest.mock('@/components/Setup/components/SetupLanguageSwitcher', () => ({ SetupLanguageSwitcher: () => null }))
jest.mock('@/features/paperwork-verification/components/IdCardScanAnimation', () => ({
    IdCardScanAnimation: () => null,
}))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), prefetch: jest.fn() }),
}))
jest.mock('@/app/actions/kyc-paperwork-verification', () => ({
    getKycQuestions: jest.fn(),
    saveKycAnswers: jest.fn(),
    startPaperworkVerificationIdentity: jest.fn(),
    skipProofOfAddress: jest.fn(async () => true),
    getIdentityDocumentMismatch: jest.fn(async () => null),
}))
jest.mock('@/app/actions/users', () => ({ updateUserById: jest.fn(async () => ({})) }))
jest.mock('@/hooks/useKycIntents', () => ({ useKycIntents: () => ({ intents: null, settled: true }) }))
jest.mock('@/app/actions/kyc-workflow', () => ({
    refreshKycIdentityStatus: jest.fn(async () => undefined),
    findKycDocumentPlan: jest.fn(),
    getKycDocumentStatus: jest.fn(),
}))
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => ({ user: { user: { userId: mockAuthUserId } } }),
    useAuth: () => ({
        user: { user: { userId: mockAuthUserId, username: 'tester' } },
        userId: mockAuthUserId,
        fetchUser: (...args: unknown[]) => mockFetchUser(...args),
    }),
}))
jest.mock('@/hooks/useWebSocket', () => ({ useWebSocket: jest.fn() }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => mockExit }))
jest.mock('@/hooks/useSumsubKycFlow', () => ({ useSumsubKycFlow: jest.fn() }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div>loading</div> }))
jest.mock('@/features/paperwork-verification/components/VerifySetupPrelude', () => ({
    VerifySetupPrelude: ({ needs, onDone }: { needs: string[]; onDone: () => Promise<void> }) => (
        <button data-testid="verify-setup-prelude" onClick={() => void onDone()}>
            {needs.join(',')}
        </button>
    ),
}))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({
    SumsubKycWrapper: ({
        visible,
        onComplete,
        onIdentityStepCompleted,
    }: {
        visible: boolean
        onComplete: () => void
        onIdentityStepCompleted?: () => void
    }) =>
        visible ? (
            <>
                <button onClick={onComplete}>sumsub-submit</button>
                <button onClick={() => onIdentityStepCompleted?.()}>sumsub-id-step-done</button>
            </>
        ) : null,
}))

const mockQuestions = getKycQuestions as jest.MockedFunction<typeof getKycQuestions>
const mockSave = saveKycAnswers as jest.MockedFunction<typeof saveKycAnswers>
const mockToken = startPaperworkVerificationIdentity as jest.MockedFunction<typeof startPaperworkVerificationIdentity>
const mockPlan = findKycDocumentPlan as jest.MockedFunction<typeof findKycDocumentPlan>
const mockStatus = getKycDocumentStatus as jest.MockedFunction<typeof getKycDocumentStatus>
const mockRefresh = refreshKycIdentityStatus as jest.MockedFunction<typeof refreshKycIdentityStatus>
const mockMismatch = getIdentityDocumentMismatch as jest.MockedFunction<typeof getIdentityDocumentMismatch>
const mockUpdateUser = updateUserById as jest.MockedFunction<typeof updateUserById>

const plan = {
    available: true,
    activeAttemptId: null,
    policyVersion: 'v1',
    flow: 'verify-once' as const,
    proofOfAddress: null,
    features: { qr: true, bank: true, local: false, card: true },
    routes: [
        {
            id: 'base',
            documents: [
                {
                    key: 'identity',
                    code: 'IDENTITY' as const,
                    requiredBy: ['SUMSUB' as const],
                    types: ['PASSPORT'] as never[],
                    countries: ['US'],
                },
            ],
        },
    ],
}

const build = (
    answered: Record<string, boolean> = {},
    firstUnanswered: string | null = 'money'
): PaperworkVerificationQuestions => ({
    available: true,
    attemptId: 'attempt-1',
    residence: 'US',
    steps: [
        {
            id: 'purpose',
            features: ['card'],
            answered: answered.purpose ?? true,
            fields: [
                {
                    key: 'cardPurpose',
                    kind: 'choice',
                    required: true,
                    options: ['travel', 'bills'],
                    value: 'travel',
                },
            ],
        },
        {
            id: 'money',
            features: ['card'],
            answered: answered.money ?? false,
            fields: [
                {
                    key: 'annualSalary',
                    kind: 'choice',
                    required: true,
                    options: ['under_25k', '25k_50k'],
                    value: '25k_50k',
                },
            ],
        },
        {
            id: 'tax',
            features: ['base'],
            answered: answered.tax ?? false,
            fields: [{ key: 'taxId', kind: 'taxId', required: true, format: 'ssn', value: null }],
        },
    ],
    firstUnanswered: firstUnanswered as PaperworkVerificationQuestions['firstUnanswered'],
    progress: { done: 2, total: 5 },
})

function withUnansweredFinancialChoices() {
    const questions = build()
    const money = questions.steps[1]
    money.fields[0].value = null
    money.fields.push({
        key: 'expectedMonthlyVolume',
        kind: 'choice',
        required: true,
        options: ['under_1k', '1k_5k'],
        value: null,
    })
    questions.steps.splice(1, 0, {
        id: 'work',
        features: ['bank'],
        answered: false,
        fields: [{ key: 'sourceOfFunds', kind: 'choice', required: true, options: ['salary', 'savings'], value: null }],
    })
    questions.firstUnanswered = 'work'
    return questions
}

function withSixDropdowns() {
    const questions = withUnansweredFinancialChoices()
    const [, work, money, tax] = questions.steps
    return {
        ...questions,
        firstUnanswered: 'money' as const,
        steps: [
            {
                ...money,
                fields: [
                    ...money.fields,
                    ...work.fields,
                    { key: 'bankMonthlyPayments', kind: 'choice', required: true, value: '50000_plus' },
                    { key: 'actingAsIntermediary', kind: 'choice', required: true, value: 'yes' },
                ],
            },
            {
                id: 'birth',
                features: ['base'],
                answered: false,
                fields: [{ key: 'nationality', kind: 'country', required: true, value: 'DE' }],
            },
            tax,
        ],
    } satisfies PaperworkVerificationQuestions
}

function renderFlow(
    search = '',
    client = new QueryClient(),
    onUrlUpdate?: OnUrlUpdateFunction,
    returnTo?: string | null
) {
    return renderWithIntl(
        <QueryClientProvider client={client}>
            <NuqsTestingAdapter
                searchParams={search}
                hasMemory
                onUrlUpdate={onUrlUpdate}
                resetUrlUpdateQueueOnMount={!onUrlUpdate}
            >
                <PaperworkVerificationFlow returnTo={returnTo} />
            </NuqsTestingAdapter>
        </QueryClientProvider>
    )
}

/** A visit with questions or the ID ahead opens on Verify start; Verify identity goes on to the open step. */
// The steps overview opens at once as a skeleton; Continue works once the server's read fills it.
async function startFlow(search = '', client?: QueryClient, returnTo?: string | null) {
    const view = renderFlow(search, client, undefined, returnTo)
    await screen.findByTestId('setup-redesign-verify-steps')
    fireEvent.click(screen.getByTestId('verify-steps-continue'))
    return view
}

const continueButton = () => screen.getByTestId('verify-continue')
// The testing adapter must finish writing the current step before it accepts the next navigation.
const settleStepUrl = () => act(async () => new Promise((resolve) => setTimeout(resolve, 100)))

const mockStartAction = jest.fn()

beforeEach(() => {
    mockFetchUser.mockReset()
    window.sessionStorage.clear()
    mockAuthUserId = 'user-a'
    jest.clearAllMocks()
    setAuthToken(`x.${btoa(JSON.stringify({ userId: 'user-a' }))}.y`)
    ;(useSumsubKycFlow as jest.Mock).mockReturnValue({
        isLoading: false,
        error: null,
        showWrapper: false,
        accessToken: null,
        handleStartAction: mockStartAction,
        handleClose: jest.fn(),
        handleSdkComplete: jest.fn(),
        refreshToken: jest.fn(),
    })
    mockPlan.mockResolvedValue(plan)
    mockStatus.mockResolvedValue('NOT_STARTED')
    mockRefresh.mockResolvedValue(undefined)
    mockQuestions.mockResolvedValue(build())
})

const withAddressAndPhone = (addressAnswered: boolean): PaperworkVerificationQuestions => {
    const base = build({ purpose: true, money: true }, addressAnswered ? 'phone' : 'address')
    const text = (key: string, value: string) => ({
        key,
        kind: 'text' as const,
        required: true,
        value: addressAnswered ? value : null,
    })
    return {
        ...base,
        steps: [
            ...base.steps.slice(0, 2),
            {
                id: 'address',
                features: ['base'],
                answered: addressAnswered,
                fields: [
                    text('street', 'Main St 1'),
                    text('town', 'Austin'),
                    text('postCode', '78701'),
                    { key: 'country', kind: 'country', required: true, locked: true, value: 'US' },
                ],
            },
            {
                id: 'phone',
                features: ['card'],
                answered: false,
                fields: [{ key: 'phone', kind: 'phone', required: true, value: null }],
            },
            base.steps[2],
        ],
    }
}

// An older account: the plan needs a residence and a plan for money before the questions exist.
describe('PaperworkVerificationFlow: an account missing signup answers', () => {
    it('shows the signup screens first, then reloads into the steps overview', async () => {
        mockPlan.mockResolvedValueOnce({ ...plan, needs: ['residence', 'features'] })
        mockQuestions.mockRejectedValueOnce(new Error('no residence'))
        renderFlow()

        const prelude = await screen.findByTestId('verify-setup-prelude')
        expect(prelude).toHaveTextContent('residence,features')
        expect(mockReplace).not.toHaveBeenCalledWith('/home')

        fireEvent.click(prelude)
        expect(await screen.findByTestId('setup-redesign-verify-steps')).toBeInTheDocument()
    })
})

describe('PaperworkVerificationFlow: the steps overview', () => {
    it('keeps paperwork dimensions on loading Back and failed-load Retry controls', async () => {
        const capture = posthog.capture as jest.Mock
        capture.mockClear()
        mockQuestions.mockRejectedValueOnce(new Error('offline'))
        renderFlow()
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(capture).toHaveBeenCalledWith(
            'control_used',
            expect.objectContaining({
                flow: 'paperwork_verification',
                residence: null,
                screen_id: 'steps-overview',
                control: 'back',
                action: 'tap',
            })
        )
        fireEvent.click(await screen.findByTestId('verify-retry-load'))
        expect(capture).toHaveBeenCalledWith(
            'control_used',
            expect.objectContaining({
                flow: 'paperwork_verification',
                residence: null,
                screen_id: 'load-failed',
                control: 'retry',
                action: 'tap',
            })
        )
        await screen.findByTestId('setup-redesign-verify-steps')
    })
    // Slava, 2026-10-26: the loading mascot showed before the steps on APK #6.
    it('opens at once as a skeleton of the steps, never the loading mascot, Continue off until filled', async () => {
        let answer: (value: PaperworkVerificationQuestions) => void = () => {}
        mockQuestions.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
        renderFlow()
        expect(screen.getByTestId('verify-steps-loading')).toBeInTheDocument()
        expect(screen.getByTestId('verify-steps-continue')).toBeInTheDocument()
        expect(screen.getByRole('heading', { name: 'ID check' })).toBeInTheDocument()
        expect(screen.getByTestId('verify-steps-continue')).toBeDisabled()
        expect(screen.queryByText('loading')).not.toBeInTheDocument()

        await waitFor(() => expect(mockQuestions).toHaveBeenCalled())
        await act(async () => answer(build({ purpose: false }, 'purpose')))
        expect(await screen.findByTestId('setup-redesign-verify-steps')).toBeInTheDocument()
        expect(screen.getByTestId('verify-steps-continue')).toBeEnabled()
    })

    it('opens on the steps, with the questions as the current step, and Continue resumes the open question', async () => {
        mockQuestions.mockResolvedValue(build({ purpose: false }, 'purpose'))
        renderFlow()
        const steps = await screen.findByTestId('setup-redesign-verify-steps')
        expect(screen.getByTestId('verify-steps-continue')).toBeInTheDocument()
        expect(steps.querySelector('[aria-current="step"]')).toHaveTextContent('A few questions we’re required to ask')
        // opened without a caller's source: a direct visit, both steps left
        expect(posthog.capture).toHaveBeenCalledWith('signup_verify_start_shown', { entry: 'direct', steps_left: 2 })
        // Verify start, the one intro: only the steps left, no residence, review or unlock row
        expect(
            within(steps)
                .getAllByRole('listitem')
                .map((row) => row.textContent)
        ).toEqual(['1A few questions we’re required to ask', '2ID photo and selfie'])
        fireEvent.click(screen.getByTestId('verify-steps-continue'))
        expect(await screen.findByRole('group', { name: 'Step 2 of 4' })).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(await screen.findByTestId('setup-redesign-verify-steps')).toBeInTheDocument()
        expect(mockExit).not.toHaveBeenCalled()
    })

    it('with every answer saved, the ID photo is the current step and Continue opens the document choice', async () => {
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        renderFlow()
        const steps = await screen.findByTestId('setup-redesign-verify-steps')
        expect(
            within(steps)
                .getAllByRole('listitem')
                .map((row) => row.textContent)
        ).toEqual(['1ID photo and selfie'])
        // only the ID photo and selfie left: two minutes
        expect(screen.getByTestId('verify-steps-continue')).toHaveTextContent('Verify identity · 2 min')
        fireEvent.click(screen.getByTestId('verify-steps-continue'))
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
    })

    it('Remind me later leaves the flow', async () => {
        renderFlow()
        await screen.findByTestId('setup-redesign-verify-steps')
        fireEvent.click(screen.getByRole('button', { name: 'Remind me later' }))
        expect(mockExit).toHaveBeenCalled()
    })

    // TASK-25326: sign-up and the legacy start push /verify again; a new mount must not show the start screen twice
    it('shows the start screen once per session, not again when /verify mounts again', async () => {
        const first = renderFlow()
        await screen.findByTestId('setup-redesign-verify-steps')
        first.unmount()

        renderFlow()
        expect(await screen.findByRole('group', { name: 'Step 2 of 4' })).toBeInTheDocument()
        expect(screen.queryByTestId('setup-redesign-verify-steps')).not.toBeInTheDocument()
    })

    it('still shows the start screen to another account in the same session', async () => {
        const first = renderFlow()
        await screen.findByTestId('setup-redesign-verify-steps')
        first.unmount()

        mockAuthUserId = 'user-b'
        renderFlow()
        expect(await screen.findByTestId('setup-redesign-verify-steps')).toBeInTheDocument()
    })

    it('a deep link to a step skips the overview', async () => {
        renderFlow('?step=tax')
        expect(await screen.findByText('What’s your Social Security number?')).toBeInTheDocument()
        expect(screen.queryByTestId('setup-redesign-verify-start')).not.toBeInTheDocument()
    })

    it('Remind me later after sign-up goes Home, by the entry, never back into or before sign-up', async () => {
        markVerifySource('signup')
        renderFlow()
        await screen.findByTestId('setup-redesign-verify-steps')
        fireEvent.click(screen.getByRole('button', { name: 'Remind me later' }))
        expect(mockReplace).toHaveBeenCalledWith('/home')
        expect(mockExit).not.toHaveBeenCalled()
    })

    it('a deep link to a step that shares a screen opens that screen', async () => {
        renderFlow('?step=money')
        expect(await screen.findByTestId('verify-pick-annualSalary')).toBeInTheDocument()
        expect(screen.getByTestId('verify-pick-cardPurpose')).toBeInTheDocument()
        expect(screen.getByRole('group', { name: 'Step 2 of 4' })).toBeInTheDocument()
        // Each step's sentences sit under its own label.
        expect(screen.getByText('Purpose')).toBeInTheDocument()
        expect(screen.getByText('Money')).toBeInTheDocument()
    })

    it('preselects the three financial choices and writes them only on Continue', async () => {
        mockQuestions.mockResolvedValue(withUnansweredFinancialChoices())
        mockSave.mockResolvedValue({ kind: 'saved', next: 'tax' })
        const view = renderFlow('?step=purpose')
        expect(await screen.findByTestId('verify-pick-annualSalary')).toHaveTextContent('$25,000–$49,999')
        expect(screen.getByTestId('verify-pick-expectedMonthlyVolume')).toHaveTextContent('$1,000–$4,999')
        expect(screen.getByTestId('verify-pick-sourceOfFunds')).toHaveTextContent('My salary')
        fireEvent.click(screen.getByTestId('verify-back'))
        view.unmount()
        expect(mockSave).not.toHaveBeenCalled()
        expect(window.sessionStorage.getItem('peanut:kycAnswerDraft:user-a')).toBeNull()

        renderFlow('?step=purpose')
        expect(await screen.findByTestId('verify-pick-sourceOfFunds')).toHaveTextContent('My salary')
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-input-taxId')).toBeInTheDocument()
        await waitFor(() =>
            expect(mockSave.mock.calls).toEqual([
                ['work', { sourceOfFunds: 'salary' }, undefined, 'user-a'],
                ['money', { annualSalary: '25k_50k', expectedMonthlyVolume: '1k_5k' }, undefined, 'user-a'],
            ])
        )
    })

    it('keeps saved and edited financial choices and requires a choice when a default is unavailable', async () => {
        const questions = withUnansweredFinancialChoices()
        const [income, spending] = questions.steps[2].fields
        income.value = 'under_25k'
        spending.options = ['under_1k']
        mockQuestions.mockResolvedValue(questions)
        const view = renderFlow('?step=purpose')
        expect(await screen.findByTestId('verify-pick-annualSalary')).toHaveTextContent('Under $25,000')
        expect(screen.getByTestId('verify-pick-expectedMonthlyVolume')).toHaveTextContent('Choose')
        expect(continueButton()).toBeDisabled()
        fireEvent.click(screen.getByTestId('verify-pick-sourceOfFunds'))
        fireEvent.click(await screen.findByRole('button', { name: 'My savings' }))
        view.unmount()

        renderFlow('?step=purpose')
        expect(await screen.findByTestId('verify-pick-sourceOfFunds')).toHaveTextContent('My savings')
        expect(mockSave).not.toHaveBeenCalled()
    })

    it('shows six dropdowns as three plus three and saves the complete Money step once', async () => {
        mockQuestions.mockResolvedValue(withSixDropdowns())
        mockSave.mockResolvedValue({ kind: 'saved', next: 'tax' })
        renderFlow('?step=money')
        const income = await screen.findByTestId('verify-pick-annualSalary')
        expect(screen.getAllByTestId(/^verify-pick-/)).toHaveLength(3)
        expect(screen.getByRole('group', { name: 'Step 2 of 5' })).toBeInTheDocument()
        fireEvent.click(income)
        fireEvent.click(await screen.findByRole('button', { name: 'Under $25,000' }))

        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-pick-nationality')).toHaveTextContent('Germany')
        expect(screen.getAllByTestId(/^verify-pick-/)).toHaveLength(3)
        expect(screen.getByRole('group', { name: 'Step 3 of 5' })).toBeInTheDocument()
        expect(mockSave).not.toHaveBeenCalled()
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(await screen.findByTestId('verify-pick-annualSalary')).toHaveTextContent('Under $25,000')

        fireEvent.click(continueButton())
        await screen.findByTestId('verify-pick-nationality')
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-input-taxId')).toBeInTheDocument()
        await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(2))
        expect(mockSave).toHaveBeenNthCalledWith(
            1,
            'money',
            {
                annualSalary: 'under_25k',
                expectedMonthlyVolume: '1k_5k',
                sourceOfFunds: 'salary',
                bankMonthlyPayments: '50000_plus',
                actingAsIntermediary: 'yes',
            },
            undefined,
            'user-a'
        )
        expect(mockSave).toHaveBeenNthCalledWith(2, 'birth', { nationality: 'DE' }, undefined, 'user-a')

        await settleStepUrl()
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(await screen.findByTestId('verify-pick-nationality')).toHaveTextContent('Germany')
        expect(screen.queryByTestId('verify-pick-annualSalary')).not.toBeInTheDocument()
    })

    it('opens a linked later dropdown page but sends no answers while an earlier question is incomplete', async () => {
        const questions = withSixDropdowns()
        questions.steps[0].fields[0].options = ['under_25k']
        mockQuestions.mockResolvedValue(questions)
        renderFlow('?step=birth')
        expect(await screen.findByTestId('verify-pick-nationality')).toHaveTextContent('Germany')
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-pick-annualSalary')).toHaveTextContent('Choose')
        expect(continueButton()).toBeDisabled()
        expect(mockSave).not.toHaveBeenCalled()
    })

    it('returns to the dropdown page containing a rejected answer and stops later writes', async () => {
        mockQuestions.mockResolvedValue(withSixDropdowns())
        mockSave.mockResolvedValueOnce({ kind: 'invalid', errors: { bankMonthlyPayments: 'invalid_option' } })
        renderFlow('?step=money')
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        await screen.findByTestId('verify-pick-bankMonthlyPayments')
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-error-bankMonthlyPayments')).not.toBeEmptyDOMElement()
        expect(screen.queryByTestId('verify-pick-annualSalary')).not.toBeInTheDocument()
        expect(mockSave).toHaveBeenCalledTimes(1)
    })

    it('a deep link to saved answers walks the applicable questions and still requires unanswered fields', async () => {
        const questions = withAddressAndPhone(true)
        const tax = questions.steps[4]
        tax.answered = true
        tax.fields[0].value = '•••• 0198'
        mockQuestions.mockResolvedValue(questions)
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        renderFlow('?step=address')
        expect(await screen.findByTestId('verify-input-street')).toHaveValue('Main St 1')

        fireEvent.click(continueButton())
        const phone = await screen.findByTestId('verify-input-phone')
        expect(continueButton()).toBeDisabled()
        expect(mockSave).not.toHaveBeenCalled()
        fireEvent.change(phone, { target: { value: '+1 415 555 0132' } })
        await settleStepUrl()
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-input-taxId')).toHaveValue('•••• 0198')
        expect(mockSave).toHaveBeenCalledTimes(1)
        expect(mockSave).toHaveBeenCalledWith('phone', { phone: '+14155550132' }, undefined, 'user-a')
    })

    it('says on the ID type picker which picked features an answer closed', async () => {
        mockQuestions.mockResolvedValue({
            ...build({ money: true, tax: true }, null),
            closed: [{ feature: 'bank', reason: 'us_state_unsupported' }],
        })
        renderFlow('?step=id')
        const notice = await screen.findByTestId('verify-closed-features')
        expect(notice).toHaveTextContent('Bank accounts aren’t available for New York addresses.')
        expect(notice).toHaveTextContent('Everything else you picked stays available.')
    })

    it('the last answer opens the document choice directly, with no midpoint, and Back returns to the last question', async () => {
        mockSave
            .mockResolvedValueOnce({ kind: 'saved', next: 'tax' })
            .mockResolvedValueOnce({ kind: 'saved', next: null })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        fireEvent.change(await screen.findByTestId('verify-input-taxId'), { target: { value: '412550198' } })
        const saved = build({ money: true, tax: true }, null)
        saved.steps[2].fields[0].value = '•••• 0198'
        mockQuestions.mockResolvedValue(saved)
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
        // the funnel's "questions complete" step, once, as the picker opens; a direct visit is the entry
        expect(
            (posthog.capture as jest.Mock).mock.calls.filter(([event]) => event === 'kyc_paperwork_saved_viewed')
        ).toEqual([['kyc_paperwork_saved_viewed', expect.objectContaining({ entry: 'direct' })]])
        // Let the URL write for the ID screen land before Back writes the next one.
        await settleStepUrl()
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(await screen.findByText('What’s your Social Security number?')).toBeInTheDocument()
        await settleStepUrl()
        fireEvent.click(screen.getByTestId('verify-back'))
        await screen.findByTestId('verify-pick-annualSalary')
        await settleStepUrl()
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-input-taxId')).toHaveValue('•••• 0198')
    })

    it('walks back and forward through saved questions from the checkpoint without saving them again', async () => {
        const saved = build({ money: true, tax: true }, null)
        saved.steps[2].fields[0].value = '•••• 0198'
        mockQuestions.mockResolvedValue(saved)
        renderFlow('?step=id')
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()

        fireEvent.click(screen.getByTestId('verify-back'))
        expect(await screen.findByTestId('verify-input-taxId')).toHaveValue('•••• 0198')
        await settleStepUrl()
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(await screen.findByTestId('verify-pick-annualSalary')).toHaveTextContent('$25,000–$49,999')
        await settleStepUrl()
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-input-taxId')).toHaveValue('•••• 0198')
        await settleStepUrl()
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
        expect(mockSave).not.toHaveBeenCalled()
    })

    // Smoke test 30 Nov: Back from the ID choice led to questions with no close, so the only way out was forward.
    it('leaves from a question reached by Back from the ID choice, after "Exit for now?", without saving', async () => {
        const saved = build({ money: true, tax: true }, null)
        saved.steps[2].fields[0].value = '•••• 0198'
        mockQuestions.mockResolvedValue(saved)
        renderFlow('?step=id')
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(await screen.findByTestId('verify-input-taxId')).toHaveValue('•••• 0198')
        await settleStepUrl()

        fireEvent.click(screen.getByTestId('verify-id-exit'))
        fireEvent.click(within(screen.getByTestId('verify-id-exit-drawer')).getByTestId('verify-id-exit-confirm'))
        await waitFor(() => expect(mockExit).toHaveBeenCalledTimes(1))
        expect(mockSave).not.toHaveBeenCalled()
    })

    // PR review (TASK-25133): Exit right after Continue unmounted the flow and dropped the queued save.
    it('Exit right after Continue waits for the queued save, so the progress is saved', async () => {
        let finishMoney!: (outcome: Awaited<ReturnType<typeof saveKycAnswers>>) => void
        mockSave.mockReturnValueOnce(
            new Promise((resolve) => {
                finishMoney = resolve
            })
        )
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        await screen.findByTestId('verify-input-taxId')
        await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1))

        fireEvent.click(screen.getByTestId('verify-id-exit'))
        fireEvent.click(within(screen.getByTestId('verify-id-exit-drawer')).getByTestId('verify-id-exit-confirm'))
        await act(async () => new Promise((resolve) => setTimeout(resolve, 50)))
        expect(mockExit).not.toHaveBeenCalled()

        await act(async () => finishMoney({ kind: 'saved', next: 'tax' }))
        await waitFor(() => expect(mockExit).toHaveBeenCalledTimes(1))
        expect(mockSave.mock.calls[0][0]).toBe('money')
    })

    // PR review (TASK-25133): the waiting Exit ran once per tap, and still ran after the user had left.
    describe('Exit while the save settles', () => {
        type SaveAnswer = Awaited<ReturnType<typeof saveKycAnswers>>
        const continueWithSlowSave = async () => {
            let finish!: (outcome: SaveAnswer) => void
            mockSave.mockReturnValueOnce(
                new Promise((resolve) => {
                    finish = resolve
                })
            )
            const view = await startFlow()
            await screen.findByTestId('verify-pick-annualSalary')
            fireEvent.click(continueButton())
            await screen.findByTestId('verify-input-taxId')
            await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1))
            return {
                view,
                finish: (outcome: SaveAnswer = { kind: 'saved', next: 'tax' }) => act(async () => finish(outcome)),
            }
        }
        const tapExit = () => {
            fireEvent.click(screen.getByTestId('verify-id-exit'))
            fireEvent.click(within(screen.getByTestId('verify-id-exit-drawer')).getByTestId('verify-id-exit-confirm'))
        }
        const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)))
        const drawer = () => within(screen.getByTestId('verify-id-exit-drawer'))
        const savedLine = 'You can pick up where you left off later. Your progress is saved.'
        const unsavedLine = "Your answers here aren't saved yet."
        const passTheBound = () =>
            act(async () => {
                await jest.advanceTimersByTimeAsync(5_000)
            })

        it('a second tap does nothing: Exit shows it is waiting, and a save that lands leaves at once, once', async () => {
            const { finish } = await continueWithSlowSave()
            tapExit()
            expect(screen.getByTestId('verify-id-exit-confirm')).toBeDisabled()
            // the user can still change their mind while Exit waits
            expect(screen.getByTestId('verify-id-exit-stay')).toBeEnabled()
            tapExit()
            await finish()
            // well inside the bound: waitFor gives up after 1 s
            await waitFor(() => expect(mockExit).toHaveBeenCalled())
            await settle()
            expect(mockExit).toHaveBeenCalledTimes(1)
        })

        // PR review (TASK-25133): on a dead network the retries held the user up to a minute per queued save; then
        // Exit left after the bound and lost the answer, a tax ID above all, which the session draft never keeps.
        it('a save still on its way at the bound keeps the user, says so, and a second Exit leaves at once', async () => {
            await continueWithSlowSave()
            jest.useFakeTimers()
            try {
                tapExit()
                expect(drawer().getByText(savedLine)).toBeVisible()
                await passTheBound()
                expect(mockExit).not.toHaveBeenCalled()
                expect(drawer().getByText(unsavedLine)).toBeVisible()
                expect(drawer().queryByText(savedLine)).not.toBeInTheDocument()
                expect(drawer().getByTestId('verify-id-exit-confirm')).toBeEnabled()

                fireEvent.click(drawer().getByTestId('verify-id-exit-confirm'))
                expect(mockExit).toHaveBeenCalledTimes(1)
            } finally {
                jest.useRealTimers()
            }
        })

        it('a save that lands while the drawer says not saved brings the saved line back', async () => {
            const { finish } = await continueWithSlowSave()
            jest.useFakeTimers()
            try {
                tapExit()
                await passTheBound()
                expect(drawer().getByText(unsavedLine)).toBeVisible()

                await finish()
                expect(drawer().getByText(savedLine)).toBeVisible()
                expect(mockExit).not.toHaveBeenCalled()
                fireEvent.click(drawer().getByTestId('verify-id-exit-confirm'))
                expect(mockExit).toHaveBeenCalledTimes(1)
            } finally {
                jest.useRealTimers()
            }
        })

        it('a save that fails after its retries keeps the user: back on its question with the retry message only', async () => {
            mockSave.mockResolvedValue({ kind: 'retry' })
            await startFlow()
            await screen.findByTestId('verify-pick-annualSalary')
            jest.useFakeTimers()
            try {
                fireEvent.click(continueButton())
                await screen.findByTestId('verify-input-taxId')
                tapExit()
                await passTheBound()
                expect(mockSave).toHaveBeenCalledTimes(3)
                expect(mockExit).not.toHaveBeenCalled()
                expect(screen.getByTestId('verify-pick-annualSalary')).toBeInTheDocument()
                expect(screen.getByTestId('verify-form-error')).toHaveTextContent('We couldn’t save that.')
                // the drawer left with the screen it opened on: the question's message is the one shown
                expect(screen.queryByTestId('verify-id-exit-drawer')).not.toBeInTheDocument()

                // PR review (TASK-25133): the close on that question said the progress was saved, and left
                fireEvent.click(screen.getByTestId('verify-id-exit'))
                expect(drawer().getByText(unsavedLine)).toBeVisible()
                fireEvent.click(drawer().getByTestId('verify-id-exit-confirm'))
                expect(mockExit).toHaveBeenCalledTimes(1)
            } finally {
                jest.useRealTimers()
            }
        })

        it('a save refused after the user went Back keeps the drawer open on the unsaved line', async () => {
            const { finish } = await continueWithSlowSave()
            await settleStepUrl()
            fireEvent.click(screen.getByTestId('verify-back'))
            await screen.findByTestId('verify-pick-annualSalary')
            await settleStepUrl()

            tapExit()
            await finish({ kind: 'invalid', errors: { annualSalary: 'invalid_option' } })
            await waitFor(() => expect(drawer().getByText(unsavedLine)).toBeVisible())
            expect(drawer().getByTestId('verify-id-exit-confirm')).toBeEnabled()
            await settle()
            expect(mockExit).not.toHaveBeenCalled()

            fireEvent.click(drawer().getByTestId('verify-id-exit-confirm'))
            expect(mockExit).toHaveBeenCalledTimes(1)
        })

        it('closing the drawer while Exit waits calls the exit off, and the user stays', async () => {
            const { finish } = await continueWithSlowSave()
            tapExit()
            const dialog = screen.getByRole('dialog')
            fireEvent.keyDown(dialog, { key: 'Escape' })
            await waitFor(() => expect(dialog).toHaveAttribute('data-state', 'closed'))
            await finish()
            await settle()
            expect(mockExit).not.toHaveBeenCalled()
            expect(screen.getByTestId('verify-input-taxId')).toBeInTheDocument()
            // a later Exit still leaves
            tapExit()
            await waitFor(() => expect(mockExit).toHaveBeenCalledTimes(1))
        })

        it('a flow already left (browser Back) before the save settles does not move the user again', async () => {
            const { view, finish } = await continueWithSlowSave()
            tapExit()
            view.unmount()
            await finish()
            await settle()
            expect(mockExit).not.toHaveBeenCalled()
        })
    })

    // PR review (TASK-25133): a tax number typed and not yet sent was lost on Exit, which said the progress was saved.
    // The session draft keeps every other answer, never the tax number.
    describe('"Exit for now?" says saved only when leaving loses no answer', () => {
        const savedLine = 'You can pick up where you left off later. Your progress is saved.'
        const unsavedLine = "Your answers here aren't saved yet."
        const openExit = () => {
            fireEvent.click(screen.getByTestId('verify-id-exit'))
            return within(screen.getByTestId('verify-id-exit-drawer'))
        }

        it('a typed tax number not sent yet: not saved, and Exit leaves on the first tap', async () => {
            mockQuestions.mockResolvedValue(build({ money: true }, 'tax'))
            await startFlow()
            fireEvent.change(await screen.findByTestId('verify-input-taxId'), { target: { value: '412550198' } })
            const drawer = openExit()
            expect(drawer.getByText(unsavedLine)).toBeVisible()
            expect(drawer.queryByText(savedLine)).not.toBeInTheDocument()
            fireEvent.click(drawer.getByTestId('verify-id-exit-confirm'))
            expect(mockExit).toHaveBeenCalledTimes(1)
            expect(mockSave).not.toHaveBeenCalled()
        })

        it('an empty or emptied tax field is saved progress', async () => {
            mockQuestions.mockResolvedValue(build({ money: true }, 'tax'))
            await startFlow()
            const input = await screen.findByTestId('verify-input-taxId')
            expect(openExit().getByText(savedLine)).toBeVisible()
            fireEvent.click(screen.getByTestId('verify-id-exit-stay'))

            fireEvent.change(input, { target: { value: '412550198' } })
            fireEvent.change(input, { target: { value: '' } })
            expect(openExit().getByText(savedLine)).toBeVisible()
        })

        it('the saved tax number, shown masked and untouched, is saved progress', async () => {
            const saved = build({ money: true, tax: true }, null)
            saved.steps[2].fields[0].value = '•••• 0198'
            mockQuestions.mockResolvedValue(saved)
            renderFlow('?step=id')
            expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
            fireEvent.click(screen.getByTestId('verify-back'))
            expect(await screen.findByTestId('verify-input-taxId')).toHaveValue('•••• 0198')
            expect(openExit().getByText(savedLine)).toBeVisible()
        })

        it('another answer edited is saved progress: the session draft keeps it', async () => {
            mockQuestions.mockResolvedValue(withAddressAndPhone(false))
            await startFlow()
            fireEvent.change(await screen.findByTestId('verify-input-street'), { target: { value: 'Main St 1' } })
            fireEvent.change(screen.getByTestId('verify-input-phone'), { target: { value: '+1 415 555 0132' } })
            expect(openExit().getByText(savedLine)).toBeVisible()
        })
    })

    it('leaves from the first question too, and Continue in "Exit for now?" stays on it', async () => {
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')

        fireEvent.click(screen.getByTestId('verify-id-exit'))
        fireEvent.click(within(screen.getByTestId('verify-id-exit-drawer')).getByTestId('verify-id-exit-stay'))
        expect(mockExit).not.toHaveBeenCalled()
        expect(screen.getByTestId('verify-pick-annualSalary')).toBeInTheDocument()

        fireEvent.click(screen.getByTestId('verify-id-exit'))
        fireEvent.click(within(screen.getByTestId('verify-id-exit-drawer')).getByTestId('verify-id-exit-confirm'))
        await waitFor(() => expect(mockExit).toHaveBeenCalledTimes(1))
    })

    it('does not move a user reviewing an earlier question when an old checkpoint read resolves', async () => {
        const client = new QueryClient()
        let finishRead!: (questions: PaperworkVerificationQuestions) => void
        const pending = new Promise<PaperworkVerificationQuestions>((resolve) => {
            finishRead = resolve
        })
        mockQuestions.mockResolvedValueOnce(build({ money: true }, 'tax')).mockReturnValueOnce(pending)
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        await startFlow('', client)
        fireEvent.change(await screen.findByTestId('verify-input-taxId'), { target: { value: '412550198' } })
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
        await waitFor(() => expect(mockQuestions).toHaveBeenCalledTimes(2))
        // the picker offers no choice until the last answer's save and fresh read land
        expect(screen.getByTestId('verify-id-option-PASSPORT-US')).toHaveAttribute('aria-disabled', 'true')

        await settleStepUrl()
        fireEvent.click(screen.getByTestId('verify-back'))
        await screen.findByTestId('verify-input-taxId')
        await settleStepUrl()
        fireEvent.click(screen.getByTestId('verify-back'))
        await screen.findByTestId('verify-pick-annualSalary')
        await settleStepUrl()

        await act(async () => finishRead(build({ money: true }, 'tax')))
        const cached = client.getQueryData<PaperworkVerificationQuestions>([
            ...PAPERWORK_VERIFICATION_QUESTIONS_QUERY_KEY,
            'user-a',
        ])
        expect(cached?.steps.find((step) => step.id === 'tax')?.answered).toBe(true)
        expect(screen.getByTestId('verify-pick-annualSalary')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-input-taxId')).not.toBeInTheDocument()
    })

    it('returns to the changed review answer when the server refuses it', async () => {
        const saved = build({ money: true, tax: true }, null)
        saved.steps[2].fields[0].value = '•••• 0198'
        mockQuestions.mockResolvedValue(saved)
        mockSave.mockResolvedValue({ kind: 'invalid', errors: { taxId: 'itin_not_accepted' } })
        renderFlow('?step=id')
        await screen.findByTestId('verify-id')
        fireEvent.click(screen.getByTestId('verify-back'))
        fireEvent.click(await screen.findByTestId('verify-tax-replace'))
        fireEvent.change(screen.getByTestId('verify-input-taxId'), { target: { value: '412550198' } })

        await settleStepUrl()
        fireEvent.click(continueButton())
        expect(await screen.findByText('That’s an ITIN. Enter your Social Security number.')).toBeInTheDocument()
        expect(screen.getByTestId('verify-input-taxId')).toHaveValue('412-55-0198')
        expect(mockSave).toHaveBeenCalledTimes(1)
        expect(mockToken).not.toHaveBeenCalled()
    })

    it('keeps the previous question open when a late refusal arrives and shows the error on return', async () => {
        const saved = build({ money: true, tax: true }, null)
        saved.steps[2].fields[0].value = '•••• 0198'
        mockQuestions.mockResolvedValue(saved)
        let finishSave!: (result: Awaited<ReturnType<typeof saveKycAnswers>>) => void
        mockSave.mockReturnValueOnce(
            new Promise((resolve) => {
                finishSave = resolve
            })
        )
        renderFlow('?step=tax')
        fireEvent.click(await screen.findByTestId('verify-tax-replace'))
        fireEvent.change(screen.getByTestId('verify-input-taxId'), { target: { value: '412550198' } })
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
        await settleStepUrl()
        fireEvent.click(screen.getByTestId('verify-back'))
        await screen.findByTestId('verify-input-taxId')
        await settleStepUrl()
        fireEvent.click(screen.getByTestId('verify-back'))
        await screen.findByTestId('verify-pick-annualSalary')
        await settleStepUrl()

        await act(async () => finishSave({ kind: 'invalid', errors: { taxId: 'itin_not_accepted' } }))
        await settleStepUrl()
        expect(screen.getByTestId('verify-pick-annualSalary')).toBeInTheDocument()
        fireEvent.click(continueButton())
        expect(await screen.findByText('That’s an ITIN. Enter your Social Security number.')).toBeInTheDocument()
        expect(screen.getByTestId('verify-input-taxId')).toHaveValue('412-55-0198')
        expect(mockSave).toHaveBeenCalledTimes(1)
        expect(mockToken).not.toHaveBeenCalled()
    })
})

describe('PaperworkVerificationFlow: the phone', () => {
    it('keeps the address visible and retains its draft when the save is refused', async () => {
        mockQuestions.mockResolvedValue(withAddressAndPhone(false))
        let refuse!: (result: Awaited<ReturnType<typeof saveKycAnswers>>) => void
        mockSave.mockImplementationOnce(() => new Promise((resolve) => (refuse = resolve)))
        await startFlow()
        fireEvent.change(await screen.findByTestId('verify-input-street'), { target: { value: 'Main St 1' } })
        fireEvent.change(screen.getByTestId('verify-input-town'), { target: { value: 'Austin' } })
        fireEvent.change(screen.getByTestId('verify-input-postCode'), { target: { value: '78701' } })
        fireEvent.change(screen.getByTestId('verify-input-phone'), { target: { value: '+1 415 555 0132' } })
        fireEvent.click(continueButton())
        await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1))
        expect(screen.getByTestId('verify-input-street')).toHaveValue('Main St 1')
        expect(continueButton()).toBeDisabled()
        await act(async () => refuse({ kind: 'invalid', errors: { postCode: 'invalid_postal_code' } }))
        expect(await screen.findByText(/6-digit postal code/i)).toBeInTheDocument()
        expect(screen.getByTestId('verify-input-postCode')).toHaveValue('78701')
        expect(mockSave).toHaveBeenCalledTimes(1)
    })

    it('shares the address screen when both are asked, saves both in order and counts as one step', async () => {
        mockQuestions.mockResolvedValue(withAddressAndPhone(false))
        mockSave
            .mockResolvedValueOnce({ kind: 'saved', next: 'phone' })
            .mockResolvedValueOnce({ kind: 'saved', next: 'tax' })
        await startFlow()
        expect(await screen.findByText('Where do you live?')).toBeInTheDocument()
        expect(screen.getByRole('group', { name: 'Step 3 of 5' })).toBeInTheDocument()
        expect(screen.getByText('For card security. We won’t send you codes.')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-phone-no-spam')).not.toBeInTheDocument()
        fireEvent.change(screen.getByTestId('verify-input-street'), { target: { value: 'Main St 1' } })
        fireEvent.change(screen.getByTestId('verify-input-town'), { target: { value: 'Austin' } })
        fireEvent.change(screen.getByTestId('verify-input-postCode'), { target: { value: '78701' } })
        fireEvent.change(screen.getByTestId('verify-input-phone'), { target: { value: '+1 415 555 0132' } })
        fireEvent.click(continueButton())
        expect(await screen.findByText('What’s your Social Security number?')).toBeInTheDocument()
        expect(mockSave.mock.calls.map(([step, values]) => [step, values])).toEqual([
            ['address', { street: 'Main St 1', town: 'Austin', postCode: '78701', country: 'US' }],
            ['phone', { phone: '+14155550132' }],
        ])
        expect(screen.getByRole('group', { name: 'Step 4 of 5' })).toBeInTheDocument()
    })

    it('asked later on its own, keeps its own screen with the no-spam promise', async () => {
        mockQuestions.mockResolvedValue(withAddressAndPhone(true))
        await startFlow()
        expect(await screen.findByText('What’s your phone number?')).toBeInTheDocument()
        expect(screen.getByText('Your card partner uses it to keep your card secure.')).toBeInTheDocument()
        expect(screen.getByTestId('verify-phone-no-spam')).toHaveTextContent('No spam')
        expect(screen.queryByTestId('verify-input-street')).not.toBeInTheDocument()
    })
})

describe('PaperworkVerificationFlow', () => {
    it('resumes on the screen of the first unanswered step the server names (app killed mid-way)', async () => {
        await startFlow()
        expect(await screen.findByRole('group', { name: 'Step 2 of 4' })).toBeInTheDocument()
        expect(screen.getByTestId('verify-pick-annualSalary')).toHaveTextContent('$25,000–$49,999')
    })

    it('resumes on the first unanswered applicable question and requires its answer', async () => {
        mockQuestions.mockResolvedValue(build({ money: true }, 'tax'))
        await startFlow()
        expect(await screen.findByTestId('verify-input-taxId')).toHaveValue('')
        expect(continueButton()).toBeDisabled()
        expect(screen.queryByTestId('verify-pick-annualSalary')).not.toBeInTheDocument()
        fireEvent.click(continueButton())
        expect(screen.getByTestId('verify-input-taxId')).toBeInTheDocument()
        expect(mockSave).not.toHaveBeenCalled()
    })

    // Slava, 2026-10-25: every Continue waited on the save. The next screen comes first now.
    it('Continue moves on before the server answers and saves the step once, even on a double tap', async () => {
        let release: (value: { kind: 'saved'; next: 'tax' }) => void = () => {}
        mockSave.mockImplementation(() => new Promise((resolve) => (release = resolve)))
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        fireEvent.click(continueButton())
        expect(await screen.findByText('What’s your Social Security number?')).toBeInTheDocument()
        // The purpose shares the screen but was answered before, so only the money step is saved.
        expect(screen.queryByTestId('verify-pick-cardPurpose')).not.toBeInTheDocument()
        expect(mockSave).toHaveBeenCalledTimes(1)
        expect(mockSave).toHaveBeenCalledWith('money', { annualSalary: '25k_50k' }, undefined, 'user-a')
        await act(async () => release({ kind: 'saved', next: 'tax' }))
        expect(screen.getByText('What’s your Social Security number?')).toBeInTheDocument()
    })

    it('ignores another Continue while the session is still hydrating', async () => {
        mockSave.mockResolvedValue({ kind: 'saved', next: 'tax' })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        document.cookie = 'jwt-token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
        let finishHydration!: () => void
        const pending = new Promise<void>((resolve) => {
            finishHydration = resolve
        })
        const ready = jest.spyOn(authToken, 'authReady').mockReturnValue(pending)
        try {
            fireEvent.click(continueButton())
            fireEvent.click(continueButton())
            expect(ready).toHaveBeenCalledTimes(1)
            expect(mockSave).not.toHaveBeenCalled()
            await act(async () => {
                setAuthToken(`x.${btoa(JSON.stringify({ userId: 'user-a' }))}.y`)
                finishHydration()
            })
            expect(await screen.findByTestId('verify-input-taxId')).toBeInTheDocument()
            expect(mockSave).toHaveBeenCalledTimes(1)
        } finally {
            ready.mockRestore()
        }
    })

    it('Back shows the previous step with its saved values', async () => {
        mockSave.mockResolvedValue({ kind: 'saved', next: 'tax' })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        await screen.findByText('What’s your Social Security number?')
        // Let the URL write for the tax screen land before Back writes the next one.
        await act(async () => new Promise((resolve) => setTimeout(resolve, 100)))
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(await screen.findByTestId('verify-pick-annualSalary')).toHaveTextContent('$25,000–$49,999')
    })

    it('shows the server’s field error inline and stays on the step', async () => {
        mockQuestions.mockResolvedValue(build({ money: true }, 'tax'))
        mockSave.mockResolvedValue({ kind: 'invalid', errors: { taxId: 'itin_not_accepted' } })
        await startFlow()
        const input = await screen.findByTestId('verify-input-taxId')
        fireEvent.change(input, { target: { value: '812701234' } })
        expect(input).toHaveValue('812-70-1234')
        fireEvent.click(continueButton())
        expect(await screen.findByText('That’s an ITIN. Enter your Social Security number.')).toBeInTheDocument()
        expect(screen.getByText('What’s your Social Security number?')).toBeInTheDocument()
    })

    it('flags an ITIN as it is typed', async () => {
        mockQuestions.mockResolvedValue(build({ money: true }, 'tax'))
        await startFlow()
        fireEvent.change(await screen.findByTestId('verify-input-taxId'), { target: { value: '912701234' } })
        expect(screen.getByText('That’s an ITIN. Enter your Social Security number.')).toBeInTheDocument()
        expect(continueButton()).toBeDisabled()
    })

    // Slava, 2026-10-27: any random number passed the tax step. 2026-11-03: a real
    // Ukrainian number failed the check, so the country check warns and only zeros block.
    it('warns on a tax number the residence validators refuse, and refuses only zeros', async () => {
        const questions = build({ money: true }, 'tax')
        questions.steps[2].fields = [
            { key: 'taxId', kind: 'taxId', required: true, format: null, checks: ['de.idnr'], value: null },
        ]
        mockQuestions.mockResolvedValue({ ...questions, residence: 'DE' })
        const warning = 'We couldn’t verify this number. Is it correct?'
        const wrong = 'Check the number. It doesn’t look right.'
        await startFlow()
        const input = await screen.findByTestId('verify-input-taxId')
        fireEvent.change(input, { target: { value: '3657426' } })
        await waitFor(() => expect(continueButton()).toBeEnabled())
        expect(screen.queryByText(warning)).not.toBeInTheDocument()
        fireEvent.blur(input)
        expect(await screen.findByText(warning)).toBeInTheDocument()
        expect(continueButton()).toHaveTextContent('I confirm')
        fireEvent.change(input, { target: { value: '36574261808' } })
        expect(screen.getByText(warning)).toBeInTheDocument()
        expect(screen.queryByText(wrong)).not.toBeInTheDocument()
        expect(continueButton()).toBeEnabled()
        fireEvent.change(input, { target: { value: '36 574 261 809' } })
        expect(screen.queryByText(warning)).not.toBeInTheDocument()
        expect(continueButton()).toBeEnabled()
        expect(continueButton()).not.toHaveTextContent('I confirm')
        fireEvent.change(input, { target: { value: '000 000 000 00' } })
        expect(screen.getByText(wrong)).toBeInTheDocument()
        expect(screen.queryByText(warning)).not.toBeInTheDocument()
        expect(continueButton()).toBeDisabled()
    })

    it('offline or a 5xx past its retries: back on the step with a retry message and its values, nothing stored', async () => {
        const setItem = jest.spyOn(Storage.prototype, 'setItem')
        mockQuestions.mockResolvedValue(build({ money: true }, 'tax'))
        mockSave.mockResolvedValue({ kind: 'retry' })
        await startFlow()
        fireEvent.change(await screen.findByTestId('verify-input-taxId'), { target: { value: '412550198' } })
        jest.useFakeTimers()
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
        await act(async () => {
            await jest.advanceTimersByTimeAsync(5_000)
        })
        jest.useRealTimers()
        expect(mockSave).toHaveBeenCalledTimes(3)
        expect(await screen.findByTestId('verify-form-error')).toHaveTextContent('We couldn’t save that.')
        expect(screen.getByTestId('verify-input-taxId')).toHaveValue('412-55-0198')
        expect(setItem.mock.calls.flat().join(' ')).not.toContain('412')

        mockSave.mockResolvedValueOnce({ kind: 'saved', next: null })
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-id')).toBeInTheDocument()
        expect(await screen.findByText(/Which document/)).toBeInTheDocument()
        setItem.mockRestore()
    })

    it('the last answer leads to the document choice, which opens Sumsub on the picked document and then the review', async () => {
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        mockToken.mockResolvedValue({
            kind: 'session',
            session: {
                attemptId: 'attempt-1',
                token: 'tok',
                applicantId: 'app',
                levelName: 'base',
                sdkConfig: {
                    documentDefinitions: { IDENTITY: { country: 'USA', idDocType: 'PASSPORT' } },
                    autoSelectDocumentDefinitions: true,
                },
            } as never,
        })
        // the Celebration's Verify identity left its source for /verify (TASK-25063)
        markVerifySource('signup')
        await startFlow()
        expect(posthog.capture).toHaveBeenCalledWith('signup_verify_start_shown', { entry: 'signup', steps_left: 1 })
        expect(posthog.capture).toHaveBeenCalledWith('signup_verify_start_tapped', {
            choice: 'verify',
            entry: 'signup',
            steps_left: 1,
        })
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-US'))
        // the start waits for the last answer's checkpoint first
        await waitFor(() =>
            expect(mockToken).toHaveBeenCalledWith('attempt-1', { type: 'PASSPORT', issuingCountry: 'US' })
        )
        fireEvent.click(await screen.findByText('sumsub-submit'))
        expect(await screen.findByTestId('verify-review-home')).toBeInTheDocument()
        // the funnel's entry rides on to the submission
        expect(posthog.capture).toHaveBeenCalledWith(
            'kyc_paperwork_identity_submitted',
            expect.objectContaining({ entry: 'signup' })
        )
        expect(screen.getByRole('heading', { name: 'ID check' })).toBeInTheDocument()
        expect(screen.getByTestId('verify-steps')).toHaveAttribute('data-phase', 'review')
        // the four steps the user acts on, all done, then the review in progress (Release 171 UX audit R4)
        expect(
            within(screen.getByTestId('verify-steps'))
                .getAllByRole('listitem')
                .map((row) => row.textContent)
        ).toEqual([
            'Set your country of residence Done',
            'Answer a few questions Done',
            'Take a photo of your ID Done',
            'Take a quick selfie Done',
            'Get a secure review',
        ])
        expect(screen.getByTestId('verify-steps-note')).toHaveTextContent(
            'If a reviewer needs to look, it takes 1 to 3 business days.'
        )
        await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
        fireEvent.click(screen.getByTestId('verify-review-home'))
        expect(mockReplace).toHaveBeenCalledWith('/home')
    })

    // TASK-25133: every first-time approval ends on the page after the ID check; one opened from a task with a
    // returnTo (the card's funding step) carries it, so the page goes back there
    describe('where an approval lands', () => {
        const approveAfterPassport = async () => {
            mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
            mockToken.mockResolvedValue({
                kind: 'session',
                session: {
                    attemptId: 'attempt-1',
                    token: 'tok',
                    applicantId: 'app',
                    levelName: 'base',
                    sdkConfig: {
                        documentDefinitions: { IDENTITY: { country: 'USA', idDocType: 'PASSPORT' } },
                        autoSelectDocumentDefinitions: true,
                    },
                } as never,
            })
            mockMismatch.mockResolvedValue(null)
            await startFlow()
            fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-US'))
            fireEvent.click(await screen.findByText('sumsub-id-step-done'))
            const { useWebSocket } = jest.requireMock('@/hooks/useWebSocket') as { useWebSocket: jest.Mock }
            const { onSumsubKycStatusUpdate } = useWebSocket.mock.calls.at(-1)[0]
            act(() => onSumsubKycStatusUpdate('APPROVED'))
        }

        it('self-started (sign-up): replaces /verify with the verified page', async () => {
            markVerifySource('signup')
            await approveAfterPassport()
            await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/verified'))
        })

        it('task-started (the card): the same page', async () => {
            markVerifySource('card')
            await approveAfterPassport()
            await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/verified'))
            expect(posthog.capture).toHaveBeenCalledWith('kyc_paperwork_verified_viewed', expect.anything())
        })
    })

    describe("an ID Sumsub reads as another country's", () => {
        const openSumsubOnPassport = async () => {
            mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
            mockToken.mockResolvedValue({
                kind: 'session',
                session: {
                    attemptId: 'attempt-1',
                    token: 'tok',
                    applicantId: 'app',
                    levelName: 'base',
                    sdkConfig: {
                        documentDefinitions: { IDENTITY: { country: 'USA', idDocType: 'PASSPORT' } },
                        autoSelectDocumentDefinitions: true,
                    },
                } as never,
            })
            await startFlow()
            fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-US'))
            fireEvent.click(await screen.findByText('sumsub-id-step-done'))
        }
        const mismatchCopy = /It seems like you submitted a document from a different country/

        it.each([false, true])(
            'keeps an early approval after the SDK closes, with proof follow-up=%s',
            async (proof) => {
                mockMismatch.mockResolvedValue(null)
                await openSumsubOnPassport()
                if (proof) mockPlan.mockResolvedValue({ ...plan, proofOfAddress: 'suggested' })
                const { useWebSocket } = jest.requireMock('@/hooks/useWebSocket') as { useWebSocket: jest.Mock }
                const { onSumsubKycStatusUpdate } = useWebSocket.mock.calls.at(-1)[0]
                act(() => onSumsubKycStatusUpdate('APPROVED'))
                const destination = async () => {
                    if (proof) expect(await screen.findByText('Add a proof of address')).toBeInTheDocument()
                    else await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/verified'))
                }
                await destination()

                mockRefresh.mockResolvedValue('PENDING')
                const sdkComplete = await screen.findByText('sumsub-submit')
                await act(async () => {
                    fireEvent.click(sdkComplete)
                })

                await destination()
                expect(screen.queryByTestId('verify-review-home')).not.toBeInTheDocument()
            }
        )

        it('closes Sumsub before the selfie and asks which country the profile belongs to', async () => {
            mockMismatch.mockResolvedValue({ picked: 'US', recognised: 'UA' })
            await openSumsubOnPassport()
            expect(await screen.findByText(mismatchCopy)).toBeInTheDocument()
            expect(mockMismatch).toHaveBeenCalledWith('attempt-1')
            expect(screen.queryByText('sumsub-submit')).not.toBeInTheDocument()
            expect(screen.getByTestId('setup-residence-select-US')).toBeInTheDocument()
            expect(screen.getByTestId('setup-residence-select-UA')).toBeInTheDocument()
        })

        // Smoke test 30 Nov (TASK-25133): the mismatch screen had no Back and no close.
        it('the country question has the close; Exit leaves without changing the residence', async () => {
            mockMismatch.mockResolvedValue({ picked: 'US', recognised: 'UA' })
            await openSumsubOnPassport()
            await screen.findByText(mismatchCopy)
            fireEvent.click(screen.getByTestId('verify-id-exit'))
            const drawer = within(screen.getByTestId('verify-id-exit-drawer'))
            expect(drawer.getByText('You can pick up where you left off later. Your progress is saved.')).toBeVisible()
            fireEvent.click(drawer.getByTestId('verify-id-exit-confirm'))
            await waitFor(() => expect(mockExit).toHaveBeenCalledTimes(1))
            expect(mockUpdateUser).not.toHaveBeenCalled()
        })

        it('keeping the declared country goes back to the document choice', async () => {
            mockMismatch.mockResolvedValue({ picked: 'US', recognised: 'UA' })
            await openSumsubOnPassport()
            fireEvent.click(await screen.findByTestId('setup-residence-select-US'))
            expect(await screen.findByTestId('verify-id-option-PASSPORT-US')).toBeInTheDocument()
            expect(mockUpdateUser).not.toHaveBeenCalled()
        })

        it("choosing the document's country makes it the residence and reads the questions again", async () => {
            mockMismatch.mockResolvedValue({ picked: 'US', recognised: 'UA' })
            await openSumsubOnPassport()
            const reads = mockQuestions.mock.calls.length
            fireEvent.click(await screen.findByTestId('setup-residence-select-UA'))
            await waitFor(() =>
                expect(mockUpdateUser).toHaveBeenCalledWith({ userId: 'user-a', residenceCountry: 'UA' })
            )
            await waitFor(() => expect(mockQuestions.mock.calls.length).toBeGreaterThan(reads))
            await waitFor(() => expect(screen.queryByText(mismatchCopy)).not.toBeInTheDocument())
        })

        it('a check that answers after the selfie was sent leaves the review in place', async () => {
            let answer: (value: { picked: string; recognised: string }) => void = () => {}
            mockMismatch.mockReturnValue(new Promise((resolve) => (answer = resolve)))
            await openSumsubOnPassport()
            fireEvent.click(screen.getByText('sumsub-submit'))
            expect(await screen.findByTestId('verify-review-home')).toBeInTheDocument()
            await act(async () => answer({ picked: 'US', recognised: 'UA' }))
            expect(screen.queryByText(mismatchCopy)).not.toBeInTheDocument()
            expect(screen.getByTestId('verify-review-home')).toBeInTheDocument()
        })

        it('an ID from the picked country leaves Sumsub open', async () => {
            mockMismatch.mockResolvedValue(null)
            await openSumsubOnPassport()
            await waitFor(() => expect(mockMismatch).toHaveBeenCalledWith('attempt-1'))
            expect(screen.getByText('sumsub-submit')).toBeInTheDocument()
            expect(screen.queryByText(mismatchCopy)).not.toBeInTheDocument()
        })
    })

    // Slava, 2026-10-27: back from Home after the selfie, Verify restarted the questions and the ID.
    it('a NOT_STARTED identity Sumsub already has in review opens on the review, not the questions', async () => {
        mockStatus.mockResolvedValue('NOT_STARTED')
        mockRefresh.mockResolvedValue('PENDING')
        renderFlow()
        expect(await screen.findByTestId('verify-review-home')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-steps-continue')).toBeNull()
    })

    it('a NOT_STARTED identity Sumsub has nothing for keeps the questions', async () => {
        mockStatus.mockResolvedValue('NOT_STARTED')
        mockRefresh.mockResolvedValue(undefined)
        renderFlow()
        expect(await screen.findByTestId('verify-steps-continue')).toBeInTheDocument()
    })

    // APK #5: the plan /verify read before the last answer had no documents for a taken-over applicant.
    it('an ID screen opened on a plan without documents reads the plan again for them', async () => {
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        mockPlan.mockResolvedValueOnce({ ...plan, routes: [] })
        await startFlow()
        expect(await screen.findByTestId('verify-id-option-PASSPORT-US')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-id-error')).not.toBeInTheDocument()
    })

    // Slava, 2026-10-25: Verify showed the loading mascot before every visit.
    it('opens on what Home loaded, without the loading screen, and refreshes behind it', async () => {
        const client = new QueryClient()
        client.setQueryData([...PAPERWORK_VERIFICATION_PLAN_QUERY_KEY, 'user-a'], plan)
        client.setQueryData([...PAPERWORK_VERIFICATION_QUESTIONS_QUERY_KEY, 'user-a'], build())
        renderFlow('', client)
        expect(screen.getByTestId('verify-steps-continue')).toBeInTheDocument()
        expect(screen.queryByText('loading')).not.toBeInTheDocument()
        await waitFor(() => expect(mockQuestions).toHaveBeenCalled())
        expect(screen.getByTestId('verify-steps-continue')).toBeInTheDocument()
    })

    it('a token refused for missing answers goes back to that step', async () => {
        mockQuestions.mockResolvedValueOnce(build({ money: true, tax: true }, null))
        mockToken.mockResolvedValue({ kind: 'questions-missing', step: 'money' })
        await startFlow()
        mockQuestions.mockResolvedValue(build({ tax: true }, 'money'))
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-US'))
        expect(await screen.findByTestId('verify-pick-annualSalary')).toBeInTheDocument()
    })

    it('an ID already submitted elsewhere reloads into the review', async () => {
        mockSave.mockResolvedValue({ kind: 'conflict', code: 'identity_submitted' })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        mockStatus.mockResolvedValue('IN_REVIEW')
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-review-home')).toBeInTheDocument()
    })

    describe('a first-time check opened with returnTo (the card step, TASK-25169 option B)', () => {
        const reachReview = async (returnTo?: string | null) => {
            mockSave.mockResolvedValue({ kind: 'conflict', code: 'identity_submitted' })
            await startFlow('', undefined, returnTo)
            await screen.findByTestId('verify-pick-annualSalary')
            mockStatus.mockResolvedValue('IN_REVIEW')
            fireEvent.click(continueButton())
            fireEvent.click(await screen.findByTestId('verify-review-home'))
        }

        it('says Continue, not "Go to Home", when it returns to where it was opened from', async () => {
            mockSave.mockResolvedValue({ kind: 'conflict', code: 'identity_submitted' })
            await startFlow('', undefined, '/card?card_step=funding')
            await screen.findByTestId('verify-pick-annualSalary')
            mockStatus.mockResolvedValue('IN_REVIEW')
            fireEvent.click(continueButton())
            const cta = await screen.findByTestId('verify-review-home')
            expect(cta).toHaveTextContent('Continue')
            expect(cta).not.toHaveTextContent('Go to Home')
        })

        it('keeps "Go to Home" without returnTo', async () => {
            mockSave.mockResolvedValue({ kind: 'conflict', code: 'identity_submitted' })
            await startFlow()
            await screen.findByTestId('verify-pick-annualSalary')
            mockStatus.mockResolvedValue('IN_REVIEW')
            fireEvent.click(continueButton())
            expect(await screen.findByTestId('verify-review-home')).toHaveTextContent('Go to Home')
        })

        it('ends on the card step it was opened from', async () => {
            await reachReview('/card?card_step=funding')
            await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/card?card_step=funding'))
            expect(mockReplace).not.toHaveBeenCalledWith('/home')
        })

        it('ends on Home without returnTo, as every other entry (sign-up included) does today', async () => {
            markVerifySource('signup')
            await reachReview()
            expect(mockReplace).toHaveBeenCalledWith('/home')
        })

        it.each(['//evil.example/x', '/verify', 'https://evil.example/', '/verify/?step=tax'])(
            'ends on Home for an unsafe returnTo: %s',
            async (returnTo) => {
                await reachReview(returnTo)
                expect(mockReplace).toHaveBeenCalledWith('/home')
            }
        )
    })

    it('the review asks the API to re-read Sumsub every fourth poll, so a lost webhook cannot hold it', async () => {
        mockSave.mockResolvedValue({ kind: 'conflict', code: 'identity_submitted' })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        mockStatus.mockResolvedValue('IN_REVIEW')
        jest.useFakeTimers()
        try {
            fireEvent.click(continueButton())
            expect(await screen.findByTestId('verify-review-home')).toBeInTheDocument()
            mockRefresh.mockClear()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(45_000)
            })
            expect(mockRefresh).not.toHaveBeenCalled()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(15_000)
            })
            expect(mockRefresh).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
        }
    })

    it('a check that already ended reloads into the review', async () => {
        mockSave.mockResolvedValue({ kind: 'conflict', code: 'verification_complete' })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        mockStatus.mockResolvedValue('IN_REVIEW')
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-review-home')).toBeInTheDocument()
    })

    it("an answer refused with a code the app does not know shows the server's line on that step, unsaved", async () => {
        mockSave.mockResolvedValue({
            kind: 'conflict',
            code: 'policy_changed',
            message: 'This answer can’t change now.',
        })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-form-error')).toHaveTextContent('This answer can’t change now.')
        expect(screen.getByTestId('verify-pick-annualSalary')).toBeInTheDocument()
        // Unsaved, so Continue sends it again rather than skipping it as unchanged.
        mockSave.mockResolvedValue({ kind: 'saved', next: 'tax' })
        fireEvent.click(continueButton())
        await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(2))
        expect(mockSave).toHaveBeenLastCalledWith('money', { annualSalary: '25k_50k' }, undefined, 'user-a')
    })

    it('an old conflict body with no message still names the refusal', async () => {
        mockSave.mockResolvedValue({ kind: 'conflict', code: 'policy_changed' })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-form-error')).toHaveTextContent(
            'This check isn’t available right now.'
        )
    })

    it('an answer refused because the picked document is no longer allowed goes back to the picker', async () => {
        mockSave.mockResolvedValue({
            kind: 'conflict',
            code: 'document_not_allowed',
            message: 'Pick another document.',
        })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        const planReads = mockPlan.mock.calls.length
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-id-error')).toHaveTextContent('Pick another document.')
        expect(screen.getByTestId('verify-id-option-PASSPORT-US')).toBeInTheDocument()
        expect(mockPlan.mock.calls.length).toBeGreaterThan(planReads)
    })

    it("a pick the attempt no longer offers stays on the picker with the server's line, on a fresh plan", async () => {
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        mockToken.mockResolvedValue({ kind: 'document-not-allowed', message: 'That document isn’t accepted.' })
        await startFlow()
        const planReads = mockPlan.mock.calls.length
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-US'))
        expect(await screen.findByTestId('verify-id-error')).toHaveTextContent('That document isn’t accepted.')
        await waitFor(() => expect(mockPlan.mock.calls.length).toBeGreaterThan(planReads))
        expect(screen.queryByText('sumsub-submit')).not.toBeInTheDocument()
    })

    it('a token refused because the check is over reloads the status', async () => {
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        mockToken.mockResolvedValue({ kind: 'complete' })
        await startFlow()
        mockStatus.mockResolvedValue('IN_REVIEW')
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-US'))
        expect(await screen.findByTestId('verify-review-home')).toBeInTheDocument()
    })

    it("any other refused token shows the server's line", async () => {
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        mockToken.mockResolvedValue({ kind: 'failed', message: 'Try again in a minute.' })
        await startFlow()
        fireEvent.click(await screen.findByTestId('verify-id-option-PASSPORT-US'))
        expect(await screen.findByTestId('verify-id-error')).toHaveTextContent('Try again in a minute.')
    })

    it('a card + bank user picks one job, from one list, shown by its label', async () => {
        const questions = build({ money: true, tax: true }, 'purpose')
        questions.steps.splice(1, 0, {
            id: 'work',
            features: ['card', 'bank'],
            answered: false,
            fields: [
                {
                    key: 'occupation',
                    kind: 'occupation',
                    required: true,
                    options: ['lawyer', 'software_developer_applications'],
                    value: 'software_developer_applications',
                },
            ],
        })
        questions.firstUnanswered = 'work'
        mockQuestions.mockResolvedValue(questions)
        await startFlow()
        await waitFor(() =>
            expect(screen.getByTestId('verify-pick-occupation')).toHaveTextContent('Software developer, applications')
        )
        expect(screen.getAllByTestId('verify-pick-occupation')).toHaveLength(1)
    })

    it('a retiree Bridge asks a job of is asked their last one, with "none" in place of Retired', async () => {
        const questions = build({ money: true, tax: true }, 'purpose')
        questions.steps.splice(1, 0, {
            id: 'work',
            features: ['bank'],
            answered: false,
            fields: [
                {
                    key: 'employmentStatus',
                    kind: 'choice',
                    required: true,
                    options: ['employed', 'retired'],
                    value: 'retired',
                },
                {
                    key: 'occupation',
                    kind: 'occupation',
                    required: true,
                    options: ['lawyer', 'retired', 'student', 'unemployed'],
                    value: null,
                    everyStatus: true,
                },
            ],
        })
        questions.firstUnanswered = 'work'
        mockQuestions.mockResolvedValue(questions)
        await startFlow()
        await waitFor(() => expect(document.body).toHaveTextContent('I’m RetiredMy last job was closest to'))
        fireEvent.click(screen.getAllByTestId('verify-pick-occupation')[0])
        expect(await screen.findByText('None in the last 5 years')).toBeInTheDocument()
        expect(screen.getByText('Lawyer')).toBeInTheDocument()
        expect(screen.queryByText('Student')).toBeNull()
    })

    it('an answer refused because the user already has today’s verification sends them Home', async () => {
        mockSave.mockResolvedValue({ kind: 'conflict', code: 'existing_verification' })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'))
    })

    // A question opened after approval is asked on its feature's add-later screen.
    it('an approved user with a question still open goes to its feature’s add-later screen', async () => {
        mockStatus.mockResolvedValue('APPROVED')
        const questions = build({ money: true, tax: true }, 'birth')
        questions.steps.push({
            id: 'birth',
            features: ['bank'],
            answered: false,
            fields: [{ key: 'countryOfBirth', kind: 'country', required: true, value: 'DE' }],
        })
        mockQuestions.mockResolvedValue(questions)
        renderFlow()
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/verify?feature=bank'))
        expect(screen.queryByTestId('verify-verified')).not.toBeInTheDocument()
    })

    it('a review that turns approved with a question open goes to the add-later screen', async () => {
        mockStatus.mockResolvedValue('IN_REVIEW')
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        renderFlow()
        expect(await screen.findByTestId('verify-review-home')).toBeInTheDocument()
        const opened = build({ money: true, tax: true }, 'birth')
        opened.steps.push({
            id: 'birth',
            features: ['bank'],
            answered: false,
            fields: [{ key: 'countryOfBirth', kind: 'country', required: true, value: 'DE' }],
        })
        mockQuestions.mockResolvedValue(opened)
        const { useWebSocket } = jest.requireMock('@/hooks/useWebSocket') as { useWebSocket: jest.Mock }
        const { onSumsubKycStatusUpdate } = useWebSocket.mock.calls.at(-1)[0]
        act(() => onSumsubKycStatusUpdate('APPROVED'))
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/verify?feature=bank'))
    })

    it('sends a user the server keeps on today’s flow back to Home', async () => {
        mockPlan.mockResolvedValue({ ...plan, available: false, flow: null })
        renderFlow()
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'))
    })

    it('an approved user lands on the page after the ID check, or on the proof-of-address suggestion', async () => {
        mockStatus.mockResolvedValue('APPROVED')
        // approved, so every question was answered before the ID check
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        const { unmount } = renderFlow()
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/verified'))
        // the steps are behind the user: no timeline
        expect(screen.queryByTestId('verify-steps')).not.toBeInTheDocument()
        expect(mockPush).not.toHaveBeenCalled()
        // the funnels read this event
        expect(posthog.capture).toHaveBeenCalledWith('kyc_paperwork_verified_viewed', expect.anything())
        unmount()

        mockPlan.mockResolvedValue({ ...plan, proofOfAddress: 'suggested', proofOfAddressReason: 'id_abroad' })
        renderFlow()
        expect(await screen.findByText('Add a proof of address')).toBeInTheDocument()
        expect(screen.getByText(/^Your ID isn’t from/)).toBeInTheDocument()
    })

    it('a check started again from a feature ends on the verified step, which goes back to that feature', async () => {
        mockStatus.mockResolvedValue('APPROVED')
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        renderFlow('?returnToFeature=1')
        fireEvent.click(await screen.findByTestId('verify-verified-payments'))
        await waitFor(() => expect(mockExit).toHaveBeenCalled())
        expect(mockReplace).not.toHaveBeenCalledWith('/verified')
        expect(posthog.capture).toHaveBeenCalledWith('kyc_paperwork_verified_viewed', expect.anything())
    })

    it('a replaced identity ends on the verified step, which goes on to Verification, never on the page for a first approval', async () => {
        // already verified, sending documents again: the restart parks the row in REVERIFYING
        mockStatus.mockResolvedValue('REVERIFYING')
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        // the new documents are sent and wait for their review
        renderFlow('?step=review')
        expect(await screen.findByTestId('verify-review-home')).toBeInTheDocument()
        const { useWebSocket } = jest.requireMock('@/hooks/useWebSocket') as { useWebSocket: jest.Mock }
        const { onSumsubKycStatusUpdate } = useWebSocket.mock.calls.at(-1)[0]
        act(() => onSumsubKycStatusUpdate('APPROVED'))
        fireEvent.click(await screen.findByTestId('verify-verified-payments'))
        expect(mockPush).toHaveBeenCalledWith('/settings/verification')
        expect(mockReplace).not.toHaveBeenCalledWith('/verified')
        expect(posthog.capture).toHaveBeenCalledWith('kyc_paperwork_verified_viewed', expect.anything())
    })

    it('an approval opened from the card step hands the page its way back', async () => {
        mockStatus.mockResolvedValue('APPROVED')
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        renderFlow('', undefined, undefined, '/card?card_step=funding')
        await waitFor(() =>
            expect(mockReplace).toHaveBeenCalledWith('/verified?returnTo=%2Fcard%3Fcard_step%3Dfunding')
        )
    })

    it('a session that changes while the user is read again does not leave for returnTo', async () => {
        let finishRead: () => void = () => undefined
        mockFetchUser.mockImplementationOnce(() => new Promise<void>((resolve) => (finishRead = resolve)))
        mockStatus.mockResolvedValue('IN_REVIEW')
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        renderFlow('', undefined, undefined, '/card?card_step=funding')
        fireEvent.click(await screen.findByTestId('verify-review-home'))
        // another account signs in during the read
        mockAuthUserId = 'user-b'
        setAuthToken(`x.${btoa(JSON.stringify({ userId: 'user-b' }))}.y`)
        await act(async () => finishRead())
        expect(mockReplace).not.toHaveBeenCalledWith('/card?card_step=funding')
    })

    // A temporary protection sheet is the residence's own, so "your ID isn't from here" would be wrong.
    it('gives temporary protection as the reason when the approved ID was the sheet', async () => {
        mockStatus.mockResolvedValue('APPROVED')
        // approved, so every question was answered before the ID check
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        mockPlan.mockResolvedValue({
            ...plan,
            proofOfAddress: 'suggested',
            proofOfAddressReason: 'temporary_protection',
        })
        renderFlow()
        expect(await screen.findByText(/^With temporary protection, your bank account also needs/)).toBeInTheDocument()
        expect(screen.queryByText(/^Your ID isn’t from/)).toBeNull()
    })

    it('rule 1: Upload starts the existing supplement action, Skip goes on with no task left behind', async () => {
        mockStatus.mockResolvedValue('APPROVED')
        // approved, so every question was answered before the ID check
        mockQuestions.mockResolvedValue(build({ money: true, tax: true }, null))
        mockPlan.mockResolvedValue({ ...plan, proofOfAddress: 'suggested' })
        renderFlow()
        fireEvent.click(await screen.findByTestId('verify-poa-upload'))
        expect(mockStartAction).toHaveBeenCalledWith('supplement:bridge')
        fireEvent.click(screen.getByTestId('verify-poa-skip'))
        expect(skipProofOfAddress).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/verified'))
        expect(mockPush).not.toHaveBeenCalled()
    })
})

// Queue both visible screens before the first network reply. The lifecycle
// boundary must invalidate future queued work as well as the in-flight batch.
describe('account-bound queued answer saves', () => {
    afterEach(() => jest.useRealTimers())

    async function queueMoneyAndTax() {
        let finish!: (reply: Awaited<ReturnType<typeof saveKycAnswers>>) => void
        mockSave.mockReset().mockReturnValueOnce(
            new Promise((resolve) => {
                finish = resolve
            })
        )
        const view = await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        fireEvent.change(await screen.findByTestId('verify-input-taxId'), { target: { value: '412550198' } })
        fireEvent.click(continueButton())
        await screen.findByTestId('verify-id')
        expect(mockSave).toHaveBeenCalledTimes(1)
        return { view, finish }
    }

    it.each(['changed', 'unmounted'] as const)(
        'does not start the queued tax batch after the first save resolves with lifecycle %s',
        async (state) => {
            const { view, finish } = await queueMoneyAndTax()
            if (state === 'changed') setAuthToken(`x.${btoa(JSON.stringify({ userId: 'user-b' }))}.y`)
            else view.unmount()
            await act(async () => finish({ kind: 'saved', next: 'tax' }))
            expect(mockSave).toHaveBeenCalledTimes(1)
            expect(mockToken).not.toHaveBeenCalled()
        }
    )

    it.each([
        ['known 409', { kind: 'conflict', code: 'feature_not_selected' }],
        ['future expected-user 409', { kind: 'conflict', code: 'expected_user_mismatch' }],
        ['401', { kind: 'blocked', code: 'unavailable' }],
    ] as const)('a terminal %s discards later batches instead of sending their values', async (_label, outcome) => {
        const { finish } = await queueMoneyAndTax()
        await act(async () => finish(outcome))
        expect(mockSave).toHaveBeenCalledTimes(1)
        expect(mockToken).not.toHaveBeenCalled()
    })

    it.each(['changed', 'unmounted'] as const)(
        'does not retry or drain queued batches after lifecycle %s during backoff',
        async (state) => {
            const { view, finish } = await queueMoneyAndTax()
            jest.useFakeTimers()
            await act(async () => finish({ kind: 'retry' }))
            if (state === 'changed') setAuthToken(`x.${btoa(JSON.stringify({ userId: 'user-b' }))}.y`)
            else view.unmount()
            await act(async () => {
                await jest.advanceTimersByTimeAsync(5_000)
            })
            expect(mockSave).toHaveBeenCalledTimes(1)
            expect(mockToken).not.toHaveBeenCalled()
        }
    )
})

describe('initial paperwork reads belong to the mounted account', () => {
    it.each(['unavailable questions', 'legacy plan', 'existing verification conflict'] as const)(
        'late initial %s response after unmount never navigates Home',
        async (outcome) => {
            let finishQuestions!: (questions: PaperworkVerificationQuestions) => void
            let failQuestions!: (error: Error) => void
            let finishPlan!: (value: Awaited<ReturnType<typeof findKycDocumentPlan>>) => void
            let finishStatus!: (value: Awaited<ReturnType<typeof getKycDocumentStatus>>) => void
            mockQuestions.mockReturnValueOnce(
                new Promise((resolve, reject) => {
                    finishQuestions = resolve
                    failQuestions = reject
                })
            )
            mockPlan.mockReturnValueOnce(
                new Promise((resolve) => {
                    finishPlan = resolve
                })
            )
            mockStatus.mockReturnValueOnce(
                new Promise((resolve) => {
                    finishStatus = resolve
                })
            )
            const view = renderFlow()
            await waitFor(() => {
                expect(mockPlan).toHaveBeenCalled()
            })
            await act(async () =>
                finishPlan(outcome === 'legacy plan' ? { ...plan, available: false, flow: null } : plan)
            )
            expect(mockQuestions).toHaveBeenCalled()
            expect(mockStatus).toHaveBeenCalled()
            expect(mockReplace).not.toHaveBeenCalled()
            view.unmount()
            await act(async () => {
                if (outcome === 'existing verification conflict') {
                    failQuestions(
                        Object.assign(new Error('KYC questions unavailable'), {
                            status: 409,
                            code: 'existing_verification',
                        })
                    )
                } else finishQuestions({ ...build(), available: outcome !== 'unavailable questions' })
                finishStatus('NOT_STARTED')
            })
            expect(mockReplace).not.toHaveBeenCalled()
            expect(mockPush).not.toHaveBeenCalled()
        }
    )

    it('reusing the mounted flow for B never publishes A’s late initial answers', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        let finishA!: (questions: PaperworkVerificationQuestions) => void
        mockQuestions.mockReturnValueOnce(
            new Promise((resolve) => {
                finishA = resolve
            })
        )
        const bQuestions = build()
        bQuestions.steps[1].fields[0].value = 'under_25k'
        mockQuestions.mockResolvedValue(bQuestions)
        const tree = () => (
            <QueryClientProvider client={client}>
                <NuqsTestingAdapter searchParams="" hasMemory>
                    <PaperworkVerificationFlow />
                </NuqsTestingAdapter>
            </QueryClientProvider>
        )
        const view = renderWithIntl(tree())
        await waitFor(() => expect(mockQuestions).toHaveBeenCalledTimes(1))
        mockAuthUserId = 'user-b'
        setAuthToken(`x.${btoa(JSON.stringify({ userId: 'user-b' }))}.y`)
        view.rerender(tree())
        await waitFor(() => expect(mockQuestions.mock.calls.length).toBeGreaterThan(1))
        await waitFor(() => expect(screen.getByTestId('verify-steps-continue')).toBeEnabled())
        fireEvent.click(screen.getByTestId('verify-steps-continue'))
        expect(await screen.findByTestId('verify-pick-annualSalary')).toHaveTextContent('Under $25,000')
        const bValue = screen.getByTestId('verify-pick-annualSalary').textContent
        await act(async () => finishA(build()))
        expect(screen.getByTestId('verify-pick-annualSalary').textContent).toBe(bValue)
        expect(screen.getByTestId('verify-pick-annualSalary')).not.toHaveTextContent('$25,000–$49,999')
        expect(mockReplace).not.toHaveBeenCalled()
        expect(mockSave).not.toHaveBeenCalled()
        view.unmount()
        client.clear()
    })
})

it.each(['fixture', 'legacy-cookie'] as const)(
    'R18 %s Continue saves answers instead of bouncing home',
    async (mode) => {
        if (mode === 'fixture') {
            window.sessionStorage.setItem('peanut_fixture', 'home')
            document.cookie = 'jwt-token=fixture; path=/'
        } else {
            document.cookie = 'jwt-token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
        }
        mockSave.mockResolvedValue({ kind: 'saved', next: 'tax' })
        await startFlow()
        await screen.findByTestId('verify-pick-annualSalary')
        fireEvent.click(continueButton())
        expect(await screen.findByTestId('verify-input-taxId')).toBeInTheDocument()
        await waitFor(() =>
            expect(mockSave).toHaveBeenCalledWith(
                'money',
                { annualSalary: '25k_50k' },
                undefined,
                mode === 'fixture' ? 'user-a' : undefined
            )
        )
        expect(mockReplace).not.toHaveBeenCalledWith('/home')
        expect(mockToastError).not.toHaveBeenCalledWith('This check isn’t available right now.')
    }
)
