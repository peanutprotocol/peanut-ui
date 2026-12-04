jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: jest.fn() }) }))
import { setAuthToken } from '@/utils/auth-token'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { PaperworkVerificationQuestions } from '@/app/actions/types/kyc-paperwork-verification.types'
import {
    getKycQuestions,
    saveKycAnswers,
    savePaperworkVerificationFeatures,
} from '@/app/actions/kyc-paperwork-verification'
import { getKycDocumentPlan } from '@/app/actions/kyc-workflow'
import { AddFeatureFlow, AddFeatureQuestions } from '../AddFeatureFlow'
import posthog from 'posthog-js'
import en from '@/i18n/app/messages/en.json'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => ({ user: { user: { userId: 'user-a' } } }),
    useAuth: () => ({ user: { user: { userId: 'user-a' } } }),
}))

jest.mock('@/app/actions/kyc-paperwork-verification', () => ({
    getKycQuestions: jest.fn(),
    saveKycAnswers: jest.fn(),
    savePaperworkVerificationFeatures: jest.fn(),
}))
jest.mock('@/app/actions/kyc-workflow', () => ({ getKycDocumentPlan: jest.fn() }))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
}))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div>loading</div> }))

const mockQuestions = getKycQuestions as jest.MockedFunction<typeof getKycQuestions>
const mockSave = saveKycAnswers as jest.MockedFunction<typeof saveKycAnswers>
const mockPlan = getKycDocumentPlan as jest.MockedFunction<typeof getKycDocumentPlan>
const mockSaveFeatures = savePaperworkVerificationFeatures as jest.MockedFunction<
    typeof savePaperworkVerificationFeatures
>

const features = { qr: true, bank: true, local: false, card: false }
const choice = (key: string, value: string | null) => ({
    key,
    kind: 'choice' as const,
    required: true,
    options: ['personal_spending', 'travel', 'under_25k', '25k_50k', 'under_1k'],
    value,
})

const cardQuestions = (): PaperworkVerificationQuestions => ({
    available: true,
    attemptId: null,
    residence: 'US',
    steps: [
        { id: 'purpose', features: ['card'], answered: false, fields: [choice('cardPurpose', 'travel')] },
        {
            id: 'money',
            features: ['card'],
            answered: false,
            fields: [choice('annualSalary', '25k_50k'), choice('expectedMonthlyVolume', 'under_1k')],
        },
        { id: 'birth', features: ['base'], answered: true, fields: [] },
        {
            id: 'phone',
            features: ['card'],
            answered: false,
            fields: [{ key: 'phone', kind: 'phone', required: true, value: null }],
        },
    ],
    firstUnanswered: 'purpose',
    progress: { done: 1, total: 4 },
})

beforeEach(() => {
    setAuthToken(`x.${btoa(JSON.stringify({ userId: 'user-a' }))}.y`)
    jest.clearAllMocks()
    mockPlan.mockResolvedValue({ available: true, features, routes: [], policyVersion: 'v1', activeAttemptId: null })
    mockSaveFeatures.mockResolvedValue({ kind: 'saved' })
})

