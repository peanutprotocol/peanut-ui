import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { FIXTURES } from '@/dev/fixtures/registry'
import type { IUserProfile } from '@/interfaces/interfaces'
import type { IdentityVerification } from '@/types/capabilities'
import { loadMessages } from '@/i18n/app/messages'
import type { AppLocale } from '@/i18n/app/config'
import { ClosedRowDrawer } from '../components/ClosedRowDrawer'
import { closedBankRow } from '../hubRows'
import { buildBankRows } from '@/utils/unlock-payments.utils'

let mockResidence: IUserProfile['residence']
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { residence: mockResidence } }) }))
const mockOpenSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }) }))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
let mockIdentity: IdentityVerification | undefined
jest.mock('@/hooks/useIdentityVerification', () => ({ useIdentityVerification: () => ({ identity: mockIdentity }) }))
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => ({ banking: false, card: false }),
}))

const fixtureProfile = FIXTURES['profile-accounts-card-state-blocked'].responses?.[
    'GET /users/me'
] as Partial<IUserProfile>

beforeEach(() => {
    mockResidence = fixtureProfile.residence
    mockIdentity = undefined
    mockOpenSupport.mockClear()
    mockPush.mockClear()
})

it.each<AppLocale>(['en', 'es-419', 'es-AR', 'pt-BR'])(
    'shows the US state copy in the open capture drawer in %s',
    async (locale) => {
        const messages = await loadMessages(locale)
        const { container } = render(
            <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
                <ClosedRowDrawer closed={{ kind: 'card-restricted', reason: 'geo-blocked' }} onClose={() => {}} />
            </NextIntlClientProvider>
        )
        expect(await screen.findByRole('dialog')).toHaveTextContent(
            messages.profile.unlockPayments.cardNotAvailableStateNote
        )
        // The real portalled drawer satisfies the same checkpoint CI uses.
        expect(
            container.ownerDocument.querySelector('[role="dialog"][data-state="open"][data-testid="closed-row-drawer"]')
        ).toBeVisible()
    }
)

it('uses country copy for a pending move outside the US instead of the state-only copy', async () => {
    mockResidence = {
        ...mockResidence!,
        declared: { ...mockResidence!.declared!, country: 'PT' },
    }
    const messages = await loadMessages('en')
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ClosedRowDrawer closed={{ kind: 'card-restricted', reason: 'geo-blocked' }} onClose={() => {}} />
        </NextIntlClientProvider>
    )
    expect(await screen.findByRole('dialog')).toHaveTextContent(messages.profile.unlockPayments.cardNotAvailableNote)
    expect(screen.queryByText(messages.profile.unlockPayments.cardNotAvailableStateNote)).not.toBeInTheDocument()
})

// TASK-24969: a bank row the provider refused read "Bank transfers aren't available
// for residents of your country", which is false for most refusals
it('words a provider refusal by its reason, never as the residence rule', async () => {
    const messages = await loadMessages('en')
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ClosedRowDrawer closed={{ kind: 'refused', reason: 'some_code_without_app_copy' }} onClose={() => {}} />
        </NextIntlClientProvider>
    )
    const dialog = await screen.findByRole('dialog')
    expect(dialog).not.toHaveTextContent(messages.profile.unlockPayments.bankOnlyNotAvailableNote)
    expect(dialog).toHaveTextContent(
        messages.kyc.supplement.unavailable.replace('{feature}', messages.kyc.documents.bank)
    )
})

// TASK-24969: Bridge refuses one account type per region (bridge_region_unavailable).
// The EUR row names EUR only; the same user's USD row stays usable.
it('names only the refused account when Bridge does not offer it in the region', async () => {
    const rows = buildBankRows({
        bankChips: { brl: 'unlock', ars: 'unlock', usd: 'unlock', mxn: 'unlock', sepa: 'notAvailable' },
        bankWords: { brl: 'not_set_up', ars: 'not_set_up', usd: 'not_set_up', mxn: 'not_set_up', sepa: 'not_approved' },
        closedBecause: { sepa: 'refused' },
        refusalReasons: { sepa: 'bridge_region_unavailable' },
        residenceIso2: 'PT',
        isEuropeResidence: true,
    })
    const eur = rows.find((row) => row.labelKey === 'sepa')!
    const usd = rows.find((row) => row.labelKey === 'usd')!
    expect(closedBankRow(usd, false)).toBeNull()

    const messages = await loadMessages('en')
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ClosedRowDrawer closed={closedBankRow(eur, false)} onClose={() => {}} />
        </NextIntlClientProvider>
    )
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(messages.depositAccounts.list.regionUnavailableBody.replace('{currency}', 'EUR'))
    expect(dialog).not.toHaveTextContent(messages.profile.unlockPayments.bankOnlyNotAvailableNote)
})

