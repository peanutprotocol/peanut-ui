import { normalizeResidence } from '@/utils/residence-profile'
/**
 * DynamicBankAccountForm — the existing-account branch (Chip round 9).
 *
 * With `onExistingAccount` (withdraw flow) a typed account that matches a
 * saved one short-circuits: the handler receives the saved account and no
 * add/`onSuccess` runs. WITHOUT the handler (claim flow) submission proceeds
 * to `onSuccess` — the old unconditional short-circuit hijacked claim users
 * into the withdraw flow, which dead-ended on its no-amount guard; the
 * backend add is idempotent for the same user's account, so falling through
 * is safe.
 *
 * The same number with another routing number is not the saved account: it is
 * a correction, and it goes to the API (TASK-23891).
 */
import React from 'react'
import { render, act, screen, fireEvent, waitFor } from '@testing-library/react'
import { maskReplayAttribute } from '@/utils/replay-privacy'

// ---------- module-level mocks ----------

jest.mock('next/navigation', () => ({
    useParams: () => ({}),
    useSearchParams: () => ({ get: () => null }),
}))

jest.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: (ns: string) => {
        const t = (key: string) => `${ns}.${key}`
        t.rich = (key: string) => `${ns}.${key}`
        return t
    },
}))

// Where the user lives, as /users/me reports it. Nobody by default.
let mockResidence: { declared: string | null; declaredSecond: string | null; verified: string | null } | undefined
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { fullName: 'John Doe', email: 'john@doe.co' }, residence: normalizeResidence(mockResidence) },
    }),
}))

jest.mock('@/hooks/useSendFlowOrigin', () => ({
    useSendFlowOrigin: () => ({ isFromSendFlow: false }),
}))

const SAVED_US_ACCOUNT: {
    id: string
    identifier: string
    routingNumber: string
    type: string
    details: { countryCode: string; accountOwnerName?: string }
} = {
    id: 'acct-1',
    identifier: '123456789',
    routingNumber: '021000021',
    type: 'us',
    details: { countryCode: 'USA' },
}
// 'loading' / 'failed': the profile is the copy saved on the device, which holds no bank accounts
let mockSavedStatus: 'ready' | 'loading' | 'failed' = 'ready'
jest.mock('@/hooks/useSavedAccounts', () => ({
    __esModule: true,
    default: () =>
        mockSavedStatus === 'ready' ? { status: 'ready', accounts: [SAVED_US_ACCOUNT] } : { status: mockSavedStatus },
}))

// `getBicFromIban` runs for real: it reads a table bundled with the app, so the
// the provider check is a network call
const mockValidateBankAccount = jest.fn(async (_account: string) => true)
jest.mock('@/utils/bridge-accounts.utils', () => ({
    ...jest.requireActual('@/utils/bridge-accounts.utils'),
    validateBankAccount: (account: string) => mockValidateBankAccount(account),
}))

const mockScrollClear = jest.fn()
jest.mock('@/utils/bottom-nav-clearance.utils', () => ({
    scrollClearOfBottomNav: (element: unknown) => mockScrollClear(element),
}))

const mockReadClipboard = jest.fn()
jest.mock('@/utils/clipboard-extract.utils', () => ({
    ...jest.requireActual('@/utils/clipboard-extract.utils'),
    readClipboard: () => mockReadClipboard(),
}))

jest.mock('@/components/0_Bruddle/Toast', () => ({
    useToast: () => ({ info: jest.fn(), error: jest.fn(), success: jest.fn(), warning: jest.fn() }),
}))

// What the app knows about the person's own payout details. Nothing by
// default, so every test above this line sees the form as it was before
// prefill existed — which is also the behaviour a user with no known details
// gets in production.
type MockOwnIdentity = {
    ownerName: string | null
    address: {
        street: string
        city: string
        state: string
        postalCode: string
        countryCode: string | null
    } | null
    isLoading: boolean
}
const NOTHING_KNOWN: MockOwnIdentity = { ownerName: null, address: null, isLoading: false }
let mockOwnIdentity: MockOwnIdentity = NOTHING_KNOWN
jest.mock('@/hooks/useOwnAccountIdentity', () => ({
    useOwnAccountIdentity: () => mockOwnIdentity,
}))

// The two capture surfaces anything under this form could reach. Held by value
// so a test can assert the address never reached either.
const mockPosthogCapture = jest.fn()
const mockSentryCapture = jest.fn()
const mockSentryBreadcrumb = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockPosthogCapture(...args), identify: jest.fn() },
}))
jest.mock('@sentry/nextjs', () => ({
    captureException: (...args: unknown[]) => mockSentryCapture(...args),
    captureMessage: (...args: unknown[]) => mockSentryCapture(...args),
    addBreadcrumb: (...args: unknown[]) => mockSentryBreadcrumb(...args),
    setUser: jest.fn(),
    withScope: (fn: (scope: unknown) => void) =>
        fn({ setTag: jest.fn(), setContext: jest.fn(), setLevel: jest.fn(), setExtra: jest.fn() }),
}))

jest.mock('@/components/Global/PeanutActionDetailsCard', () => ({
    __esModule: true,
    default: () => null,
}))

jest.mock('@/components/0_Bruddle/BaseSelect', () => ({
    __esModule: true,
    default: () => null,
}))

import { DynamicBankAccountForm, type DynamicBankAccountFormHandle } from '../DynamicBankAccountForm'

// ---------- helpers ----------

// complete, valid US bank details — matches SAVED_US_ACCOUNT's identifier
const US_INITIAL_DATA = {
    accountOwnerName: 'John Doe',
    firstName: 'John',
    lastName: 'Doe',
    email: 'john@doe.co',
    accountNumber: '123456789',
    routingNumber: '021000021', // valid ABA checksum
    street: '1 Main St',
    city: 'New York',
    state: 'NY',
    postalCode: '10001',
    addressCountry: 'US',
}

const renderForm = (props: {
    onSuccess: jest.Mock
    onExistingAccount?: (account: unknown) => void
    refusedAccountId?: string
    flow: 'claim' | 'withdraw'
    initialData?: Partial<typeof US_INITIAL_DATA>
}) => {
    const ref = React.createRef<{ handleSubmit: () => void }>()
    render(
        <DynamicBankAccountForm
            ref={ref}
            country="USA"
            flow={props.flow}
            initialData={{ ...US_INITIAL_DATA, ...props.initialData }}
            error={null}
            onSuccess={props.onSuccess}
            onExistingAccount={props.onExistingAccount}
            refusedAccountId={props.refusedAccountId}
        />
    )
    return ref
}

beforeEach(() => {
    jest.clearAllMocks()
    mockValidateBankAccount.mockResolvedValue(true)
    mockOwnIdentity = NOTHING_KNOWN
    mockResidence = undefined
    mockSavedStatus = 'ready'
})

// ---------- tests ----------