describe('AddFeatureQuestions', () => {
    it('tracks failed-load Back and retry under add-later context without exposing errors', async () => {
        mockQuestions.mockRejectedValue(new Error('private-load-error'))
        renderWithIntl(<AddFeatureQuestions feature="bank" onBack={jest.fn()} onDone={jest.fn()} />)
        fireEvent.click(await screen.findByTestId('verify-back'))
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        const calls = jest.mocked(posthog.capture).mock.calls.filter(([event]) => event === 'control_used')
        expect(calls.map(([, p]) => [p?.flow, p?.feature, p?.screen_id, p?.control, p?.action])).toEqual([
            ['add_later', 'bank', 'add-feature', 'back', 'tap'],
            ['add_later', 'bank', 'add-feature', 'retry', 'tap'],
        ])
        await screen.findByTestId('verify-back')
        expect(JSON.stringify(jest.mocked(posthog.capture).mock.calls)).not.toContain('private-load-error')
    })

    it('asks the pickers on one screen and the typed answers on the next, never an ID check', async () => {
        mockQuestions.mockResolvedValue(cardQuestions())
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={jest.fn()} onDone={jest.fn()} />)
        expect(await screen.findByTestId('verify-pick-cardPurpose')).toBeInTheDocument()
        expect(screen.queryByText('For your card')).not.toBeInTheDocument()
        expect(mockQuestions).toHaveBeenCalledWith('card')
        expect(screen.getByTestId('verify-pick-annualSalary')).toBeInTheDocument()
        expect(screen.getByTestId('verify-pick-expectedMonthlyVolume')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-input-phone')).not.toBeInTheDocument()
        fireEvent.click(screen.getByTestId('verify-continue'))
        expect(await screen.findByTestId('verify-input-phone')).toBeInTheDocument()
        expect(screen.queryByText('For your card')).not.toBeInTheDocument()
        expect(screen.queryByTestId('verify-pick-cardPurpose')).not.toBeInTheDocument()
        // Without the address beside it, the phone keeps its country-code help and the no-spam promise.
        expect(screen.getByText('Include your country code, like +1.')).toBeInTheDocument()
        expect(screen.getByTestId('verify-phone-no-spam')).toHaveTextContent('No spam')
        expect(screen.queryByRole('group', { name: /^Step \d+ of \d+$/ })).not.toBeInTheDocument()
    })

    it('splits five dropdowns into three and two and shows a refused answer on its page', async () => {
        const questions = cardQuestions()
        questions.steps[1].fields.push(choice('sourceOfFunds', 'salary'), choice('bankMonthlyPayments', '0_4999'))
        mockQuestions.mockResolvedValue(questions)
        mockSave
            .mockResolvedValueOnce({ kind: 'saved', next: 'money' })
            .mockResolvedValueOnce({ kind: 'invalid', errors: { annualSalary: 'invalid_option' } })
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={jest.fn()} onDone={jest.fn()} />)
        await screen.findByTestId('verify-pick-annualSalary')
        expect(screen.getAllByTestId(/^verify-pick-/)).toHaveLength(3)
        fireEvent.click(screen.getByTestId('verify-continue'))
        await screen.findByTestId('verify-pick-sourceOfFunds')
        expect(screen.getAllByTestId(/^verify-pick-/)).toHaveLength(2)
        expect(mockSave).not.toHaveBeenCalled()

        fireEvent.click(screen.getByTestId('verify-continue'))
        expect(await screen.findByTestId('verify-error-annualSalary')).not.toBeEmptyDOMElement()
        expect(screen.getAllByTestId(/^verify-pick-/)).toHaveLength(3)
        expect(mockSave).toHaveBeenNthCalledWith(
            2,
            'money',
            {
                annualSalary: '25k_50k',
                expectedMonthlyVolume: 'under_1k',
                sourceOfFunds: 'salary',
                bankMonthlyPayments: '0_4999',
            },
            'card',
            'user-a'
        )
        expect(mockSaveFeatures).not.toHaveBeenCalled()
    })

    it('saves each open step for the feature in order, then adds the feature', async () => {
        mockQuestions.mockResolvedValue(cardQuestions())
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={jest.fn()} onDone={onDone} />)
        fireEvent.click(await screen.findByTestId('verify-continue'))
        fireEvent.change(await screen.findByTestId('verify-input-phone'), { target: { value: '+1 415 555 0132' } })
        expect(onDone).not.toHaveBeenCalled()
        fireEvent.click(screen.getByTestId('verify-continue'))
        await waitFor(() => expect(onDone).toHaveBeenCalled())
        expect(mockSave.mock.calls.map(([step, values, feature]) => [step, values, feature])).toEqual([
            ['purpose', { cardPurpose: 'travel' }, 'card'],
            ['money', { annualSalary: '25k_50k', expectedMonthlyVolume: 'under_1k' }, 'card'],
            ['phone', { phone: '+14155550132' }, 'card'],
        ])
        expect(mockSaveFeatures).toHaveBeenCalledWith({ ...features, card: true }, features)
    })

    it('stops at the first refused step and shows its error; the feature is not added', async () => {
        mockQuestions.mockResolvedValue(cardQuestions())
        mockSave
            .mockResolvedValueOnce({ kind: 'saved', next: 'money' })
            .mockResolvedValueOnce({ kind: 'saved', next: 'phone' })
            .mockResolvedValueOnce({ kind: 'invalid', errors: { phone: 'invalid_phone' } })
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={jest.fn()} onDone={onDone} />)
        fireEvent.click(await screen.findByTestId('verify-continue'))
        fireEvent.change(await screen.findByTestId('verify-input-phone'), { target: { value: '+1 415 5550' } })
        fireEvent.click(screen.getByTestId('verify-continue'))
        expect(await screen.findByText('Enter the full number with your country code, like +1.')).toBeInTheDocument()
        expect(onDone).not.toHaveBeenCalled()
        expect(mockSaveFeatures).not.toHaveBeenCalled()
    })

    it('Back returns to the picker screen with its answers, then leaves', async () => {
        mockQuestions.mockResolvedValue(cardQuestions())
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        const onBack = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={onBack} onDone={jest.fn()} />)
        fireEvent.click(await screen.findByTestId('verify-continue'))
        await screen.findByTestId('verify-input-phone')
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(await screen.findByTestId('verify-pick-annualSalary')).toHaveTextContent('$25,000')
        expect(onBack).not.toHaveBeenCalled()
        fireEvent.click(screen.getByTestId('verify-back'))
        expect(onBack).toHaveBeenCalled()
    })

    it('with nothing missing, adds the feature straight away', async () => {
        const answered = cardQuestions()
        answered.steps = answered.steps.map((s) => ({ ...s, answered: true }))
        mockQuestions.mockResolvedValue(answered)
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={jest.fn()} onDone={onDone} />)
        await waitFor(() => expect(onDone).toHaveBeenCalled())
        expect(mockSave).not.toHaveBeenCalled()
        expect(mockSaveFeatures).toHaveBeenCalledWith({ ...features, card: true }, features)
    })

    // API-CONTRACT-M3 section 4: Avenia's Pix account asks its own step and joins no plan
    it('pix saves its answers with feature=pix and ends without adding a plan feature', async () => {
        mockQuestions.mockResolvedValue({
            available: true,
            attemptId: null,
            residence: 'DE',
            steps: [
                {
                    id: 'phone',
                    features: ['pix'] as never,
                    answered: false,
                    fields: [{ key: 'phone', kind: 'phone', required: true, value: null }],
                },
            ],
            firstUnanswered: 'phone',
            progress: { done: 0, total: 1 },
        })
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="pix" onBack={jest.fn()} onDone={onDone} />)
        fireEvent.change(await screen.findByTestId('verify-input-phone'), { target: { value: '+49 151 2345 6789' } })
        fireEvent.click(screen.getByTestId('verify-continue'))
        await waitFor(() => expect(onDone).toHaveBeenCalled())
        expect(mockQuestions).toHaveBeenCalledWith('pix')
        expect(mockSave.mock.calls[0][2]).toBe('pix')
        expect(mockSaveFeatures).not.toHaveBeenCalled()
    })

    it('a card that owes only its application opens the card application', async () => {
        const answered = cardQuestions()
        answered.steps = answered.steps.map((s) => ({ ...s, answered: true }))
        mockQuestions.mockResolvedValue(answered)
        mockSaveFeatures.mockResolvedValue({ kind: 'card-application' })
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={jest.fn()} onDone={onDone} />)
        await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/card'))
        expect(onDone).not.toHaveBeenCalled()
        expect(screen.queryByText(/isn’t available/)).toBeNull()
    })

    it('checks the saved feature outcome again before claiming completion', async () => {
        mockPlan.mockResolvedValue({
            available: true,
            features: { ...features, card: true },
            routes: [],
            policyVersion: 'v1',
            activeAttemptId: null,
        })
        const answered = cardQuestions()
        answered.steps = []
        mockQuestions.mockResolvedValue(answered)
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={jest.fn()} onDone={onDone} />)
        await waitFor(() => expect(onDone).toHaveBeenCalled())
        expect(mockSaveFeatures).toHaveBeenCalledWith({ ...features, card: true }, features)
    })
})