// TASK-25133 item 8: a row the ID refusal closed says what every other screen says for that refusal
describe('a row closed by a final ID rejection', () => {
    const open = async (identity: IdentityVerification) => {
        mockIdentity = identity
        const messages = await loadMessages('en')
        render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                <ClosedRowDrawer closed={{ kind: 'identity-rejected' }} onClose={() => {}} />
            </NextIntlClientProvider>
        )
        return screen.findByRole('dialog')
    }

    it('a duplicate filed under regulations too says the duplicate message and prefills that case', async () => {
        const dialog = await open({
            status: 'failed',
            canRetry: false,
            rejectType: 'FINAL',
            rejectLabels: ['DUPLICATE', 'REGULATIONS_VIOLATIONS'],
            reason: { code: 'duplicate_account', userMessage: 'On another account.' },
        })
        expect(dialog).toHaveTextContent(
            'This ID is on another Peanut account, and each person can have one. Log in there. If you lost access, message support.'
        )
        expect(screen.getByTestId('closed-row-title')).toHaveTextContent('Duplicate account')
        expect(dialog).not.toHaveTextContent(/can’t verify you/)
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        // support opens once the drawer has closed
        await waitFor(() => expect(mockOpenSupport).toHaveBeenCalledTimes(1))
        expect(mockOpenSupport.mock.calls[0][0]).toContain('my documents are already on another Peanut account')
    })

    it('the regulations label alone keeps its message', async () => {
        const dialog = await open({ status: 'failed', canRetry: false, rejectLabels: ['REGULATIONS_VIOLATIONS'] })
        expect(dialog).toHaveTextContent('We can’t verify you for Peanut right now')
        expect(screen.getByTestId('closed-row-title')).toHaveTextContent('Verification issue')
    })
})

it('offers the working add-money route as primary CTA when a row is refused or not open', async () => {
    const onOpenWorking = jest.fn()
    const messages = await loadMessages('en')
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ClosedRowDrawer
                closed={{ kind: 'refused', reason: 'provider_rejected', currency: 'USD' }}
                onClose={() => {}}
                workingRoute={{ kind: 'crypto', onOpen: onOpenWorking }}
            />
        </NextIntlClientProvider>
    )
    const button = await screen.findByRole('button', { name: 'Add money with crypto' })
    jest.useFakeTimers()
    fireEvent.click(button)
    jest.runAllTimers()
    jest.useRealTimers()
    expect(onOpenWorking).toHaveBeenCalledTimes(1)
})

it('keeps Contact support as primary CTA for not-offered rows per design.md', async () => {
    const onOpenWorking = jest.fn()
    const messages = await loadMessages('en')
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ClosedRowDrawer
                closed={{ kind: 'not-offered', corridor: 'ACH_US' }}
                onClose={() => {}}
                workingRoute={{ kind: 'crypto', onOpen: onOpenWorking }}
            />
        </NextIntlClientProvider>
    )
    const button = await screen.findByRole('button', { name: 'Contact support' })
    expect(screen.queryByRole('button', { name: /Add money with/i })).toBeNull()
    jest.useFakeTimers()
    fireEvent.click(button)
    jest.runAllTimers()
    jest.useRealTimers()
    expect(mockOpenSupport).toHaveBeenCalledWith('Account not offered: ACH_US')
    expect(onOpenWorking).not.toHaveBeenCalled()
})

