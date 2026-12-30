jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'legacy-user' } } }),
    useOptionalAuth: () => null,
}))
/**
 * A failed claim in the user's language.
 *
 * The API answers in English in every locale, and that sentence used to be
 * rendered verbatim under a localized title. The wire code picks the sentence
 * now; the backend's own message stays in the analytics event and Sentry.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@/i18n/app/messages/en.json'
import esMessages from '@/i18n/app/messages/es-419.json'
import esArMessages from '@/i18n/app/messages/es-AR.json'
import ptMessages from '@/i18n/app/messages/pt-BR.json'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { DepositAccountsFlow } from '../components/DepositAccountsFlow'
import { claimErrorKey, claimErrorOffersSupport } from '../claimErrors'
import { corridorRecord, emptyCorridorRecord } from '../rails'
import type { DepositAccountView, DepositCorridor } from '../types'
import type { DepositClaimError } from '../useDepositAccounts'
import type { GateState } from '@/utils/capability-gate'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
    // the screens render the app chrome, and the banner reads the route
    usePathname: () => '/add-money',
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
}))
jest.mock('../useResidenceIso2s', () => ({ useResidenceIso2s: () => [] }))
jest.mock('../components/DepositAccountsListScreen', () => ({
    DepositAccountsListScreen: () => <div data-testid="hub" />,
}))

const BACKEND_SENTENCE = 'Could not open the account'

const claimFailedWith = (
    claimError: DepositClaimError,
    onContactSupport: jest.Mock = jest.fn(),
    corridor: DepositCorridor = 'SEPA_EU'
) =>
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <NuqsTestingAdapter searchParams={`?step=claim&corridor=${corridor}`}>
                <DepositAccountsFlow
                    corridors={[corridor]}
                    accounts={emptyCorridorRecord<DepositAccountView>()}
                    gates={corridorRecord(() => ({ kind: 'ready' }) as GateState)}
                    isLoading={false}
                    userName="Demo User"
                    claimError={claimError}
                    onExit={() => {}}
                    onClaim={() => {}}
                    onResolveGate={() => {}}
                    onRetry={() => {}}
                    onContactSupport={onContactSupport}
                />
            </NuqsTestingAdapter>
        </NextIntlClientProvider>
    )

describe('claimErrorKey', () => {
    it('reads the wire code, falls back to the status, then to the generic sentence', () => {
        expect(claimErrorKey('DEPOSIT_ACCOUNT_LIMIT', 409)).toBe('accountLimit')
        expect(claimErrorKey('DEPOSIT_ACCOUNTS_NOT_AVAILABLE', 403)).toBe('notAvailable')
        // the residence refusal every Bridge money route sends: a bare 403
        expect(claimErrorKey(undefined, 403)).toBe('residenceRestricted')
        // a refusal with no code: retry may or may not clear it
        expect(claimErrorKey(undefined, 409)).toBe('refused')
        // the provider said no: it was a 500 before api#1638
        expect(claimErrorKey('DEPOSIT_ACCOUNT_PROVIDER_REFUSED', 409)).toBe('providerRefused')
        // ten claims a minute
        expect(claimErrorKey(undefined, 429)).toBe('tooManyAttempts')
        expect(claimErrorKey('SOMETHING_NEW', 500)).toBe('generic')
        expect(claimErrorKey(undefined, undefined)).toBe('generic')
    })
})

describe('the claim error a user reads', () => {
    it('states the known refusal in their own language', () => {
        claimFailedWith({
            corridor: 'SEPA_EU',
            message: BACKEND_SENTENCE,
            code: 'DEPOSIT_ACCOUNT_LIMIT',
            status: 409,
            unavailable: false,
        })

        expect(screen.getByText(messages.depositAccounts.errors.accountLimit)).toBeInTheDocument()
        expect(screen.queryByText(BACKEND_SENTENCE)).not.toBeInTheDocument()
    })

    it.each([
        ['a refusal no retry clears', 'DEPOSIT_ACCOUNT_PROVIDER_REFUSED', 409, 'providerRefused'],
        ['a failure worth a retry', undefined, 500, 'generic'],
    ] as const)('says a half-done swap closed the old account, then what %s asks for', (_name, code, status, key) => {
        claimFailedWith({
            corridor: 'SEPA_EU',
            message: BACKEND_SENTENCE,
            code,
            status,
            unavailable: false,
            closedCurrency: 'USD',
        })
        expect(
            screen.getByText(`Your USD account is closed. ${messages.depositAccounts.errors[key]}`)
        ).toBeInTheDocument()
    })

    it('falls back to the generic sentence for a code the app does not know', () => {
        claimFailedWith({
            corridor: 'SEPA_EU',
            message: BACKEND_SENTENCE,
            code: 'A_CODE_SHIPPED_AFTER_THIS_BUILD',
            status: 500,
            unavailable: false,
        })

        expect(screen.getByText(messages.depositAccounts.errors.generic)).toBeInTheDocument()
        expect(screen.queryByText(BACKEND_SENTENCE)).not.toBeInTheDocument()
    })

    /**
     * The API's "contact support" refusals are 409s with no code. They used to
     * read "Try again in a moment", which no number of taps would clear.
     */
    it('offers support on a refusal a retry may never clear', () => {
        const onContactSupport = jest.fn()
        claimFailedWith(
            { corridor: 'SEPA_EU', message: BACKEND_SENTENCE, status: 409, unavailable: false },
            onContactSupport
        )

        expect(screen.getByText(messages.depositAccounts.errors.refused)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.gate.supportCta }))
        expect(onContactSupport).toHaveBeenCalledWith('SEPA_EU', 'blocked')
    })

    it.each([
        ['the provider has not answered', 'DEPOSIT_ACCOUNT_CLAIM_IN_FLIGHT', true],
        ['the refusal has another code', 'SOMETHING_NEW', false],
        ['the refusal has no code', undefined, false],
    ])('calls it "not opened yet" only while there is no answer: %s', (_name, code, waits) => {
        claimFailedWith({ corridor: 'SEPA_EU', message: BACKEND_SENTENCE, code, status: 409, unavailable: false })

        const { errorTitle, notOpenedYet } = messages.depositAccounts.claim
        expect(screen.getByText(waits ? notOpenedYet : errorTitle)).toBeInTheDocument()
        expect(screen.queryByText(waits ? errorTitle : notOpenedYet)).toBeNull()
        expect(screen.getByText(messages.depositAccounts.errors.refused)).toBeInTheDocument()
    })

    it('sends a claim the provider refused to support, not round the retry', () => {
        const onContactSupport = jest.fn()
        claimFailedWith(
            {
                corridor: 'SEPA_EU',
                message: BACKEND_SENTENCE,
                code: 'DEPOSIT_ACCOUNT_PROVIDER_REFUSED',
                status: 409,
                unavailable: false,
            },
            onContactSupport
        )

        expect(screen.getByText(messages.depositAccounts.errors.providerRefused)).toBeInTheDocument()
        // "Trying again won’t help" stands over no button that tries again
        expect(screen.queryByTestId('claim-account')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.gate.supportCta }))
        expect(onContactSupport).toHaveBeenCalledWith('SEPA_EU', 'blocked')
    })

    it('asks a rate-limited user to wait, with no support button', () => {
        claimFailedWith({ corridor: 'SEPA_EU', message: BACKEND_SENTENCE, status: 429, unavailable: false })

        expect(screen.getByText(messages.depositAccounts.errors.tooManyAttempts)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: messages.depositAccounts.gate.supportCta })).not.toBeInTheDocument()
    })

    it('offers no support button on a failure worth one more try', () => {
        claimFailedWith({ corridor: 'SEPA_EU', message: BACKEND_SENTENCE, status: 503, unavailable: false })

        expect(screen.getByText(messages.depositAccounts.errors.generic)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: messages.depositAccounts.gate.supportCta })).not.toBeInTheDocument()
    })

    /**
     * Release 171 support case: with the COP kill switch on, a holder whose
     * account the list hides tried to open a new one and read the generic
     * failure. The paused rail refuses every claim, so the screen says paused,
     * offers a person and no retry.
     */
    it('says a paused rail is paused, with support and no retry', () => {
        const onContactSupport = jest.fn()
        claimFailedWith(
            {
                corridor: 'BANK_TRANSFER_CO',
                message: 'Colombian peso deposits are paused',
                code: 'RAIL_PAUSED',
                status: 409,
                unavailable: false,
            },
            onContactSupport,
            'BANK_TRANSFER_CO'
        )

        const list = messages.depositAccounts.list
        expect(screen.getByText(list.railPausedTitle.replace('{currency}', 'COP'))).toBeInTheDocument()
        expect(screen.getByText(list.railPausedBody.replace('{currency}', 'COP'))).toBeInTheDocument()
        expect(screen.queryByText(messages.depositAccounts.claim.errorTitle)).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Open COP account' })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.gate.supportCta }))
        expect(onContactSupport).toHaveBeenCalledWith('BANK_TRANSFER_CO', 'blocked')
    })

    // TASK-25678 (C26): after the first approval only support changes the residence, so the refusal names support.
    it('names the residence rule on the refusal that carries no code, and offers support', () => {
        const onContactSupport = jest.fn()
        claimFailedWith(
            { corridor: 'SEPA_EU', message: BACKEND_SENTENCE, status: 403, unavailable: false },
            onContactSupport
        )

        expect(screen.getByText(messages.depositAccounts.errors.residenceRestricted)).toBeInTheDocument()
        expect(claimErrorOffersSupport('residenceRestricted')).toBe(true)
        fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.gate.supportCta }))
        expect(onContactSupport).toHaveBeenCalledWith('SEPA_EU', 'blocked')
    })

    it('the residence refusal sends a moved user to support in every catalog, never to update it alone', () => {
        for (const catalog of [messages, esMessages, esArMessages, ptMessages]) {
            const sentence = (catalog as any).depositAccounts.errors.residenceRestricted as string
            expect(sentence).toMatch(/support|soporte|suporte/)
            expect(sentence).not.toMatch(/Update your residence|Actualiza|Actualizá|Atualize/)
        }
    })
})

describe('the paused copy', () => {
    it('exists in every catalog', () => {
        for (const catalog of [messages, esMessages, esArMessages, ptMessages]) {
            const list = (catalog as any).depositAccounts.list
            expect(list.railPausedTitle).toContain('{currency}')
            expect(list.railPausedBody).toContain('{currency}')
        }
    })
})