describe('AddFeatureQuestions: a Bridge high-risk bank account', () => {
    it('asks the job and Bridge’s money answers, labelled, and saves them for the bank feature', async () => {
        mockQuestions.mockResolvedValue({
            available: true,
            attemptId: null,
            residence: 'PH',
            steps: [
                {
                    id: 'work',
                    features: ['bank'],
                    answered: false,
                    fields: [
                        {
                            key: 'employmentStatus',
                            kind: 'choice',
                            required: true,
                            options: ['employed'],
                            value: 'employed',
                        },
                        {
                            key: 'occupation',
                            kind: 'occupation',
                            required: true,
                            options: ['lawyer', 'software_developer_applications'],
                            value: 'lawyer',
                        },
                    ],
                },
                {
                    id: 'money',
                    features: ['bank'],
                    answered: false,
                    fields: [
                        {
                            key: 'bankMonthlyPayments',
                            kind: 'choice',
                            required: true,
                            options: ['0_4999'],
                            value: '0_4999',
                        },
                        {
                            key: 'actingAsIntermediary',
                            kind: 'choice',
                            required: true,
                            options: ['yes', 'no'],
                            value: 'no',
                        },
                    ],
                },
            ],
            firstUnanswered: 'work',
            progress: { done: 1, total: 3 },
        })
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="bank" onBack={jest.fn()} onDone={onDone} />)
        expect(await screen.findByTestId('verify-pick-occupation')).toHaveTextContent('Lawyer')
        expect(screen.getByTestId('verify-pick-bankMonthlyPayments')).toHaveTextContent('Under $5,000')
        expect(screen.getByTestId('verify-pick-actingAsIntermediary')).toHaveTextContent('Only for myself')
        fireEvent.click(screen.getByTestId('verify-continue'))
        await waitFor(() => expect(onDone).toHaveBeenCalled())
        expect(mockSave).toHaveBeenCalledWith(
            'work',
            { employmentStatus: 'employed', occupation: 'lawyer' },
            'bank',
            'user-a'
        )
        expect(mockSave).toHaveBeenCalledWith(
            'money',
            { bankMonthlyPayments: '0_4999', actingAsIntermediary: 'no' },
            'bank',
            'user-a'
        )
    })
})