describe('DynamicBankAccountForm — existing-account branch (Chip round 9)', () => {
    it('withdraw flow: Continue waits for /users/me, which holds the saved accounts it matches against', () => {
        mockSavedStatus = 'loading'
        renderForm({ flow: 'withdraw', onSuccess: jest.fn(), onExistingAccount: jest.fn() })
        const cta = screen.getByTestId('bank-form-cta').querySelector('button[type="submit"]')!
        expect(cta).toBeDisabled()
        // the button's own spinner: the existing loader, no new state on screen
        expect(cta.querySelector('[role="status"]')).not.toBeNull()
    })

    it('claim flow: Continue does not wait, it matches no saved account', () => {
        mockSavedStatus = 'loading'
        renderForm({ flow: 'claim', onSuccess: jest.fn() })
        const cta = screen.getByTestId('bank-form-cta').querySelector('button[type="submit"]')!
        expect(cta.querySelector('[role="status"]')).toBeNull()
    })

    it('withdraw flow: a failed /users/me keeps Continue off, says what to do, and posts nothing', async () => {
        mockSavedStatus = 'failed'
        const onSuccess = jest.fn(async () => ({}))
        const onExistingAccount = jest.fn()
        const ref = renderForm({ flow: 'withdraw', onSuccess, onExistingAccount })
        const cta = screen.getByTestId('bank-form-cta')
        expect(cta.querySelector('button[type="submit"]')).toBeDisabled()
        expect(cta).toHaveTextContent('global.backendErrorScreen.slowDescription')
        expect(cta).toHaveTextContent('global.backendErrorScreen.tryAgain')

        await act(async () => {
            ref.current!.handleSubmit()
        })
        expect(onSuccess).not.toHaveBeenCalled()
        expect(onExistingAccount).not.toHaveBeenCalled()
    })

    it('withdraw flow: a typed account that already exists goes to onExistingAccount, never onSuccess', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const onExistingAccount = jest.fn()
        const ref = renderForm({ flow: 'withdraw', onSuccess, onExistingAccount })

        await act(async () => {
            ref.current!.handleSubmit()
        })

        expect(onExistingAccount).toHaveBeenCalledWith(expect.objectContaining({ identifier: '123456789' }))
        expect(onSuccess).not.toHaveBeenCalled()
    })

    it('withdraw flow: the saved number with a corrected routing number goes to the API, not the saved account', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const onExistingAccount = jest.fn()
        // valid ABA checksum, another bank than the saved account's
        const ref = renderForm({
            flow: 'withdraw',
            onSuccess,
            onExistingAccount,
            initialData: { routingNumber: '026009593' },
        })

        await act(async () => {
            ref.current!.handleSubmit()
        })

        expect(onExistingAccount).not.toHaveBeenCalled()
        expect(onSuccess).toHaveBeenCalledTimes(1)
        expect(onSuccess).toHaveBeenCalledWith(
            expect.objectContaining({ accountNumber: '123456789', routingNumber: '026009593' }),
            expect.anything()
        )
    })

    // the API repairs or replaces it; selecting it again would pay the refused details (TASK-22271)
    it('withdraw flow: a saved account whose details were refused goes to the API when typed again', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const onExistingAccount = jest.fn()
        const ref = renderForm({ flow: 'withdraw', onSuccess, onExistingAccount, refusedAccountId: 'acct-1' })

        await act(async () => {
            ref.current!.handleSubmit()
        })

        expect(onExistingAccount).not.toHaveBeenCalled()
        expect(onSuccess).toHaveBeenCalledWith(
            expect.objectContaining({ accountNumber: '123456789' }),
            expect.anything()
        )
    })

    it('claim flow (no handler): an already-saved account proceeds to onSuccess instead of navigating', async () => {
        // the backend add is idempotent for the same user's account — the old
        // unconditional short-circuit pushed claim users into the withdraw
        // flow's no-amount dead end
        const onSuccess = jest.fn(async () => ({}))
        const ref = renderForm({ flow: 'claim', onSuccess })

        await act(async () => {
            ref.current!.handleSubmit()
        })

        expect(onSuccess).toHaveBeenCalledTimes(1)
        expect(onSuccess).toHaveBeenCalledWith(
            expect.objectContaining({ accountNumber: '123456789' }),
            expect.objectContaining({ accountNumber: '123456789' })
        )
    })
})

const CO_INITIAL_DATA = {
    accountOwnerName: 'Ana Gomez',
    accountNumber: '12345678910',
    documentType: 'cc',
    documentNumber: '1234567890',
    bankCode: '1007',
    accountCategory: 'savings',
    phoneNumber: '+573001234567',
}

describe('DynamicBankAccountForm — the Colombian corridor', () => {
    it('sends the document, bank code, account type and phone, and no address', async () => {
        const onSuccess = jest.fn(async (_payload: unknown, _rawData: unknown) => ({}))
        const ref = React.createRef<{ handleSubmit: () => void }>()
        render(
            <DynamicBankAccountForm
                ref={ref}
                country="CO"
                flow="withdraw"
                initialData={CO_INITIAL_DATA}
                error={null}
                onSuccess={onSuccess}
            />
        )

        await act(async () => {
            ref.current!.handleSubmit()
        })

        expect(onSuccess).toHaveBeenCalledTimes(1)
        const payload = onSuccess.mock.calls[0][0] as unknown as Record<string, unknown>
        expect(payload).toMatchObject({
            accountType: 'co_bank_transfer',
            accountNumber: '12345678910',
            countryCode: 'CO',
            documentType: 'cc',
            documentNumber: '1234567890',
            bankCode: '1007',
            accountCategory: 'savings',
            phoneNumber: '+573001234567',
        })
        expect(payload.address).toBeUndefined()
    })

    it('refuses a phone number from another country', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const ref = React.createRef<{ handleSubmit: () => void }>()
        render(
            <DynamicBankAccountForm
                ref={ref}
                country="CO"
                flow="withdraw"
                initialData={{ ...CO_INITIAL_DATA, phoneNumber: '+5215512345678' }}
                error={null}
                onSuccess={onSuccess}
            />
        )

        await act(async () => {
            ref.current!.handleSubmit()
        })

        expect(onSuccess).not.toHaveBeenCalled()
    })
})

const GB_INITIAL_DATA = {
    accountOwnerName: 'Jane Smith',
    accountNumber: '12345678', // 8 digits
    sortCode: '123456',
    street: '10 Downing St',
    city: 'London',
    postalCode: 'SW1A 2AA',
}

describe('DynamicBankAccountForm — the UK corridor sends a beneficiary address', () => {
    it('includes the address (no state) in the payload so the provider body is complete', async () => {
        const onSuccess = jest.fn(async (_payload: unknown, _rawData: unknown) => ({}))
        const ref = React.createRef<{ handleSubmit: () => void }>()
        render(
            <DynamicBankAccountForm
                ref={ref}
                country="GBR"
                flow="withdraw"
                initialData={GB_INITIAL_DATA}
                error={null}
                onSuccess={onSuccess}
            />
        )

        await act(async () => {
            ref.current!.handleSubmit()
        })

        expect(onSuccess).toHaveBeenCalledTimes(1)
        const payload = onSuccess.mock.calls[0][0] as unknown as Record<string, unknown>
        expect(payload).toMatchObject({
            accountType: 'gb',
            address: {
                street: '10 Downing St',
                city: 'London',
                postalCode: 'SW1A 2AA',
                country: 'GBR',
            },
        })
    })
})

// ---------- the IBAN corridor: the BIC follows the IBAN ----------

// Real, checksum-valid IBANs. The bundled table knows the two German banks and
// has no data for Italy (nor PT/IE/LT…), which is the gap the required field covers.
const DE_IBAN = 'DE89370400440532013000'
const IT_IBAN = 'IT60X0542811101000000123456'

const IBAN_INITIAL_DATA = {
    accountOwnerName: 'Anna Rossi',
    street: '1 Via Roma',
    city: 'Rome',
    postalCode: '00100',
}

const renderIbanForm = (onSuccess: jest.Mock, country = 'DEU') => {
    const ref = React.createRef<{ handleSubmit: () => void }>()
    const view = render(
        <DynamicBankAccountForm
            ref={ref}
            country={country}
            flow="withdraw"
            initialData={IBAN_INITIAL_DATA}
            error={null}
            onSuccess={onSuccess}
        />
    )
    return { ref, ...view }
}

const ibanInput = () => document.getElementById('bank-accountNumber') as HTMLInputElement
const bicInput = () => document.getElementById('bank-bic') as HTMLInputElement | null

const typeIban = async (value: string, { blur }: { blur: boolean }) => {
    await act(async () => {
        fireEvent.change(ibanInput(), { target: { value } })
    })
    if (blur) {
        await act(async () => {
            fireEvent.blur(ibanInput())
        })
    }
}

const submitWithEnter = async (container: HTMLElement) => {
    await act(async () => {
        fireEvent.submit(container.querySelector('form')!)
    })
}

const payloadOf = (onSuccess: jest.Mock) => onSuccess.mock.calls[0][0] as Record<string, unknown>