// TASK-25678: an approved residence moves through support, so the door says "Change residence" and
// still leads to the residence drawer, which shows the support note.
describe('the residence door', () => {
    const renderResidenceRow = async () => {
        const messages = await loadMessages('en')
        render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                <ClosedRowDrawer
                    closed={{ kind: 'residence', corridor: 'PIX_BR' }}
                    onClose={() => {}}
                    returnTo="/add-money/options"
                />
            </NextIntlClientProvider>
        )
    }

    it('names a residence change for a user with an approved residence, and opens the residence drawer', async () => {
        mockResidence = {
            verified: { country: 'PT', status: 'VERIFIED', updatedAt: null },
            declared: null,
            secondaryDeclaredCountry: null,
        }
        await renderResidenceRow()
        expect(screen.queryByRole('button', { name: 'Update residence' })).not.toBeInTheDocument()
        fireEvent.click(await screen.findByRole('button', { name: 'Change residence' }))
        await waitFor(
            () =>
                expect(mockPush).toHaveBeenCalledWith(
                    '/settings/verification?open=residence&returnTo=%2Fadd-money%2Foptions'
                ),
            { timeout: 2000 }
        )
    })

    it('keeps "Update residence" for a user who only declared one', async () => {
        mockResidence = {
            verified: null,
            declared: { country: 'PT', status: 'UNVERIFIED', updatedAt: null, secondCountry: null },
            secondaryDeclaredCountry: null,
        }
        await renderResidenceRow()
        expect(await screen.findByRole('button', { name: 'Update residence' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Change residence' })).not.toBeInTheDocument()
    })
})

// TASK-25921: the Bridge waitlist is no refusal and no outage. It says where the user stands, never why, and
// offers no support, which cannot lift it.
describe('the Bridge waitlist', () => {
    it.each<AppLocale>(['en', 'es-419', 'es-AR', 'pt-BR'])(
        'a waitlisted corridor reads the waitlist, not the pause, in %s',
        async (locale) => {
            const messages = await loadMessages(locale)
            render(
                <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
                    <ClosedRowDrawer
                        closed={{ kind: 'paused', corridor: 'ACH_US', pauseReason: 'waitlist' }}
                        onClose={() => {}}
                    />
                </NextIntlClientProvider>
            )
            const dialog = await screen.findByRole('dialog')
            expect(dialog).toHaveTextContent(messages.depositAccounts.gate.waitlistTitle)
            expect(dialog).toHaveTextContent(messages.identity.reasons.bank_waitlist)
            expect(screen.queryByRole('button', { name: messages.common.contactSupport })).toBeNull()
            expect(screen.getByRole('button', { name: messages.common.gotIt })).toBeInTheDocument()
        }
    )

    it('a waitlisted corridor leads with the working route', async () => {
        const onOpenWorking = jest.fn()
        const messages = await loadMessages('en')
        render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                <ClosedRowDrawer
                    closed={{ kind: 'paused', corridor: 'SEPA_EU', pauseReason: 'waitlist' }}
                    onClose={() => {}}
                    workingRoute={{ kind: 'crypto', onOpen: onOpenWorking }}
                />
            </NextIntlClientProvider>
        )
        const button = await screen.findByRole('button', { name: 'Add money with crypto' })
        expect(screen.queryByRole('button', { name: messages.common.contactSupport })).toBeNull()
        jest.useFakeTimers()
        fireEvent.click(button)
        jest.runAllTimers()
        jest.useRealTimers()
        expect(onOpenWorking).toHaveBeenCalledTimes(1)
        expect(mockOpenSupport).not.toHaveBeenCalled()
    })

    it('a bank row the waitlist refused takes the waitlist title, not Not available', async () => {
        const messages = await loadMessages('en')
        render(
            <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
                <ClosedRowDrawer
                    closed={{ kind: 'refused', reason: 'bank_waitlist', currency: 'USD' }}
                    onClose={() => {}}
                />
            </NextIntlClientProvider>
        )
        const dialog = await screen.findByRole('dialog')
        expect(dialog).toHaveTextContent(messages.depositAccounts.gate.waitlistTitle)
        expect(dialog).toHaveTextContent(messages.identity.reasons.bank_waitlist)
        expect(dialog).not.toHaveTextContent(messages.depositAccounts.list.badgeNotOffered)
    })
})