describe('AddFeatureQuestions: local transfers (Manteca)', () => {
    it('asks marital status and the three declarations, sending no for each untouched toggle', async () => {
        mockQuestions.mockResolvedValue({
            available: true,
            attemptId: null,
            residence: 'AR',
            steps: [
                {
                    id: 'birth',
                    features: ['local'],
                    answered: false,
                    fields: [
                        {
                            key: 'maritalStatus',
                            kind: 'choice',
                            required: true,
                            options: ['single', 'married'],
                            value: 'married',
                        },
                    ],
                },
                {
                    id: 'declarations',
                    features: ['local'],
                    answered: false,
                    fields: ['isFatca', 'isPep', 'isFep'].map((key) => ({
                        key,
                        kind: 'toggle' as const,
                        required: true,
                        value: null,
                    })),
                },
            ],
            firstUnanswered: 'birth',
            progress: { done: 1, total: 3 },
        })
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="local" onBack={jest.fn()} onDone={onDone} />)
        expect(await screen.findByText('For local transfers')).toBeInTheDocument()
        expect(screen.getByTestId('verify-pick-maritalStatus')).toHaveTextContent('Married')
        expect(screen.queryByText('I must report to the UIF')).not.toBeInTheDocument()
        fireEvent.click(screen.getByTestId('verify-continue'))
        expect(await screen.findByText('I must report to the UIF')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('verify-toggle-isPep'))
        fireEvent.click(screen.getByTestId('verify-continue'))
        await waitFor(() => expect(onDone).toHaveBeenCalled())
        expect(mockSave).toHaveBeenCalledWith(
            'declarations',
            { isFatca: 'no', isPep: 'yes', isFep: 'no' },
            'local',
            'user-a'
        )
        expect(mockSaveFeatures).toHaveBeenCalledWith({ ...features, local: true }, features)
    })
})