describe('DynamicBankAccountForm — a SEPA IBAN is asked for on its own', () => {
    /*
     * The form used to ask for a BIC with every IBAN, and derived one where it
     * could. It asks for neither now: Regulation (EU) 260/2012 removed the BIC
     * from SEPA euro transfers in 2014 domestically and 2016 cross-border, and
     * the provider accepts an IBAN account without one. A field nobody needs is
     * a field that can be wrong, and a derived BIC was wrong silently.
     */
    it('shows no BIC field for an IBAN, and sends none', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const { container } = renderIbanForm(onSuccess)
        expect(bicInput()).not.toBeInTheDocument()

        await typeIban(DE_IBAN, { blur: true })
        expect(bicInput()).not.toBeInTheDocument()

        await submitWithEnter(container)
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        const payload = payloadOf(onSuccess)
        expect(payload).toMatchObject({ accountType: 'iban', accountNumber: DE_IBAN, countryCode: 'DEU' })
        expect(payload).not.toHaveProperty('bic')
    })

    it('an IBAN no table could ever have known submits just as well', async () => {
        // The Italian bank behind this IBAN was in none of the tables the form
        // used to carry, so this case could not be submitted without the user
        // finding a BIC by hand. Now it needs nothing.
        const onSuccess = jest.fn(async () => ({}))
        const { container } = renderIbanForm(onSuccess, 'ITA')

        await typeIban(IT_IBAN, { blur: true })
        expect(bicInput()).not.toBeInTheDocument()

        await submitWithEnter(container)
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).not.toHaveProperty('bic')
    })

    it('shows the API error and stops, if the API still demands a BIC', async () => {
        // The API drops its "Valid BIC is required for IBAN accounts" rejection
        // in the change that pairs with this one, and the UI must deploy after
        // it. Should the two ever be the wrong way round, the submit has to end
        // in a readable error rather than a crash or a retry loop.
        const onSuccess = jest.fn(async () => ({ error: 'Valid BIC is required for IBAN accounts' }))
        const { container } = renderIbanForm(onSuccess)

        await typeIban(DE_IBAN, { blur: true })
        await submitWithEnter(container)

        expect(await screen.findByText('Valid BIC is required for IBAN accounts')).toBeInTheDocument()
        expect(onSuccess).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(screen.getByRole('button', { name: /continue|review/i })).toBeEnabled())
    })

    it('brings the submit button clear of the nav once the form can be submitted', async () => {
        const onSuccess = jest.fn(async () => ({}))
        renderIbanForm(onSuccess)
        expect(mockScrollClear).not.toHaveBeenCalled()

        await typeIban(DE_IBAN, { blur: true })
        await waitFor(() => expect(screen.getByRole('button', { name: /continue|review/i })).toBeEnabled())

        // the error sits above the button, so the button ends the form
        const cta = screen.getByTestId('bank-form-cta')
        expect(mockScrollClear).toHaveBeenCalledWith(cta)
        expect(cta.lastElementChild?.tagName).toBe('BUTTON')
    })
})

describe('DynamicBankAccountForm — tap-to-paste', () => {
    const pasteButtonFor = (input: HTMLElement) =>
        input.closest('.relative')!.parentElement!.querySelector('button[aria-label="withdraw.bankForm.pasteAria"]')!

    it('pasting an IBAN validates it and enables Continue with no manual blur', async () => {
        mockReadClipboard.mockResolvedValue({ ok: true, text: `IBAN: ${DE_IBAN}` })
        const onSuccess = jest.fn(async () => ({}))
        const { container } = renderIbanForm(onSuccess)
        const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement
        expect(submit).toBeDisabled()

        await act(async () => {
            fireEvent.click(pasteButtonFor(ibanInput()))
        })

        await waitFor(() => expect(ibanInput().value).toBe(DE_IBAN))
        expect(mockValidateBankAccount).toHaveBeenCalledWith(DE_IBAN)
        await waitFor(() => expect(submit).toBeEnabled())

        await act(async () => {
            fireEvent.click(submit)
        })
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).toMatchObject({ accountNumber: DE_IBAN })
    })

    it('pasting an invalid IBAN shows the error at once', async () => {
        mockReadClipboard.mockResolvedValue({ ok: true, text: 'DE00000000000000000000' })
        renderIbanForm(jest.fn(async () => ({})))

        await act(async () => {
            fireEvent.click(pasteButtonFor(ibanInput()))
        })

        expect(await screen.findByText('withdraw.bankForm.ibanInvalid')).toBeInTheDocument()
    })
})

/**
 * The euro area entered with NO country (QA round 2, Q2).
 *
 * The withdraw flow stopped asking which euro country the bank is in — a
 * Revolut or Wise customer does not know. The form is reached with the SEPA
 * destination instead of a country, and the IBAN answers the question.
 *
 * That makes the form the ONLY place an IBAN we cannot pay is refused, which
 * is the one way this change could make things worse. These pin it.
 */
describe('DynamicBankAccountForm — the euro area, entered with no country', () => {
    it('refuses an IBAN the provider does not support, naming what to do instead', async () => {
        mockValidateBankAccount.mockResolvedValue(false)
        const onSuccess = jest.fn(async () => ({}))
        const { container } = renderIbanForm(onSuccess, 'SEPA')

        await typeIban(DE_IBAN, { blur: true })
        await submitWithEnter(container)

        expect(await screen.findByText('withdraw.bankForm.ibanUnsupported')).toBeInTheDocument()
        // nothing reaches the provider: the refusal happens here, not later
        expect(onSuccess).not.toHaveBeenCalled()
    })

    it('a supported IBAN submits with the country read off the IBAN, not off a country step', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const { container } = renderIbanForm(onSuccess, 'SEPA')

        await typeIban(DE_IBAN, { blur: true })
        await submitWithEnter(container)

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).toEqual(
            expect.objectContaining({
                accountType: 'iban',
                accountNumber: DE_IBAN,
                countryCode: 'DEU',
            })
        )
    })
})

/**
 * A Polish account number, typed as the bank prints it (TASK-25794).
 *
 * Polish banks print the account number as 26 digits, the IBAN without its
 * "PL". The form called that invalid and gave no hint why. And it checked the
 * fields on blur only, so Continue stayed grey while the cursor was still in
 * the last field, and the first tap on it was lost.
 */
describe('DynamicBankAccountForm — a Polish account number without "PL"', () => {
    // the ECBS example Polish IBAN, a public sample
    const PL_NRB = '61109010140000071219812874'

    it('gets the "PL" in the field, and the provider gets the full IBAN', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const { container } = renderIbanForm(onSuccess, 'SEPA')

        await typeIban(PL_NRB, { blur: true })
        expect(ibanInput().value).toBe(`PL${PL_NRB}`)

        await submitWithEnter(container)
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).toMatchObject({ accountNumber: `PL${PL_NRB}`, countryCode: 'POL' })
    })

    it('a submit with Enter before leaving the field still sends the full IBAN', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const { container } = renderIbanForm(onSuccess, 'SEPA')

        await typeIban(PL_NRB, { blur: false })
        await submitWithEnter(container)

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).toMatchObject({ accountNumber: `PL${PL_NRB}`, countryCode: 'POL' })
        expect(mockValidateBankAccount).toHaveBeenCalledWith(`PL${PL_NRB}`)
    })

    it('digits that are no Polish account number say an IBAN starts with letters', async () => {
        renderIbanForm(
            jest.fn(async () => ({})),
            'SEPA'
        )

        await typeIban('370400440532013000', { blur: true })

        expect(await screen.findByText('withdraw.bankForm.ibanCountryLetters')).toBeInTheDocument()
        expect(mockValidateBankAccount).not.toHaveBeenCalled()
    })
})

describe('DynamicBankAccountForm — Continue follows the typing, not the blur', () => {
    const submitButton = () => screen.getByRole('button', { name: /continue|review/i })

    it('is ready while the cursor is still in the field', async () => {
        renderIbanForm(jest.fn(async () => ({})))
        expect(submitButton()).toBeDisabled()

        await typeIban(DE_IBAN, { blur: false })

        await waitFor(() => expect(submitButton()).toBeEnabled())
    })

    it('asks the provider once per IBAN, not on every keystroke', async () => {
        renderIbanForm(jest.fn(async () => ({})))
        await typeIban(DE_IBAN, { blur: false })
        await waitFor(() => expect(submitButton()).toBeEnabled())

        const city = document.getElementById('bank-city') as HTMLInputElement
        for (const value of ['R', 'Ro', 'Rom', 'Rome']) {
            await act(async () => {
                fireEvent.change(city, { target: { value } })
            })
        }
        await act(async () => {
            fireEvent.blur(ibanInput())
        })

        expect(submitButton()).toBeEnabled()
        expect(mockValidateBankAccount).toHaveBeenCalledTimes(1)
    })

    it('asks again after a no: a failed request also reads as no', async () => {
        // a 503 from the check comes back as false, the same as "not supported"
        let checkIsUp = false
        mockValidateBankAccount.mockImplementation(async () => checkIsUp)
        const onSuccess = jest.fn(async () => ({}))
        renderIbanForm(onSuccess)
        await typeIban(DE_IBAN, { blur: true })
        expect(await screen.findByText('withdraw.bankForm.ibanUnsupported')).toBeInTheDocument()
        expect(submitButton()).toBeDisabled()
        const callsWhileDown = mockValidateBankAccount.mock.calls.length

        // the check recovers; the next keystroke anywhere asks again
        checkIsUp = true
        const city = document.getElementById('bank-city') as HTMLInputElement
        await act(async () => {
            fireEvent.change(city, { target: { value: 'Rome ' } })
        })

        await waitFor(() => expect(submitButton()).toBeEnabled())
        expect(mockValidateBankAccount.mock.calls.length).toBeGreaterThan(callsWhileDown)
        await act(async () => {
            fireEvent.click(submitButton())
        })
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
    })
})

// ---------- paying out to your own account ----------

/**
 * Nearly every payout goes to the person's own account, so the form fills in
 * the name and address the app already holds and says it did. The values are
 * in the fields, editable, and a hand edit outranks them.
 */