// Aleks, 2026-11-14: the address step looks the same in every verification flow, whatever the
// provider or feature; the feature title heads only a step with no heading of its own
describe("AddFeatureQuestions: a step's own heading", () => {
    it('shows the address step under its own heading and description, not the feature title', async () => {
        mockQuestions.mockResolvedValue({
            available: true,
            attemptId: null,
            residence: 'BR',
            steps: [
                {
                    id: 'address',
                    features: ['local'],
                    answered: false,
                    fields: [
                        { key: 'street', kind: 'text', required: true, value: null },
                        { key: 'town', kind: 'text', required: true, value: null },
                        { key: 'postCode', kind: 'text', required: true, value: null },
                        { key: 'country', kind: 'country', required: true, locked: true, value: 'BR' },
                    ],
                },
            ],
            firstUnanswered: 'address',
            progress: { done: 1, total: 2 },
        } as PaperworkVerificationQuestions)
        renderWithIntl(<AddFeatureQuestions feature="local" onBack={jest.fn()} onDone={jest.fn()} />)
        expect(await screen.findByText(en.kyc.paperworkVerification.titles.address)).toBeInTheDocument()
        expect(screen.getByText(en.kyc.paperworkVerification.descriptions.address)).toBeInTheDocument()
        expect(screen.queryByText('For local transfers')).not.toBeInTheDocument()
    })
})

describe('AddFeatureQuestions: the US question for local transfers', () => {
    it('says up front that local transfers are not for US persons, and shows the refusal on Continue', async () => {
        mockQuestions.mockResolvedValue({
            available: true,
            attemptId: null,
            residence: 'AR',
            steps: [
                {
                    id: 'declarations',
                    features: ['local'],
                    answered: false,
                    fields: [{ key: 'isFatca', kind: 'toggle', required: true, value: null }],
                },
            ],
            firstUnanswered: 'declarations',
            progress: { done: 1, total: 2 },
        })
        mockSave.mockResolvedValue({ kind: 'invalid', errors: { isFatca: 'us_citizen_not_supported' } })
        renderWithIntl(<AddFeatureQuestions feature="local" onBack={jest.fn()} onDone={jest.fn()} />)
        expect(await screen.findByText('I’m a US citizen or tax resident')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('verify-toggle-isFatca'))
        expect(screen.getByTestId('verify-note-isFatca')).toHaveTextContent('US citizens or tax residents')
        fireEvent.click(screen.getByTestId('verify-continue'))
        expect(await screen.findByTestId('verify-error-isFatca')).toHaveTextContent('US citizens or tax residents')
        expect(screen.queryByTestId('verify-note-isFatca')).not.toBeInTheDocument()
        expect(mockSave).toHaveBeenCalledWith('declarations', { isFatca: 'yes' }, 'local', 'user-a')
    })
})

describe('AddFeatureQuestions: the API asks for a step again', () => {
    const answered = () => {
        const all = cardQuestions()
        all.steps = all.steps.map((s) => ({ ...s, answered: true }))
        return all
    }

    it('asks the step the card application names even when the read says answered (a refused job title)', async () => {
        const questions = answered()
        questions.steps[1] = { ...questions.steps[1], answered: true }
        mockQuestions.mockResolvedValue({
            ...questions,
            steps: [
                ...questions.steps,
                {
                    id: 'work',
                    features: ['card'],
                    answered: true,
                    fields: [
                        { key: 'occupation', kind: 'occupation', required: true, options: ['lawyer'], value: null },
                    ],
                },
            ],
        })
        renderWithIntl(<AddFeatureQuestions feature="card" requiredStep="work" onBack={jest.fn()} onDone={jest.fn()} />)
        expect(await screen.findByTestId('verify-pick-occupation')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-pick-cardPurpose')).not.toBeInTheDocument()
    })

    it('saving the feature refused for a missing step shows that step', async () => {
        mockQuestions.mockResolvedValue(answered())
        mockSaveFeatures.mockResolvedValueOnce({ kind: 'questions-missing', step: 'money' })
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={jest.fn()} onDone={onDone} />)
        expect(await screen.findByTestId('verify-pick-annualSalary')).toBeInTheDocument()
        expect(onDone).not.toHaveBeenCalled()
    })

    it('stops on the failure screen instead of looping when the same step stays missing', async () => {
        mockQuestions.mockResolvedValue({ ...answered(), steps: [] })
        mockSaveFeatures.mockResolvedValue({ kind: 'questions-missing', step: 'money' })
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={jest.fn()} onDone={jest.fn()} />)
        expect(await screen.findByText('We couldn’t load this')).toBeInTheDocument()
        expect(mockSaveFeatures).toHaveBeenCalledTimes(2)
    })

    it('a user the server keeps on today’s flow leaves the screen', async () => {
        mockQuestions.mockResolvedValue(cardQuestions())
        mockSave.mockResolvedValue({ kind: 'conflict', code: 'existing_verification' })
        const onBack = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="card" onBack={onBack} onDone={jest.fn()} />)
        fireEvent.click(await screen.findByTestId('verify-continue'))
        await waitFor(() => expect(onBack).toHaveBeenCalled())
    })
})

describe('AddFeatureFlow', () => {
    // Smoke test 30 Nov (TASK-25133): every question screen of the ID check has the close that leaves the flow.
    it('a later question screen has the close; Exit in "Exit for now?" leaves, the saved screen stays saved', async () => {
        mockQuestions.mockResolvedValue(cardQuestions())
        mockSave.mockResolvedValue({ kind: 'saved', next: 'phone' })
        const onExit = jest.fn()
        renderWithIntl(<AddFeatureFlow feature="card" onExit={onExit} />)
        fireEvent.click(await screen.findByTestId('verify-continue'))
        expect(await screen.findByTestId('verify-input-phone')).toBeInTheDocument()
        // the picker screen saved on Continue, before the phone screen opened
        const saves = mockSave.mock.calls.length
        expect(saves).toBeGreaterThan(0)
        // add-later shows no step dots: the close still takes the top bar's third column, the right corner
        const close = screen.getByTestId('verify-id-exit')
        expect(close.closest('[data-verify-top-bar]')?.children[2]).toContainElement(close)

        fireEvent.click(close)
        fireEvent.click(within(screen.getByTestId('verify-id-exit-drawer')).getByTestId('verify-id-exit-confirm'))
        expect(onExit).toHaveBeenCalledTimes(1)
        expect(mockSave).toHaveBeenCalledTimes(saves)
        expect(mockSaveFeatures).not.toHaveBeenCalled()
    })

    // PR review (TASK-25133): an Exit during the last save left the page, and the save's outcome still pushed on.
    it('the close does not leave while a save runs, as Back does not', async () => {
        mockQuestions.mockResolvedValue(cardQuestions())
        let finishPhone!: (outcome: Awaited<ReturnType<typeof saveKycAnswers>>) => void
        mockSave.mockImplementation(async (step) =>
            step === 'phone'
                ? new Promise((resolve) => {
                      finishPhone = resolve
                  })
                : { kind: 'saved', next: 'phone' }
        )
        const onExit = jest.fn()
        renderWithIntl(<AddFeatureFlow feature="card" onExit={onExit} />)
        fireEvent.click(await screen.findByTestId('verify-continue'))
        fireEvent.change(await screen.findByTestId('verify-input-phone'), { target: { value: '+1 415 555 0132' } })
        fireEvent.click(screen.getByTestId('verify-continue'))
        await waitFor(() => expect(mockSave.mock.calls.map(([step]) => step)).toContain('phone'))

        fireEvent.click(screen.getByTestId('verify-id-exit'))
        fireEvent.click(within(screen.getByTestId('verify-id-exit-drawer')).getByTestId('verify-id-exit-confirm'))
        expect(onExit).not.toHaveBeenCalled()

        await act(async () => finishPhone({ kind: 'saved', next: null }))
        await waitFor(() => expect(mockSaveFeatures).toHaveBeenCalled())
        expect(onExit).not.toHaveBeenCalled()
    })

    it('returns to the feature entry for ready without claiming onboarding is running', async () => {
        mockQuestions.mockResolvedValue({ ...cardQuestions(), steps: [] })
        mockSaveFeatures.mockResolvedValue({ kind: 'ready' })
        const onExit = jest.fn()
        renderWithIntl(<AddFeatureFlow feature="bank" onExit={onExit} />)
        await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1))
        expect(screen.queryByRole('heading', { name: 'Bank account setup in progress' })).not.toBeInTheDocument()
    })
    it('ends on the provider status for a bank account and returns where the user came from', async () => {
        mockQuestions.mockResolvedValue({ ...cardQuestions(), steps: [] })
        const onExit = jest.fn()
        renderWithIntl(<AddFeatureFlow feature="bank" onExit={onExit} />)
        expect(await screen.findByRole('heading', { name: 'Bank account setup in progress' })).toBeInTheDocument()
        expect(screen.getByText('We’ll let you know when your bank account is ready.')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('verify-feature-done'))
        expect(onExit).toHaveBeenCalled()
        expect(jest.mocked(posthog.capture).mock.calls.filter(([event]) => event === 'control_used')).toEqual([
            [
                'control_used',
                expect.objectContaining({
                    flow: 'add_later',
                    residence: 'US',
                    feature: 'bank',
                    screen_id: 'feature-ready',
                    control: 'done',
                    action: 'tap',
                }),
            ],
        ])
        expect(JSON.stringify(jest.mocked(posthog.capture).mock.calls)).not.toContain('private-ready-value')
    })
})