const KNOWN_IDENTITY: MockOwnIdentity = {
    ownerName: 'Anna Rossi',
    address: { street: '1 Via Roma', city: 'Rome', state: 'NY', postalCode: '00100', countryCode: null },
    isLoading: false,
}

const renderBareForm = (onSuccess: jest.Mock, country: string) => {
    const ref = React.createRef<{ handleSubmit: () => void }>()
    const view = render(
        <DynamicBankAccountForm ref={ref} country={country} flow="withdraw" error={null} onSuccess={onSuccess} />
    )
    return { ref, ...view }
}

const input = (name: string) => document.getElementById(`bank-${name}`) as HTMLInputElement | null
const ownAccountBox = () => screen.queryByRole('checkbox')

it('restores entered IBAN, holder and address without replay exposure or late prefill replacing them', async () => {
    const onSuccess = jest.fn(async () => ({}))
    const ref = React.createRef<DynamicBankAccountFormHandle>()
    const { unmount } = render(<DynamicBankAccountForm ref={ref} country="SEPA" error={null} onSuccess={onSuccess} />)
    const entered = {
        accountNumber: 'DE89 3704 0044 0532 0130 00',
        accountOwnerName: 'Draft Fixture',
        street: '12 Teststrasse',
        city: 'Berlin',
        postalCode: '10115',
    }
    await act(async () => {
        for (const [name, value] of Object.entries(entered)) {
            fireEvent.change(input(name)!, { target: { value } })
        }
    })
    const draft = ref.current?.getOwnIbanDraft?.()
    expect(draft?.values).toEqual(entered)
    unmount()

    mockOwnIdentity = { ...KNOWN_IDENTITY, address: { ...KNOWN_IDENTITY.address!, countryCode: 'IT' } }
    render(
        <DynamicBankAccountForm
            ref={ref}
            country="SEPA"
            restoredOwnIbanDraft={draft ?? undefined}
            error={null}
            onSuccess={onSuccess}
        />
    )
    for (const [name, value] of Object.entries(entered)) {
        const field = input(name)
        expect(field).toHaveValue(value)
        expect(maskReplayAttribute('value', value, field)).toMatch(/^[* ]+$/)
    }
    expect(onSuccess).not.toHaveBeenCalled()

    // Turning off own account cannot carry this draft into another person's verification.
    await act(async () => {
        fireEvent.click(ownAccountBox()!)
    })
    expect(ref.current?.getOwnIbanDraft?.()).toBeNull()
    expect(input('accountOwnerName')).toHaveValue(entered.accountOwnerName)
    expect(input('street')).toHaveValue(entered.street)
})

it('retracts restored prefills and keeps manual fields when own account is unticked', async () => {
    mockOwnIdentity = KNOWN_IDENTITY
    const onSuccess = jest.fn(async () => ({}))
    const ref = React.createRef<DynamicBankAccountFormHandle>()
    const { unmount } = render(<DynamicBankAccountForm ref={ref} country="SEPA" error={null} onSuccess={onSuccess} />)
    await waitFor(() => expect(input('street')).toHaveValue('1 Via Roma'))
    await act(async () => {
        fireEvent.change(input('city')!, { target: { value: 'Milan' } })
    })
    const draft = ref.current?.getOwnIbanDraft?.()
    expect(draft?.values.city).toBe('Milan')
    unmount()

    render(
        <DynamicBankAccountForm
            country="SEPA"
            restoredOwnIbanDraft={draft ?? undefined}
            error={null}
            onSuccess={onSuccess}
        />
    )
    expect(input('street')).toHaveValue('1 Via Roma')
    expect(input('city')).toHaveValue('Milan')
    await act(async () => {
        fireEvent.click(ownAccountBox()!)
    })
    expect(input('street')).toHaveValue('')
    expect(input('postalCode')).toHaveValue('')
    expect(input('city')).toHaveValue('Milan')
})

describe('DynamicBankAccountForm — my own account', () => {
    it('euro payout: the box is ticked, and the name and address are in the fields for the user to read', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'SEPA')

        expect(ownAccountBox()).toBeChecked()
        expect(screen.getByText('withdraw.bankForm.ownAccountFilled')).toBeInTheDocument()
        await waitFor(() => expect(input('accountOwnerName')!.value).toBe('Anna Rossi'))
        expect(input('street')!.value).toBe('1 Via Roma')
        expect(input('city')!.value).toBe('Rome')
        expect(input('postalCode')!.value).toBe('00100')
    })

    it('euro payout: what was filled in reaches the provider payload', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        const { container } = renderBareForm(onSuccess, 'SEPA')

        await typeIban(DE_IBAN, { blur: true })
        await submitWithEnter(container)

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).toMatchObject({
            accountOwnerName: { firstName: 'Anna', lastName: 'Rossi' },
            address: { street: '1 Via Roma', city: 'Rome', postalCode: '00100' },
        })
    })

    it('unticking the box empties the fields the form filled in', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'SEPA')
        await waitFor(() => expect(input('city')!.value).toBe('Rome'))

        await act(async () => {
            fireEvent.click(ownAccountBox()!)
        })

        expect(ownAccountBox()).not.toBeChecked()
        expect(screen.queryByText('withdraw.bankForm.ownAccountFilled')).not.toBeInTheDocument()
        expect(input('accountOwnerName')!.value).toBe('')
        expect(input('street')!.value).toBe('')
        expect(input('city')!.value).toBe('')
        expect(input('postalCode')!.value).toBe('')
    })

    /**
     * The BIC shipped with exactly this bug: a later pass put our answer back
     * over the user's correction. What the person typed is the answer.
     */
    it('a hand edit survives a later prefill pass', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'SEPA')
        await waitFor(() => expect(input('city')!.value).toBe('Rome'))

        await act(async () => {
            fireEvent.change(input('city')!, { target: { value: 'Milan' } })
        })
        // the box is unticked and ticked again — two more prefill passes
        await act(async () => {
            fireEvent.click(ownAccountBox()!)
        })
        await act(async () => {
            fireEvent.click(ownAccountBox()!)
        })

        expect(input('city')!.value).toBe('Milan')
        // the fields the user did not touch are filled in again
        expect(input('street')!.value).toBe('1 Via Roma')
    })

    it('a user we know nothing about sees the form exactly as before: no box, empty fields', () => {
        mockOwnIdentity = NOTHING_KNOWN
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'SEPA')

        expect(ownAccountBox()).not.toBeInTheDocument()
        expect(input('accountOwnerName')!.value).toBe('')
        expect(input('city')!.value).toBe('')
    })

    it('Colombia asks for no address, so only the name is filled in', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'CO')

        await waitFor(() => expect(input('accountOwnerName')!.value).toBe('Anna Rossi'))
        expect(input('street')).toBeNull()
        expect(input('city')).toBeNull()
        expect(input('postalCode')).toBeNull()
    })

    it('the United States keeps a state code of its own and drops one that is not', async () => {
        mockOwnIdentity = { ...KNOWN_IDENTITY, address: { ...KNOWN_IDENTITY.address!, countryCode: 'US' } }
        const onSuccess = jest.fn(async () => ({}))
        const { container, ref } = renderBareForm(onSuccess, 'USA')
        await waitFor(() => expect(input('city')!.value).toBe('Rome'))

        await act(async () => {
            fireEvent.change(input('accountNumber')!, { target: { value: '123456780' } })
            fireEvent.change(input('routingNumber')!, { target: { value: '021000021' } })
        })
        await act(async () => {
            ref.current!.handleSubmit()
        })

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).toMatchObject({
            address: { street: '1 Via Roma', city: 'Rome', state: 'NY', postalCode: '00100', country: 'USA' },
        })
        expect(container).toBeTruthy()
    })

    it('a state code that belongs to another country is left for the user to pick', async () => {
        // AGU is a Mexican state code. It is not in the US list, so the US form
        // must not carry it into a select that cannot show it.
        mockOwnIdentity = {
            ...KNOWN_IDENTITY,
            address: { ...KNOWN_IDENTITY.address!, state: 'AGU', countryCode: 'US' },
        }
        const onSuccess = jest.fn(async () => ({}))
        const { ref } = renderBareForm(onSuccess, 'USA')
        await waitFor(() => expect(input('city')!.value).toBe('Rome'))

        await act(async () => {
            fireEvent.change(input('accountNumber')!, { target: { value: '123456780' } })
            fireEvent.change(input('routingNumber')!, { target: { value: '021000021' } })
        })
        await act(async () => {
            ref.current!.handleSubmit()
        })

        // the form refuses to submit without a state, so nothing reaches the provider
        expect(onSuccess).not.toHaveBeenCalled()
    })
})