// Slava, 2026-10-29: the nationality is a birth-step question like any other, asked under the feature's heading.
describe('AddFeatureQuestions: the nationality on the birth step', () => {
    const withNationality = (): PaperworkVerificationQuestions => ({
        available: true,
        attemptId: null,
        residence: 'DE',
        steps: [
            {
                id: 'birth',
                features: ['base'],
                answered: false,
                fields: [{ key: 'nationality', kind: 'country', required: true, value: 'DE' }],
            },
        ],
        firstUnanswered: 'birth',
        progress: { done: 1, total: 2 },
    })

    it('arrives filled without a bank account heading, and Continue saves it', async () => {
        mockQuestions.mockResolvedValue(withNationality())
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="bank" onBack={jest.fn()} onDone={onDone} />)
        expect(await screen.findByTestId('verify-pick-nationality')).toHaveTextContent('Germany')
        expect(screen.queryByText('For your bank account')).not.toBeInTheDocument()
        fireEvent.click(screen.getByTestId('verify-continue'))
        await waitFor(() => expect(onDone).toHaveBeenCalled())
        expect(mockSave).toHaveBeenCalledWith('birth', { nationality: 'DE' }, 'bank', 'user-a')
    })
})

describe('AddFeatureQuestions: a saved tax number', () => {
    const withTax = (): PaperworkVerificationQuestions => ({
        available: true,
        attemptId: null,
        residence: 'AR',
        steps: [
            {
                id: 'tax',
                features: ['base'],
                answered: true,
                fields: [
                    { key: 'taxId', kind: 'taxId', required: true, format: 'cuit', value: '•••• 1234', masked: true },
                ],
            },
        ],
        firstUnanswered: null,
        progress: { done: 2, total: 2 },
    })

    it('shows as saved and is never sent back', async () => {
        mockQuestions.mockResolvedValue(withTax())
        const onDone = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="local" requiredStep="tax" onBack={jest.fn()} onDone={onDone} />)
        const input = await screen.findByTestId('verify-input-taxId')
        expect(input).toHaveValue('•••• 1234')
        expect(input).toHaveAttribute('readonly')
        fireEvent.click(screen.getByTestId('verify-continue'))
        await waitFor(() => expect(onDone).toHaveBeenCalled())
        expect(mockSave).not.toHaveBeenCalled()
    })

    it('can be replaced by typing a new number', async () => {
        mockQuestions.mockResolvedValue(withTax())
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        renderWithIntl(<AddFeatureQuestions feature="local" requiredStep="tax" onBack={jest.fn()} onDone={jest.fn()} />)
        fireEvent.click(await screen.findByTestId('verify-tax-replace'))
        const input = screen.getByTestId('verify-input-taxId')
        expect(input).toHaveValue('')
        expect(input).not.toHaveAttribute('readonly')
        fireEvent.change(input, { target: { value: '20123456786' } })
        fireEvent.click(screen.getByTestId('verify-continue'))
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('tax', { taxId: '20-12345678-6' }, 'local', 'user-a'))
    })

    // PR review (TASK-25133): the session draft never keeps the tax number, so "Exit for now?" says so when it is typed
    it('"Exit for now?" says saved for the saved or emptied number, not for a typed one, which Exit leaves at once', async () => {
        mockQuestions.mockResolvedValue(withTax())
        const onBack = jest.fn()
        renderWithIntl(<AddFeatureQuestions feature="local" requiredStep="tax" onBack={onBack} onDone={jest.fn()} />)
        await screen.findByTestId('verify-input-taxId')
        const openExit = () => {
            fireEvent.click(screen.getByTestId('verify-id-exit'))
            return within(screen.getByTestId('verify-id-exit-drawer'))
        }
        const saved = 'You can pick up where you left off later. Your progress is saved.'
        expect(openExit().getByText(saved)).toBeVisible()
        fireEvent.click(screen.getByTestId('verify-id-exit-stay'))
        fireEvent.click(screen.getByTestId('verify-tax-replace'))
        expect(openExit().getByText(saved)).toBeVisible()
        fireEvent.click(screen.getByTestId('verify-id-exit-stay'))

        fireEvent.change(screen.getByTestId('verify-input-taxId'), { target: { value: '20123456786' } })
        const drawer = openExit()
        expect(drawer.getByText("Your answers here aren't saved yet.")).toBeVisible()
        fireEvent.click(drawer.getByTestId('verify-id-exit-confirm'))
        expect(onBack).toHaveBeenCalledTimes(1)
        expect(mockSave).not.toHaveBeenCalled()
    })
})