// ---------- two groups, one screen ----------

/**
 * Six fields in one flat list read as a wall. The screen asks two things
 * instead: what account, and whose. The grouping is in the shared form, so
 * every corridor and both flows get the same two headings in the same order.
 */
describe('DynamicBankAccountForm — the fields are grouped', () => {
    const headings = () => Array.from(document.querySelectorAll('form h3')).map((element) => element.textContent)

    /** The form controls, in the order the DOM has them — which is tab order. */
    const fieldOrder = () =>
        Array.from(document.querySelectorAll('form input[id^="bank-"]')).map((element) => element.id)

    it.each([
        // SEPA needs only the IBAN now; the BIC field is gone
        ['the euro area', 'SEPA', ['bank-accountNumber', 'bank-accountOwnerName']],
        ['the United States', 'USA', ['bank-accountNumber', 'bank-routingNumber', 'bank-accountOwnerName']],
        ['the United Kingdom', 'GBR', ['bank-accountNumber', 'bank-sortCode', 'bank-accountOwnerName']],
        ['Mexico', 'MX', ['bank-clabe', 'bank-accountOwnerName']],
        // Colombia routes by document and bank code, so its account group is longer
        ['Colombia', 'CO', ['bank-accountNumber', 'bank-documentNumber', 'bank-bankCode', 'bank-phoneNumber']],
    ])('%s: the account comes first, then the owner', (_, country, expectedStart) => {
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, country)

        expect(headings()).toEqual(['withdraw.bankForm.groupBankAccount', 'withdraw.bankForm.groupAccountOwner'])
        // the account fields precede the owner's, so tab order matches what is read
        expect(fieldOrder().slice(0, expectedStart.length)).toEqual(expectedStart)
    })

    it('the address is the account owner’s, so it follows the name', () => {
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'SEPA')
        const order = fieldOrder()
        expect(order.indexOf('bank-accountOwnerName')).toBeLessThan(order.indexOf('bank-street'))
        expect(order.indexOf('bank-street')).toBeLessThan(order.indexOf('bank-city'))
        expect(order.indexOf('bank-city')).toBeLessThan(order.indexOf('bank-postalCode'))
    })

    it('the own-account choice opens the owner group, above the name', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'SEPA')

        const box = ownAccountBox()!
        const name = input('accountOwnerName')!
        expect(box.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('the claim flow gets the same two groups', () => {
        const onSuccess = jest.fn(async () => ({}))
        const ref = React.createRef<{ handleSubmit: () => void }>()
        render(<DynamicBankAccountForm ref={ref} country="SEPA" flow="claim" error={null} onSuccess={onSuccess} />)
        expect(headings()).toEqual(['withdraw.bankForm.groupBankAccount', 'withdraw.bankForm.groupAccountOwner'])
    })
})

// ---------- an address that arrives, and one that does not belong ----------

describe('DynamicBankAccountForm — where the address is allowed to land', () => {
    it.each([
        ['a US address in a euro form', 'SEPA', 'US'],
        ['a Spanish address in a Mexican form', 'MX', 'ES'],
    ])('%s is not filled in', async (_, corridor, countryCode) => {
        mockOwnIdentity = { ...KNOWN_IDENTITY, address: { ...KNOWN_IDENTITY.address!, countryCode } }
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, corridor)

        // the name still is: it is the person's name whatever country they live in
        await waitFor(() => expect(input('accountOwnerName')!.value).toBe('Anna Rossi'))
        expect(input('street')!.value).toBe('')
        expect(input('city')!.value).toBe('')
        expect(input('postalCode')!.value).toBe('')
    })

    it.each([
        ['a Spanish address in a euro form', 'SEPA', 'ES'],
        ['a US address in a US form', 'USA', 'US'],
        // a US account's owner can live anywhere (Wise USD, held from Lisbon)
        ['a French address in a US form', 'USA', 'FR'],
        ['an address of unknown country', 'SEPA', null],
    ])('%s is filled in', async (_, corridor, countryCode) => {
        mockOwnIdentity = { ...KNOWN_IDENTITY, address: { ...KNOWN_IDENTITY.address!, countryCode } }
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, corridor)

        await waitFor(() => expect(input('city')!.value).toBe('Rome'))
        expect(input('street')!.value).toBe('1 Via Roma')
    })

    /**
     * The verified address is read over the network, so it can land while the
     * user is already typing. What they typed is the answer; only the fields
     * they have not touched take the address.
     */
    it('an address that arrives after the user starts typing never writes over them', async () => {
        mockOwnIdentity = { ...KNOWN_IDENTITY, address: null }
        const onSuccess = jest.fn(async () => ({}))
        const { rerender } = renderBareForm(onSuccess, 'SEPA')
        await waitFor(() => expect(input('accountOwnerName')!.value).toBe('Anna Rossi'))

        await act(async () => {
            fireEvent.change(input('city')!, { target: { value: 'Milan' } })
        })

        // the read lands
        mockOwnIdentity = KNOWN_IDENTITY
        await act(async () => {
            rerender(<DynamicBankAccountForm country="SEPA" flow="withdraw" error={null} onSuccess={onSuccess} />)
        })

        expect(input('city')!.value).toBe('Milan')
        expect(input('street')!.value).toBe('1 Via Roma')
        expect(input('postalCode')!.value).toBe('00100')
    })
})

// ---------- the address is not told to anyone ----------

/**
 * The address is the user's, read in the user's session, and it goes nowhere
 * else: not to the URL, not to analytics, not to an error report. The two
 * capture functions the form's tree can reach are held here by value, so a
 * later `capture({ ...formValues })` anywhere under it fails this test.
 */
describe('DynamicBankAccountForm — the address goes nowhere else', () => {
    const containsAddress = (calls: unknown[][]) =>
        calls.some((args) => JSON.stringify(args ?? '').match(/Via Roma|Rome|00100|Anna Rossi/))

    it('is not captured, not reported, and not in the URL', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        const { container } = renderBareForm(onSuccess, 'SEPA')
        await waitFor(() => expect(input('city')!.value).toBe('Rome'))

        await typeIban(DE_IBAN, { blur: true })
        await submitWithEnter(container)
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))

        expect(containsAddress(mockPosthogCapture.mock.calls)).toBe(false)
        expect(containsAddress(mockSentryCapture.mock.calls)).toBe(false)
        expect(containsAddress(mockSentryBreadcrumb.mock.calls)).toBe(false)
        expect(window.location.search).not.toMatch(/Via Roma|Rome|00100|Anna Rossi/)
    })
})

// ---------- a late prefill never moves the page ----------

/**
 * The button is brought clear of the bottom nav the moment the form becomes
 * submittable. A prefill can make it submittable on its own, and the verified
 * address arrives over the network — so it can land while the user is reaching
 * for the button. Moving the page then moves it under their thumb.
 */
describe('DynamicBankAccountForm — a prefill that lands late', () => {
    it('does not scroll the page and does not take the focus', async () => {
        mockOwnIdentity = { ...KNOWN_IDENTITY, address: null }
        const onSuccess = jest.fn(async () => ({}))
        const { rerender } = renderBareForm(onSuccess, 'SEPA')
        await waitFor(() => expect(input('accountOwnerName')!.value).toBe('Anna Rossi'))

        // the user has typed the account number; only the address is still missing
        await typeIban(DE_IBAN, { blur: true })
        mockScrollClear.mockClear()
        const focusedBefore = document.activeElement

        // the address lands
        mockOwnIdentity = KNOWN_IDENTITY
        await act(async () => {
            rerender(<DynamicBankAccountForm country="SEPA" flow="withdraw" error={null} onSuccess={onSuccess} />)
        })

        // it completes the form, so the button turns enabled — and still the
        // page does not move, because the user did not do it
        await waitFor(() => expect(input('city')!.value).toBe('Rome'))
        await waitFor(() => expect(screen.getByRole('button', { name: /continue|review/i })).toBeEnabled())
        expect(mockScrollClear).not.toHaveBeenCalled()
        expect(document.activeElement).toBe(focusedBefore)
    })

    /**
     * The form that is submittable only because it was filled in for the user
     * is the same case: nothing the user did asked the page to move.
     */
    it('a form that is submittable from the start does not scroll either', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'SEPA')
        await waitFor(() => expect(input('city')!.value).toBe('Rome'))
        expect(mockScrollClear).not.toHaveBeenCalled()
    })

    /** What the scroll is for still happens: the user finishes, the page moves. */
    it('still brings the button clear once the USER completes the form', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'SEPA')
        await waitFor(() => expect(input('city')!.value).toBe('Rome'))
        mockScrollClear.mockClear()

        await typeIban(DE_IBAN, { blur: true })
        await waitFor(() => expect(screen.getByRole('button', { name: /continue|review/i })).toBeEnabled())

        expect(mockScrollClear).toHaveBeenCalledWith(screen.getByTestId('bank-form-cta'))
    })
})

// ---------- a US account owned by someone who lives elsewhere ----------

/**
 * A USD account at Wise or a US bank can belong to someone who lives in
 * Lisbon. Bridge wants the owner's own address, in any country ("If the
 * country includes states or provinces, State is also required"; "Must be
 * supplied for US addresses"), so the form asks for the country, starts it at
 * the user's residence, and asks for a state only where the address has one.
 */
describe('DynamicBankAccountForm — the owner of a US account lives anywhere', () => {
    const countryField = () => screen.getByRole('combobox', { name: 'withdraw.bankForm.countryLabel' })
    const stateField = () => screen.queryByText('withdraw.bankForm.stateLabel')

    const typeUsAccount = async () => {
        await act(async () => {
            fireEvent.change(input('accountNumber')!, { target: { value: '123456780' } })
            fireEvent.change(input('routingNumber')!, { target: { value: '021000021' } })
            fireEvent.change(input('accountOwnerName')!, { target: { value: 'Hugo Montenegro' } })
            fireEvent.change(input('street')!, { target: { value: 'Rua Augusta 1' } })
            fireEvent.change(input('city')!, { target: { value: 'Lisboa' } })
            fireEvent.change(input('postalCode')!, { target: { value: '1100-048' } })
        })
    }

    it('starts the country at the residence, and asks no state for a Portuguese address', async () => {
        mockResidence = { declared: 'PT', declaredSecond: null, verified: 'PT' }
        const onSuccess = jest.fn(async () => ({}))
        const { ref } = renderBareForm(onSuccess, 'USA')

        expect(countryField()).toHaveValue('Portugal')
        expect(stateField()).toBeNull()

        await typeUsAccount()
        await act(async () => {
            ref.current!.handleSubmit()
        })

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        const payload = payloadOf(onSuccess)
        // the bank is in the US; the owner's address is in Portugal
        expect(payload).toMatchObject({
            accountType: 'us',
            countryCode: 'USA',
            address: { street: 'Rua Augusta 1', city: 'Lisboa', postalCode: '1100-048', country: 'PRT' },
        })
        expect(payload.address).not.toHaveProperty('state')
    })

    it('asks for a state when the address is in the US, and will not submit without one', async () => {
        mockResidence = { declared: 'US', declaredSecond: null, verified: 'US' }
        const onSuccess = jest.fn(async () => ({}))
        const { ref } = renderBareForm(onSuccess, 'USA')

        expect(countryField()).toHaveValue('United States')
        expect(stateField()).toBeInTheDocument()

        await typeUsAccount()
        await act(async () => {
            ref.current!.handleSubmit()
        })
        expect(onSuccess).not.toHaveBeenCalled()
    })

    it('a user with no residence picks the country before the form submits', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const { ref } = renderBareForm(onSuccess, 'USA')

        expect(countryField()).toHaveValue('')
        await typeUsAccount()
        await act(async () => {
            ref.current!.handleSubmit()
        })
        expect(onSuccess).not.toHaveBeenCalled()

        await act(async () => {
            fireEvent.click(countryField())
            fireEvent.change(countryField(), { target: { value: 'Argen' } })
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('option', { name: /Argentina/ }))
        })
        expect(stateField()).toBeNull()
        await act(async () => {
            ref.current!.handleSubmit()
        })
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).toMatchObject({ address: { country: 'ARG' } })
    })

    it('the known address brings its own country, over the residence, and fills the form like the euro one', async () => {
        mockResidence = { declared: 'US', declaredSecond: null, verified: 'US' }
        mockOwnIdentity = { ...KNOWN_IDENTITY, address: { ...KNOWN_IDENTITY.address!, countryCode: 'IT', state: '' } }
        const onSuccess = jest.fn(async () => ({}))
        const { ref } = renderBareForm(onSuccess, 'USA')

        await waitFor(() => expect(input('city')!.value).toBe('Rome'))
        expect(input('street')!.value).toBe('1 Via Roma')
        expect(countryField()).toHaveValue('Italy')
        expect(stateField()).toBeNull()

        await act(async () => {
            fireEvent.change(input('accountNumber')!, { target: { value: '123456780' } })
            fireEvent.change(input('routingNumber')!, { target: { value: '021000021' } })
        })
        await act(async () => {
            ref.current!.handleSubmit()
        })
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).toMatchObject({
            accountOwnerName: { firstName: 'Anna', lastName: 'Rossi' },
            address: { street: '1 Via Roma', city: 'Rome', postalCode: '00100', country: 'ITA' },
        })
    })

    it('the Mexican and UK forms keep their own country and ask no country question', () => {
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'MX')
        expect(screen.queryByRole('combobox', { name: 'withdraw.bankForm.countryLabel' })).toBeNull()
    })
})

// ---------- someone else's US account, and the provider's US address rules ----------

/**
 * TASK-23477: a user paid out to a third party's US account. The country
 * started at the payer's own residence (United States), and a Shanghai street
 * went in under it. The provider flagged the address ("missing street
 * number"), and every transfer to the account failed.
 */
describe('DynamicBankAccountForm — the owner address of someone else’s account', () => {
    const countryField = () => screen.getByRole('combobox', { name: 'withdraw.bankForm.countryLabel' })
    // a name is known, so the own-account box shows; no address, so nothing else fills
    const NAME_ONLY: MockOwnIdentity = { ownerName: 'Anna Rossi', address: null, isLoading: false }

    const typeAccount = async (street: string) => {
        await act(async () => {
            fireEvent.change(input('accountNumber')!, { target: { value: '123456780' } })
            fireEvent.change(input('routingNumber')!, { target: { value: '021000021' } })
            fireEvent.change(input('accountOwnerName')!, { target: { value: 'Huan Li' } })
            fireEvent.change(input('street')!, { target: { value: street } })
            fireEvent.change(input('city')!, { target: { value: 'Lisboa' } })
            fireEvent.change(input('postalCode')!, { target: { value: '1100-048' } })
        })
    }

    const pickCountry = async (search: string, name: RegExp) => {
        await act(async () => {
            fireEvent.click(countryField())
            fireEvent.change(countryField(), { target: { value: search } })
        })
        await act(async () => {
            fireEvent.click(screen.getByRole('option', { name }))
        })
    }

    it('starts the country empty when the account is not the person’s own, and will not submit without one', async () => {
        mockResidence = { declared: 'PT', declaredSecond: null, verified: 'PT' }
        mockOwnIdentity = NAME_ONLY
        const onSuccess = jest.fn(async () => ({}))
        const { ref } = renderBareForm(onSuccess, 'USA')
        expect(countryField()).toHaveValue('Portugal')

        await act(async () => {
            fireEvent.click(ownAccountBox()!)
        })
        expect(countryField()).toHaveValue('')

        await typeAccount('Rua Augusta 1')
        await act(async () => {
            ref.current!.handleSubmit()
        })
        expect(onSuccess).not.toHaveBeenCalled()

        // ticking it again brings the residence back
        await act(async () => {
            fireEvent.click(ownAccountBox()!)
        })
        expect(countryField()).toHaveValue('Portugal')
    })

    it('keeps a country the user picked when the box is unticked', async () => {
        mockOwnIdentity = NAME_ONLY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'USA')
        await pickCountry('Argen', /Argentina/)

        await act(async () => {
            fireEvent.click(ownAccountBox()!)
        })
        expect(countryField()).toHaveValue('Argentina')
    })

    it('does not offer China, which the provider refuses as an owner address', async () => {
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'USA')
        await act(async () => {
            fireEvent.click(countryField())
            fireEvent.change(countryField(), { target: { value: 'China' } })
        })
        expect(screen.queryByRole('option', { name: /^China/ })).toBeNull()
    })

    it('does not default to a refused residence, and says why the country is empty', () => {
        mockResidence = { declared: 'CN', declaredSecond: null, verified: 'CN' }
        mockOwnIdentity = NAME_ONLY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'USA')
        expect(countryField()).toHaveValue('')
        expect(screen.getByText('withdraw.bankForm.countryUnavailable')).toBeInTheDocument()
    })

    it('drops the residence default when the verified own address is in a refused country', async () => {
        // a US residence, but the verified address is in Shanghai: the US
        // default would hide the refusal and send a Chinese street as USA
        mockResidence = { declared: 'US', declaredSecond: null, verified: 'US' }
        mockOwnIdentity = { ...KNOWN_IDENTITY, address: { ...KNOWN_IDENTITY.address!, countryCode: 'CN', state: '' } }
        const onSuccess = jest.fn(async () => ({}))
        const { ref } = renderBareForm(onSuccess, 'USA')

        await waitFor(() => expect(countryField()).toHaveValue(''))
        expect(screen.getByText('withdraw.bankForm.countryUnavailable')).toBeInTheDocument()

        await typeAccount('88 Century Avenue')
        await act(async () => {
            ref.current!.handleSubmit()
        })
        expect(onSuccess).not.toHaveBeenCalled()
    })
})