describe("Avenia's CPF record step after a data rejection", () => {
    // A made-up CPF with valid check digits; peanut-ui is public.
    const cpfRecord = (fields: PaperworkVerificationQuestions['steps'][number]['fields']) => ({
        available: true,
        attemptId: null,
        residence: 'BR',
        steps: [{ id: 'cpfRecord' as const, features: [], answered: false, fields }],
        firstUnanswered: 'cpfRecord' as const,
        progress: { done: 1, total: 2 },
    })
    const maskedCpf = {
        key: 'taxId',
        kind: 'taxId' as const,
        required: true,
        format: 'cpf' as const,
        value: '•••• 7735',
        masked: true,
    }
    const fullName = { key: 'fullName', kind: 'text' as const, required: true, value: 'Ana Souza' }

    it('a name mismatch asks the CPF and the name, prefilled; the name is sent, the masked CPF only when retyped', async () => {
        mockQuestions.mockResolvedValue(cpfRecord([maskedCpf, fullName]))
        mockSave.mockResolvedValue({ kind: 'saved', next: null })
        const onDone = jest.fn()
        renderWithIntl(
            <AddFeatureQuestions feature="pix" requiredStep="cpfRecord" onBack={jest.fn()} onDone={onDone} />
        )
        expect(await screen.findByText(en.kyc.paperworkVerification.cpfRecord.title.name)).toBeInTheDocument()
        expect(screen.getByText(en.kyc.paperworkVerification.cpfRecord.description.name)).toBeInTheDocument()
        // the saved CPF reads in its own shape, by its last four digits
        expect(screen.getByTestId('verify-input-taxId')).toHaveValue('XXX.XXX.X77-35')
        const name = screen.getByTestId('verify-input-fullName')
        expect(name).toHaveValue('Ana Souza')
        fireEvent.change(name, { target: { value: 'Ana Maria Souza' } })
        fireEvent.click(screen.getByTestId('verify-continue'))
        await waitFor(() =>
            expect(mockSave).toHaveBeenCalledWith('cpfRecord', { fullName: 'Ana Maria Souza' }, 'pix', 'user-a')
        )
        await waitFor(() => expect(onDone).toHaveBeenCalled())
    })

    it('an irregular CPF asks the CPF again, and a second try within a day says so in a callout', async () => {
        mockQuestions.mockResolvedValue(cpfRecord([{ ...maskedCpf, value: null, masked: undefined }]))
        mockSave.mockResolvedValue({ kind: 'conflict', code: 'retry_later' })
        const onDone = jest.fn()
        renderWithIntl(
            <AddFeatureQuestions feature="pix" requiredStep="cpfRecord" onBack={jest.fn()} onDone={onDone} />
        )
        expect(await screen.findByText(en.kyc.paperworkVerification.cpfRecord.title.status)).toBeInTheDocument()
        expect(screen.queryByTestId('verify-input-fullName')).not.toBeInTheDocument()
        fireEvent.change(screen.getByTestId('verify-input-taxId'), { target: { value: '11144477735' } })
        fireEvent.click(screen.getByTestId('verify-continue'))
        expect(await screen.findByTestId('verify-form-error')).toHaveTextContent(
            en.kyc.paperworkVerification.cpfRecord.retryLater
        )
        // the wait stays on the form: the questions are not read again
        expect(mockQuestions).toHaveBeenCalledTimes(1)
        expect(mockSave).toHaveBeenCalledWith('cpfRecord', { taxId: '111.444.777-35' }, 'pix', 'user-a')
        expect(onDone).not.toHaveBeenCalled()
    })
})