describe('DynamicBankAccountForm — US street rules follow the address country', () => {
    const countryField = () => screen.getByRole('combobox', { name: 'withdraw.bankForm.countryLabel' })

    const fillUsAddress = async (street: string) => {
        await act(async () => {
            fireEvent.change(input('accountNumber')!, { target: { value: '123456780' } })
            fireEvent.change(input('routingNumber')!, { target: { value: '021000021' } })
            fireEvent.change(input('accountOwnerName')!, { target: { value: 'Ana Silva' } })
            fireEvent.change(input('street')!, { target: { value: street } })
            fireEvent.change(input('city')!, { target: { value: 'Milwaukee' } })
            fireEvent.change(input('postalCode')!, { target: { value: '53202' } })
        })
        await act(async () => {
            fireEvent.blur(input('street')!)
        })
    }

    // the state select is mocked out, so the state arrives as initial data
    const renderUsAddressForm = (onSuccess: jest.Mock) => {
        const ref = React.createRef<{ handleSubmit: () => void }>()
        render(
            <DynamicBankAccountForm
                ref={ref}
                country="USA"
                flow="withdraw"
                error={null}
                onSuccess={onSuccess}
                initialData={{ addressCountry: 'US', state: 'WI' }}
            />
        )
        return ref
    }

    it.each([
        ['No Yuyao Road', 'withdraw.bankForm.streetNumberRequired'],
        ['PO Box 123', 'withdraw.bankForm.streetNoPoBox'],
    ])('a US address "%s" is refused under the field', async (street, message) => {
        const onSuccess = jest.fn(async () => ({}))
        const ref = renderUsAddressForm(onSuccess)
        expect(countryField()).toHaveValue('United States')

        await fillUsAddress(street)
        expect(screen.getByText(message)).toBeInTheDocument()
        await act(async () => {
            ref.current!.handleSubmit()
        })
        expect(onSuccess).not.toHaveBeenCalled()
    })

    it.each(['N123W456 Main Rd', 'Apt 4B, 123 Main St', 'Urb Las Gladiolas 150 Calle A'])(
        'a US address "%s" shows the hint and still submits',
        async (street) => {
            const onSuccess = jest.fn(async () => ({}))
            const ref = renderUsAddressForm(onSuccess)

            await fillUsAddress(street)
            expect(screen.getByText('withdraw.bankForm.streetNumberHint')).toBeInTheDocument()
            await act(async () => {
                ref.current!.handleSubmit()
            })
            await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
            expect(payloadOf(onSuccess)).toMatchObject({ address: { street, country: 'USA', state: 'WI' } })
        }
    )

    it('a US address that starts with its number shows no hint', async () => {
        const onSuccess = jest.fn(async () => ({}))
        renderUsAddressForm(onSuccess)
        await fillUsAddress('123 Main St')
        expect(screen.queryByText('withdraw.bankForm.streetNumberHint')).toBeNull()
    })

    it('a street with no number is a real address outside the US: no error, no hint', async () => {
        mockResidence = { declared: 'EG', declaredSecond: null, verified: 'EG' }
        const onSuccess = jest.fn(async () => ({}))
        const { ref } = renderBareForm(onSuccess, 'USA')
        expect(countryField()).toHaveValue('Egypt')

        await fillUsAddress('Tahrir Square')
        expect(screen.queryByText('withdraw.bankForm.streetNumberRequired')).toBeNull()
        expect(screen.queryByText('withdraw.bankForm.streetNumberHint')).toBeNull()
        await act(async () => {
            ref.current!.handleSubmit()
        })
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess)).toMatchObject({ address: { street: 'Tahrir Square', country: 'EGY' } })
    })
})

// ---------- a company as the account owner ----------

/**
 * TASK-24177: the form asked for a first and a last name on every payout, so a
 * one-word company could not be typed and any other was sent as a person. The
 * company's name goes out whole, as typed, under the provider's business owner.
 */
describe('DynamicBankAccountForm — a company as the account owner', () => {
    const ownerTab = (owner: 'Person' | 'Company') =>
        screen.queryByRole('tab', { name: `withdraw.bankForm.owner${owner}` })
    const pickOwner = async (owner: 'Person' | 'Company') => {
        await act(async () => {
            fireEvent.mouseDown(ownerTab(owner)!)
        })
    }
    const type = async (values: Record<string, string>) => {
        await act(async () => {
            for (const [name, value] of Object.entries(values)) {
                fireEvent.change(input(name)!, { target: { value } })
            }
        })
    }
    const submit = async (ref: React.RefObject<{ handleSubmit: () => void } | null>) => {
        await act(async () => {
            ref.current!.handleSubmit()
        })
    }
    // a field says what is wrong once the user leaves it
    const leaveNameField = async () => {
        await act(async () => {
            fireEvent.blur(input('accountOwnerName')!)
        })
    }
    const continueButton = () => screen.getByRole('button', { name: 'common.continue' })

    // each corridor's own account details; every one takes the same owner
    const ADDRESS = { street: '12 Test Street', city: 'Testville', postalCode: '10115' }
    const CORRIDORS = {
        SEPA: { accountNumber: DE_IBAN, ...ADDRESS },
        GBR: { accountNumber: '12345678', sortCode: '123456', ...ADDRESS },
        USA: { accountNumber: '123456780', routingNumber: '021000021', ...ADDRESS },
        MX: { clabe: '002010077777777771', ...ADDRESS },
    }
    // the state and country pickers are not under test, so they arrive answered
    const PICKED = { USA: { addressCountry: 'US', state: 'NY' }, MX: { state: 'AGU' } }

    const renderCorridor = (country: string, onSuccess: jest.Mock, onExistingAccount?: jest.Mock) => {
        const ref = React.createRef<DynamicBankAccountFormHandle>()
        render(
            <DynamicBankAccountForm
                ref={ref}
                country={country}
                flow="withdraw"
                initialData={PICKED[country as keyof typeof PICKED]}
                error={null}
                onSuccess={onSuccess}
                onExistingAccount={onExistingAccount}
            />
        )
        return ref
    }

    it.each(Object.entries(CORRIDORS))(
        '%s: a one-word company goes out as a business, whole',
        async (country, values) => {
            const onSuccess = jest.fn(async () => ({}))
            const ref = renderCorridor(country, onSuccess)
            await type({ ...values, accountOwnerName: 'Acme' })
            await submit(ref)
            // a person still needs a first and a last name
            expect(onSuccess).not.toHaveBeenCalled()

            await pickOwner('Company')
            await submit(ref)
            await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
            expect(payloadOf(onSuccess).accountOwnerType).toBe('business')
            expect(payloadOf(onSuccess).accountOwnerName).toEqual({ businessName: 'Acme' })
            expect(payloadOf(onSuccess).address).toMatchObject({ street: '12 Test Street' })
        }
    )

    it('sends the name as typed: ampersand, dots, commas, accents and case', async () => {
        const name = 'Café Müller & Söhne, S.A. de C.V.'
        const onSuccess = jest.fn(async () => ({}))
        const ref = renderCorridor('SEPA', onSuccess)
        await pickOwner('Company')
        await type({ ...CORRIDORS.SEPA, accountOwnerName: name })
        await submit(ref)

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess).accountOwnerName).toEqual({ businessName: name })
    })

    it('a person still goes out with a first and a last name', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const ref = renderCorridor('SEPA', onSuccess)
        await pickOwner('Company')
        await pickOwner('Person')
        await type({ ...CORRIDORS.SEPA, accountOwnerName: 'Anna Maria Rossi' })
        await submit(ref)

        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        expect(payloadOf(onSuccess).accountOwnerType).toBe('individual')
        expect(payloadOf(onSuccess).accountOwnerName).toEqual({ firstName: 'Anna', lastName: 'Maria Rossi' })
    })

    it('a switch keeps the typed name and reads it under the new owner’s rules', async () => {
        const onSuccess = jest.fn(async () => ({}))
        renderCorridor('SEPA', onSuccess)
        await type({ ...CORRIDORS.SEPA, accountOwnerName: 'Acme' })
        await leaveNameField()
        expect(screen.getByText('withdraw.bankForm.accountOwnerNameFull')).toBeInTheDocument()
        expect(continueButton()).toBeDisabled()

        await pickOwner('Company')
        expect(input('accountOwnerName')).toHaveValue('Acme')
        expect(screen.queryByText('withdraw.bankForm.accountOwnerNameFull')).toBeNull()
        await waitFor(() => expect(continueButton()).toBeEnabled())

        await pickOwner('Person')
        expect(input('accountOwnerName')).toHaveValue('Acme')
        expect(screen.getByText('withdraw.bankForm.accountOwnerNameFull')).toBeInTheDocument()
        await waitFor(() => expect(continueButton()).toBeDisabled())
    })

    it.each([
        ['HP', 'withdraw.bankForm.companyNameShort'],
        ['Acme International Holdings and Trading', 'withdraw.bankForm.companyNameLong'],
    ])('a US account refuses "%s" under the field and leaves it as typed', async (name, message) => {
        const onSuccess = jest.fn(async () => ({}))
        const ref = renderCorridor('USA', onSuccess)
        await pickOwner('Company')
        await type({ ...CORRIDORS.USA, accountOwnerName: name })
        await leaveNameField()
        await submit(ref)

        expect(screen.getByText(message)).toBeInTheDocument()
        expect(input('accountOwnerName')).toHaveValue(name)
        expect(onSuccess).not.toHaveBeenCalled()
    })

    it('asks for the company name when it is left blank', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const ref = renderCorridor('SEPA', onSuccess)
        await pickOwner('Company')
        await type({ ...CORRIDORS.SEPA, accountOwnerName: '   ' })
        await leaveNameField()
        await submit(ref)

        expect(screen.getByText('withdraw.bankForm.companyNameRequired')).toBeInTheDocument()
        expect(onSuccess).not.toHaveBeenCalled()
    })

    // the error is about the name, so it sits under the name field and not four fields down by Continue
    it('shows an answer about the company name under that field, not by Continue', async () => {
        const onSuccess = jest.fn(async () => ({
            error: 'This account is saved as Acme Holding.',
            field: 'accountOwnerName' as const,
        }))
        const ref = renderCorridor('SEPA', onSuccess)
        await pickOwner('Company')
        await type({ ...CORRIDORS.SEPA, accountOwnerName: 'Acme Trading GmbH' })
        await submit(ref)

        const error = await screen.findByText('This account is saved as Acme Holding.')
        expect(input('accountOwnerName')!.compareDocumentPosition(error)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        expect(error.compareDocumentPosition(input('street')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        expect(screen.getByTestId('bank-form-cta')).not.toContainElement(error)
    })

    // the answer is about the name that was sent, so it goes once the user types another one
    it('drops the answer about the company name once the name changes, and names it on the field until then', async () => {
        const onSuccess = jest.fn(async () => ({
            error: 'This account is saved as Acme Holding.',
            field: 'accountOwnerName' as const,
        }))
        const ref = renderCorridor('SEPA', onSuccess)
        await pickOwner('Company')
        await type({ ...CORRIDORS.SEPA, accountOwnerName: 'Acme Trading GmbH' })
        await submit(ref)

        const error = await screen.findByText('This account is saved as Acme Holding.')
        const name = input('accountOwnerName')!
        expect(name).toHaveAttribute('aria-invalid', 'true')
        expect(document.getElementById(name.getAttribute('aria-describedby')!)).toContainElement(error)

        await type({ accountOwnerName: 'Acme Holding' })
        expect(screen.queryByText('This account is saved as Acme Holding.')).toBeNull()
        expect(name).not.toHaveAttribute('aria-invalid')
        expect(name).not.toHaveAttribute('aria-describedby')
    })

    it('keeps an answer that is not about the name when the name changes', async () => {
        const onSuccess = jest.fn(async () => ({ error: 'Something else went wrong.' }))
        const ref = renderCorridor('SEPA', onSuccess)
        await pickOwner('Company')
        await type({ ...CORRIDORS.SEPA, accountOwnerName: 'Acme Trading GmbH' })
        await submit(ref)

        await screen.findByText('Something else went wrong.')
        await type({ accountOwnerName: 'Acme Holding' })
        expect(screen.getByText('Something else went wrong.')).toBeInTheDocument()
        expect(input('accountOwnerName')).not.toHaveAttribute('aria-invalid')
    })

    it.each(['HP', 'Acme International Holdings and Trading Company Limited'])(
        'a euro account takes "%s", which only a US one refuses for its length',
        async (name) => {
            const onSuccess = jest.fn(async () => ({}))
            const ref = renderCorridor('SEPA', onSuccess)
            await pickOwner('Company')
            await type({ ...CORRIDORS.SEPA, accountOwnerName: name })
            await submit(ref)
            await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
        }
    )

    it('takes back the person’s own name and address, and gives them back with Person', async () => {
        mockOwnIdentity = KNOWN_IDENTITY
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'SEPA')
        await waitFor(() => expect(input('accountOwnerName')).toHaveValue('Anna Rossi'))

        await pickOwner('Company')
        expect(ownAccountBox()).toBeNull()
        for (const name of ['accountOwnerName', 'street', 'city', 'postalCode']) expect(input(name)).toHaveValue('')

        await pickOwner('Person')
        expect(ownAccountBox()).toBeChecked()
        expect(input('accountOwnerName')).toHaveValue('Anna Rossi')
        expect(input('street')).toHaveValue('1 Via Roma')
    })

    it('never guesses the company’s country from where the user lives', async () => {
        mockResidence = { declared: 'PT', declaredSecond: null, verified: 'PT' }
        const onSuccess = jest.fn(async () => ({}))
        renderBareForm(onSuccess, 'USA')
        const country = screen.getByRole('combobox', { name: 'withdraw.bankForm.countryLabel' })
        expect(country).toHaveValue('Portugal')

        await pickOwner('Company')
        expect(country).toHaveValue('')
    })

    it('a company draft is not kept as the user’s own account while they verify', async () => {
        const ref = renderCorridor(
            'SEPA',
            jest.fn(async () => ({}))
        )
        await pickOwner('Company')
        await type({ ...CORRIDORS.SEPA, accountOwnerName: 'Acme' })
        expect(ref.current?.getOwnIbanDraft?.()).toBeNull()
    })

    it('Colombia takes a person only, and says so', () => {
        renderBareForm(
            jest.fn(async () => ({})),
            'CO'
        )
        expect(ownerTab('Company')).toBeNull()
        expect(screen.getByText('withdraw.bankForm.companyUnavailable')).toBeInTheDocument()
    })

    it('a claim pays the claimer’s own account, so it offers no company', () => {
        render(
            <DynamicBankAccountForm country="SEPA" flow="claim" error={null} onSuccess={jest.fn(async () => ({}))} />
        )
        expect(ownerTab('Company')).toBeNull()
    })

    describe('with the account number already saved', () => {
        const SAVED = { ...CORRIDORS.USA, accountNumber: SAVED_US_ACCOUNT.identifier }
        const payCompany = async () => {
            const onSuccess = jest.fn(async () => ({}))
            const onExistingAccount = jest.fn()
            const ref = renderCorridor('USA', onSuccess, onExistingAccount)
            await pickOwner('Company')
            await type({ ...SAVED, accountOwnerName: 'Acme Trading LLC' })
            await submit(ref)
            return { onSuccess, onExistingAccount }
        }
        afterEach(() => {
            delete SAVED_US_ACCOUNT.details.accountOwnerName
        })

        it('saved under the same name: reuses it', async () => {
            SAVED_US_ACCOUNT.details.accountOwnerName = 'ACME  Trading LLC'
            const { onSuccess, onExistingAccount } = await payCompany()
            expect(onExistingAccount).toHaveBeenCalledWith(SAVED_US_ACCOUNT)
            expect(onSuccess).not.toHaveBeenCalled()
        })

        it.each(['Acme Acme', undefined])('saved as "%s": the API decides which name it carries', async (savedName) => {
            SAVED_US_ACCOUNT.details.accountOwnerName = savedName
            const { onSuccess, onExistingAccount } = await payCompany()
            expect(onExistingAccount).not.toHaveBeenCalled()
            expect(payloadOf(onSuccess).accountOwnerName).toEqual({ businessName: 'Acme Trading LLC' })
        })
    })

    it('the name is not in the URL', async () => {
        const onSuccess = jest.fn(async () => ({}))
        const ref = renderCorridor('SEPA', onSuccess)
        await pickOwner('Company')
        await type({ ...CORRIDORS.SEPA, accountOwnerName: 'Acme' })
        await submit(ref)
        await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))

        expect(window.location.search).not.toContain('Acme')
    })
})
