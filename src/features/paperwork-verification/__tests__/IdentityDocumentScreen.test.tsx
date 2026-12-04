import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { KycDocumentPlan } from '@/app/actions/types/kyc-workflow.types'
import { IdentityDocumentScreen } from '../components/IdentityDocumentScreen'
import { PaperworkVerificationTrackingProvider } from '../analytics'
import posthog from 'posthog-js'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

beforeEach(() => jest.clearAllMocks())

jest.mock('../components/IdCardScanAnimation', () => ({ IdCardScanAnimation: () => null }))

const plan = (
    countries: string[],
    {
        types = ['PASSPORT', 'ID_CARD', 'RESIDENCE_PERMIT', 'DRIVERS'],
        proofOfAddressIdCountries,
        documentRefusals,
        documentTypeRefusals,
        features = { qr: true, local: false, card: false, bank: true },
    }: {
        types?: string[]
        proofOfAddressIdCountries?: string[]
        documentRefusals?: KycDocumentPlan['documentRefusals']
        documentTypeRefusals?: KycDocumentPlan['documentTypeRefusals']
        features?: KycDocumentPlan['features']
    } = {}
) =>
    ({
        available: true,
        activeAttemptId: null,
        policyVersion: 'test',
        flow: 'verify-once',
        proofOfAddress: null,
        proofOfAddressIdCountries,
        documentRefusals,
        documentTypeRefusals,
        features,
        routes: [
            {
                id: 'base',
                documents: [{ key: 'identity', code: 'IDENTITY', requiredBy: ['SUMSUB'], types, countries }],
            },
        ],
    }) as KycDocumentPlan

function render({
    documentPlan,
    residence,
    nationality = null,
    onContinue = jest.fn(),
    onChangeResidence,
    error = null,
    tracked = false,
    restart = false,
    frozenDocument = null,
}: {
    documentPlan: KycDocumentPlan
    residence: string
    nationality?: string | null
    onContinue?: jest.Mock
    onChangeResidence?: jest.Mock
    error?: string | null
    /** inside /verify's tracking context, as the flow renders it */
    tracked?: boolean
    restart?: boolean
    frozenDocument?: { type: string; issuingCountry: string } | null
}) {
    const ui = (
        <IdentityDocumentScreen
            plan={documentPlan}
            residence={residence}
            nationality={nationality}
            busy={false}
            error={error}
            restart={restart}
            frozenDocument={frozenDocument}
            onBack={jest.fn()}
            onContinue={onContinue}
            onChangeResidence={onChangeResidence}
        />
    )
    renderWithIntl(
        tracked ? (
            <PaperworkVerificationTrackingProvider value={{ flow: 'paperwork_verification', residence }}>
                {ui}
            </PaperworkVerificationTrackingProvider>
        ) : (
            ui
        )
    )
    return onContinue
}

const option = (type: string, country: string) => screen.queryByTestId(`verify-id-option-${type}-${country}`)

describe('IdentityDocumentScreen: the list', () => {
    it('tracks chrome, residence changes and every document choice with codes only', () => {
        render({
            documentPlan: plan(['ES']),
            residence: 'ES',
            onChangeResidence: jest.fn(),
            error: 'private-typed-value',
            tracked: true,
        })
        fireEvent.click(screen.getByTestId('verify-back'))
        fireEvent.click(screen.getByTestId('verify-id-change-residence'))
        fireEvent.click(option('PASSPORT', 'ES')!)
        const calls = jest.mocked(posthog.capture).mock.calls.filter(([event]) => event === 'control_used')
        expect(calls.map(([, p]) => [p?.screen_id, p?.control, p?.action, p?.value])).toEqual([
            ['documents', 'back', 'tap', undefined],
            ['documents', 'change_residence', 'tap', undefined],
            ['documents', 'document_type', 'select', 'PASSPORT'],
        ])
        expect(JSON.stringify(jest.mocked(posthog.capture).mock.calls)).not.toContain('private-typed-value')
    })

    it('records Other open, its Back to the list or a choice, and never a dismissal with a choice', () => {
        render({
            documentPlan: plan(['DE', 'ES']),
            residence: 'ES',
            nationality: 'DE',
            error: 'private-typed-value',
            tracked: true,
        })
        fireEvent.click(screen.getByTestId('verify-id-other'))
        fireEvent.click(screen.getByText('Back to the list'))
        fireEvent.click(screen.getByTestId('verify-id-other'))
        fireEvent.click(option('DRIVERS', 'ES')!)
        const calls = jest.mocked(posthog.capture).mock.calls.filter(([event]) => event === 'control_used')
        expect(calls.map(([, p]) => [p?.screen_id, p?.control, p?.action, p?.value])).toEqual([
            ['documents', 'other_document', 'open', undefined],
            ['other-document', 'back_to_list', 'tap', undefined],
            ['documents', 'other_document', 'open', undefined],
            ['other-document', 'document_type', 'select', 'DRIVERS'],
        ])
        expect(JSON.stringify(jest.mocked(posthog.capture).mock.calls)).not.toContain('private-typed-value')
    })

    it('records the Other drawer closed without a choice on the list it opened from', async () => {
        render({ documentPlan: plan(['DE', 'ES']), residence: 'ES', nationality: 'DE', tracked: true })
        fireEvent.click(screen.getByTestId('verify-id-other'))
        fireEvent.keyDown(document, { key: 'Escape' })
        await waitFor(() =>
            expect(
                jest
                    .mocked(posthog.capture)
                    .mock.calls.filter(([event]) => event === 'control_used')
                    .map(([, p]) => [p?.screen_id, p?.control, p?.action])
            ).toEqual([
                ['documents', 'other_document', 'open'],
                ['documents', 'other_document', 'dismiss'],
            ])
        )
    })

    it('sends nothing outside the verification flow', () => {
        render({ documentPlan: plan(['ES']), residence: 'ES' })
        fireEvent.click(screen.getByTestId('verify-back'))
        fireEvent.click(option('PASSPORT', 'ES')!)
        expect(jest.mocked(posthog.capture).mock.calls.filter(([event]) => event === 'control_used')).toEqual([])
    })

    it('tracks limited document confirmation and cancellation without duplicating selection', () => {
        render({
            documentPlan: plan(['ES'], { documentTypeRefusals: { ES: { PASSPORT: ['bank'] } } }),
            residence: 'ES',
            error: 'private-typed-value',
            tracked: true,
        })
        fireEvent.click(option('PASSPORT', 'ES')!)
        fireEvent.click(screen.getByTestId('verify-id-limited-back'))
        fireEvent.click(option('PASSPORT', 'ES')!)
        fireEvent.click(screen.getByTestId('verify-id-limited-continue'))
        const calls = jest.mocked(posthog.capture).mock.calls.filter(([event]) => event === 'control_used')
        expect(calls.map(([, p]) => [p?.control, p?.action, p?.value])).toEqual([
            ['document_type', 'select', 'PASSPORT'],
            ['limited_choose_another', 'tap', undefined],
            ['document_type', 'select', 'PASSPORT'],
            ['limited_continue', 'tap', undefined],
        ])
        expect(JSON.stringify(jest.mocked(posthog.capture).mock.calls)).not.toContain('private-typed-value')
    })

    it('lists the permit from the residence and the passport and ID from the nationality; a tap opens that document', () => {
        const onContinue = render({ documentPlan: plan(['DE', 'ES']), residence: 'ES', nationality: 'DE' })
        expect(screen.getByText(/Which document/)).toBeInTheDocument()
        expect(option('RESIDENCE_PERMIT', 'ES')).toHaveTextContent('Issued by Spain')
        expect(option('PASSPORT', 'DE')).toHaveTextContent('Issued by Germany')
        expect(option('ID_CARD', 'DE')).toBeInTheDocument()
        fireEvent.click(option('PASSPORT', 'DE')!)
        expect(onContinue).toHaveBeenCalledWith({ type: 'PASSPORT', issuingCountry: 'DE' })
    })

    // A nationality that only defaulted to the residence must not hide the permit the user holds.
    it('a nationality equal to the residence still lists its residence permit', () => {
        render({ documentPlan: plan(['ES']), residence: 'ES', nationality: 'ES' })
        expect(option('RESIDENCE_PERMIT', 'ES')).toBeInTheDocument()
        expect(option('PASSPORT', 'ES')).toBeInTheDocument()
    })

    it('without a nationality answer, every document is issued by the residence', () => {
        render({ documentPlan: plan(['US']), residence: 'US' })
        expect(option('RESIDENCE_PERMIT', 'US')).toBeInTheDocument()
        expect(option('PASSPORT', 'US')).toBeInTheDocument()
        expect(option('ID_CARD', 'US')).toBeInTheDocument()
    })

    it('leaves out a document or a country the plan does not accept', () => {
        render({ documentPlan: plan(['ES'], { types: ['PASSPORT'] }), residence: 'ES', nationality: 'DE' })
        expect(option('PASSPORT', 'DE')).toBeNull()
        expect(option('ID_CARD', 'DE')).toBeNull()
        expect(option('RESIDENCE_PERMIT', 'ES')).toBeNull()
    })

    it('says a proof of address follows for an ID country that needs one', () => {
        render({
            documentPlan: plan(['KZ', 'RU'], { proofOfAddressIdCountries: ['RU'] }),
            residence: 'KZ',
            nationality: 'RU',
        })
        expect(option('PASSPORT', 'RU')).toHaveTextContent('Issued by Russia. You’ll also add a proof of address.')
        expect(option('RESIDENCE_PERMIT', 'KZ')).not.toHaveTextContent('proof of address')
    })

    it('names both countries when the plan takes no document from either, instead of an empty list', () => {
        render({ documentPlan: plan(['US']), residence: 'BO', nationality: 'GB' })
        expect(screen.getByTestId('verify-id-none-accepted')).toHaveTextContent(
            'We can’t verify documents issued by United Kingdom or Bolivia yet.'
        )
        expect(screen.queryByTestId('verify-id-other')).toBeNull()
    })

    it('hides Other document when it holds nothing', () => {
        render({ documentPlan: plan(['GB'], { types: ['PASSPORT'] }), residence: 'BO', nationality: 'GB' })
        expect(option('PASSPORT', 'GB')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-id-other')).toBeNull()
        expect(screen.queryByTestId('verify-id-none-accepted')).toBeNull()
    })

    it('Change residence opens the residence change', () => {
        const onChangeResidence = jest.fn()
        render({ documentPlan: plan(['ES']), residence: 'ES', onChangeResidence })
        fireEvent.click(screen.getByTestId('verify-id-change-residence'))
        expect(onChangeResidence).toHaveBeenCalled()
    })
})

describe('IdentityDocumentScreen: other documents', () => {
    it('lists the licences and a dual resident’s documents from the residence', () => {
        const onContinue = render({ documentPlan: plan(['DE', 'ES']), residence: 'ES', nationality: 'DE' })
        fireEvent.click(screen.getByTestId('verify-id-other'))
        const drawer = within(screen.getByTestId('verify-id-other-drawer'))
        expect(drawer.getByTestId('verify-id-option-DRIVERS-ES')).toBeInTheDocument()
        expect(drawer.getByTestId('verify-id-option-DRIVERS-DE')).toBeInTheDocument()
        expect(drawer.getByTestId('verify-id-option-PASSPORT-ES')).toBeInTheDocument()
        expect(drawer.queryByText(/visas, work permits and student cards/i)).not.toBeInTheDocument()
        fireEvent.click(drawer.getByTestId('verify-id-option-DRIVERS-ES'))
        expect(onContinue).toHaveBeenCalledWith({ type: 'DRIVERS', issuingCountry: 'ES' })
    })

    // Slava, 2026-10-26: no picking a document from a country of the user's choice.
    it('offers no document from another country', () => {
        render({ documentPlan: plan(['DE', 'ES', 'PL']), residence: 'ES', nationality: 'DE' })
        fireEvent.click(screen.getByTestId('verify-id-other'))
        expect(screen.queryByText('A document from another country')).toBeNull()
        expect(screen.queryByTestId('verify-id-another-country')).toBeNull()
        expect(option('PASSPORT', 'PL')).toBeNull()
    })
})

describe('IdentityDocumentScreen: one extra document and the exit', () => {
    it('lists a single extra document in the main list instead of behind "Other document"', () => {
        const onContinue = render({ documentPlan: plan(['ES']), residence: 'ES' })
        expect(screen.queryByTestId('verify-id-other')).toBeNull()
        fireEvent.click(option('DRIVERS', 'ES')!)
        expect(onContinue).toHaveBeenCalledWith({ type: 'DRIVERS', issuingCountry: 'ES' })
    })

    it('keeps "Other document" when more than one extra document is offered', () => {
        render({ documentPlan: plan(['DE', 'ES']), residence: 'ES', nationality: 'DE' })
        fireEvent.click(screen.getByTestId('verify-id-other'))
        const drawer = within(screen.getByTestId('verify-id-other-drawer'))
        expect(drawer.getByTestId('verify-id-option-DRIVERS-ES')).toBeInTheDocument()
        expect(drawer.getByTestId('verify-id-option-DRIVERS-DE')).toBeInTheDocument()
    })

    it('asks before leaving and leaves only on Exit', () => {
        const onExit = jest.fn()
        renderWithIntl(
            <IdentityDocumentScreen
                plan={plan(['ES'])}
                residence="ES"
                busy={false}
                error={null}
                onBack={jest.fn()}
                onExit={onExit}
                onContinue={jest.fn()}
            />
        )
        fireEvent.click(screen.getByTestId('verify-id-exit'))
        const drawer = within(screen.getByTestId('verify-id-exit-drawer'))
        expect(drawer.getByText('Exit for now?')).toBeInTheDocument()
        // staying continues the ID check, so the button carries that action's one label
        expect(drawer.getByTestId('verify-id-exit-stay')).toHaveTextContent('Continue')
        fireEvent.click(drawer.getByTestId('verify-id-exit-stay'))
        expect(onExit).not.toHaveBeenCalled()
        fireEvent.click(screen.getByTestId('verify-id-exit'))
        fireEvent.click(within(screen.getByTestId('verify-id-exit-drawer')).getByTestId('verify-id-exit-confirm'))
        expect(onExit).toHaveBeenCalledTimes(1)
    })

    it('has no exit when the flow gives none', () => {
        render({ documentPlan: plan(['ES']), residence: 'ES' })
        expect(screen.queryByTestId('verify-id-exit')).toBeNull()
    })
})

describe('IdentityDocumentScreen: temporary protection', () => {
    const withProtection = (countries: string[], proofOfAddress = false) =>
        ({
            ...plan(['PL', 'UA']),
            temporaryProtection: { countries, until: '2027-03-04', proofOfAddress },
        }) as KycDocumentPlan

    // Slava, 2026-10-26: a Ukrainian holds it where they live, so it leads their list.
    it('leads the main list for a Ukrainian, issued where they live, and sends it as picked', () => {
        const onContinue = render({
            documentPlan: withProtection(['PL']),
            residence: 'PL',
            nationality: 'UA',
        })
        const row = screen.getByTestId('verify-id-option-TEMPORARY_PROTECTION-PL')
        expect(screen.getAllByTestId(/^verify-id-option-/)[0]).toBe(row)
        expect(row).toHaveTextContent('Temporary protection for Ukrainians')
        expect(row).toHaveTextContent('Issued by Poland')
        expect(row).not.toHaveTextContent('paper')
        fireEvent.click(screen.getByTestId('verify-id-other'))
        expect(
            within(screen.getByTestId('verify-id-other-drawer')).queryByTestId(
                'verify-id-option-TEMPORARY_PROTECTION-PL'
            )
        ).toBeNull()
        fireEvent.click(row)
        expect(onContinue).toHaveBeenCalledWith({ type: 'TEMPORARY_PROTECTION', issuingCountry: 'PL' })
    })

    // Slava, 2026-10-26: a bank user verifying with it gives a proof of address too, and the row says so.
    it('says when the sheet brings a proof of address', () => {
        render({
            documentPlan: withProtection(['PL'], true),
            residence: 'PL',
            nationality: 'UA',
        })
        expect(screen.getByTestId('verify-id-option-TEMPORARY_PROTECTION-PL')).toHaveTextContent('proof of address')
    })

    it('stays under Other documents for anyone but a Ukrainian', () => {
        render({ documentPlan: withProtection(['PL']), residence: 'PL', nationality: 'DE' })
        expect(option('TEMPORARY_PROTECTION', 'PL')).toBeNull()
        fireEvent.click(screen.getByTestId('verify-id-other'))
        expect(
            within(screen.getByTestId('verify-id-other-drawer')).getByTestId('verify-id-option-TEMPORARY_PROTECTION-PL')
        ).toBeInTheDocument()
    })

    // The server's plan decides who is offered it; the app keeps no rule of its own.
    it('is offered whenever the server plan carries it, with no tie to Ukraine on the device', () => {
        render({ documentPlan: withProtection(['PL']), residence: 'PL', nationality: null })
        fireEvent.click(screen.getByTestId('verify-id-other'))
        expect(
            within(screen.getByTestId('verify-id-other-drawer')).getByTestId('verify-id-option-TEMPORARY_PROTECTION-PL')
        ).toBeInTheDocument()
    })

    it('is not offered when the API sends no temporary protection', () => {
        render({ documentPlan: plan(['PL', 'UA']), residence: 'PL' })
        expect(screen.queryByTestId('verify-id-other')).toBeNull()
        expect(screen.queryByText('Temporary protection for Ukrainians')).toBeNull()
    })
})

// Slava, 2026-10-26: the nationality's own passport and ID stay in view, greyed, when the route refuses them.
describe('IdentityDocumentScreen: a nationality whose IDs the route refuses', () => {
    it('shows its passport and ID card greyed, not tappable, as not accepted', () => {
        const onContinue = render({ documentPlan: plan(['PT']), residence: 'PT', nationality: 'UA' })
        for (const type of ['PASSPORT', 'ID_CARD']) {
            const row = screen.getByTestId(`verify-id-refused-${type}-UA`)
            expect(row).toHaveTextContent('Issued by Ukraine. Can’t be used. Not accepted.')
            expect(row).toHaveAttribute('aria-disabled', 'true')
            fireEvent.click(row)
        }
        expect(onContinue).not.toHaveBeenCalled()
        expect(option('RESIDENCE_PERMIT', 'PT')).toBeInTheDocument()
    })

    it('shows none when the route takes the nationality’s IDs', () => {
        render({ documentPlan: plan(['PT', 'UA']), residence: 'PT', nationality: 'UA' })
        expect(screen.queryByTestId('verify-id-refused-PASSPORT-UA')).toBeNull()
        expect(option('PASSPORT', 'UA')).toBeInTheDocument()
    })
})

// Slava, 2026-10-27: a Venezuelan in Argentina was offered their passport with nothing said about the card it closes.
describe('IdentityDocumentScreen: an ID that closes features the user asked for', () => {
    const NONE = { qr: false, local: false, card: false, bank: false }
    const venezuelan = (features: KycDocumentPlan['features']) =>
        plan(['AR', 'VE'], { documentRefusals: { VE: ['card'] }, features })

    it('says what a partly refused ID closes, and asks before Sumsub opens', () => {
        const onContinue = render({
            documentPlan: venezuelan({ ...NONE, qr: true, card: true }),
            residence: 'AR',
            nationality: 'VE',
        })
        const passport = option('PASSPORT', 'VE')!
        expect(passport).toHaveTextContent('Issued by Venezuela. The Peanut card isn’t available with this document.')
        expect(option('RESIDENCE_PERMIT', 'AR')).not.toHaveTextContent('isn’t available')
        fireEvent.click(passport)
        expect(onContinue).not.toHaveBeenCalled()
        const drawer = within(screen.getByTestId('verify-id-limited-drawer'))
        expect(drawer.getByText('Continue with this document?')).toBeInTheDocument()
        expect(drawer.getByText('The Peanut card isn’t available with this document.')).toBeInTheDocument()
        expect(drawer.getByText('A document issued by Argentina doesn’t have this limit.')).toBeInTheDocument()
        fireEvent.click(drawer.getByTestId('verify-id-limited-continue'))
        expect(onContinue).toHaveBeenCalledWith({ type: 'PASSPORT', issuingCountry: 'VE' })
    })

    it('Choose another document closes the question and opens nothing', () => {
        const onContinue = render({
            documentPlan: venezuelan({ ...NONE, qr: true, card: true }),
            residence: 'AR',
            nationality: 'VE',
        })
        fireEvent.click(option('ID_CARD', 'VE')!)
        fireEvent.click(screen.getByTestId('verify-id-limited-back'))
        expect(onContinue).not.toHaveBeenCalled()
        fireEvent.click(option('RESIDENCE_PERMIT', 'AR')!)
        expect(onContinue).toHaveBeenCalledWith({ type: 'RESIDENCE_PERMIT', issuingCountry: 'AR' })
    })

    it('greys out an ID that closes every feature asked for, in the list and under Other documents', () => {
        const onContinue = render({
            documentPlan: venezuelan({ ...NONE, card: true }),
            residence: 'AR',
            nationality: 'VE',
        })
        for (const type of ['PASSPORT', 'ID_CARD']) {
            const row = screen.getByTestId(`verify-id-refused-${type}-VE`)
            expect(row).toHaveTextContent('Issued by Venezuela. Can’t be used for what you picked.')
            expect(row).toHaveAttribute('aria-disabled', 'true')
            fireEvent.click(row)
        }
        expect(option('PASSPORT', 'VE')).toBeNull()
        fireEvent.click(screen.getByTestId('verify-id-other'))
        const drawer = within(screen.getByTestId('verify-id-other-drawer'))
        expect(drawer.getByTestId('verify-id-refused-DRIVERS-VE')).toHaveAttribute('aria-disabled', 'true')
        expect(screen.queryByTestId('verify-id-limited-drawer')).toBeNull()
        expect(onContinue).not.toHaveBeenCalled()
        fireEvent.click(drawer.getByTestId('verify-id-option-DRIVERS-AR'))
        expect(onContinue).toHaveBeenCalledWith({ type: 'DRIVERS', issuingCountry: 'AR' })
    })

    it('shows the greyed IDs rather than an empty list when every offered ID closes everything', () => {
        render({
            documentPlan: plan(['VE'], { documentRefusals: { VE: ['card'] }, features: { ...NONE, card: true } }),
            residence: 'VE',
        })
        expect(screen.getByTestId('verify-id-refused-PASSPORT-VE')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-id-none-accepted')).toBeNull()
    })

    it('opens an ID straight away when the plan names no refusal for it', () => {
        const onContinue = render({
            documentPlan: plan(['AR', 'VE'], { features: { ...NONE, qr: true, card: true } }),
            residence: 'AR',
            nationality: 'VE',
        })
        fireEvent.click(option('PASSPORT', 'VE')!)
        expect(onContinue).toHaveBeenCalledWith({ type: 'PASSPORT', issuingCountry: 'VE' })
        expect(screen.queryByTestId('verify-id-limited-drawer')).toBeNull()
    })
})

// The old card and Manteca levels refuse some driver's licences in Sumsub; the API keeps them refused per type.
describe("IdentityDocumentScreen: a driver's licence the API refuses for a feature", () => {
    const NONE = { qr: false, local: false, card: false, bank: false }
    const german = (features: KycDocumentPlan['features']) =>
        plan(['DE'], { documentTypeRefusals: { DE: { DRIVERS: ['card'] } }, features })

    it('greys out a German licence for the card alone and keeps the German ID card', () => {
        const onContinue = render({ documentPlan: german({ ...NONE, card: true }), residence: 'DE' })
        expect(screen.queryByTestId('verify-id-other')).toBeNull()
        expect(screen.getByTestId('verify-id-refused-DRIVERS-DE')).toHaveAttribute('aria-disabled', 'true')
        expect(screen.queryByTestId('verify-id-option-DRIVERS-DE')).toBeNull()
        fireEvent.click(option('ID_CARD', 'DE')!)
        expect(onContinue).toHaveBeenCalledWith({ type: 'ID_CARD', issuingCountry: 'DE' })
    })

    it('says a German licence closes the card when the bank is asked too', () => {
        const onContinue = render({ documentPlan: german({ ...NONE, card: true, bank: true }), residence: 'DE' })
        const licence = screen.getByTestId('verify-id-option-DRIVERS-DE')
        expect(licence).toHaveTextContent('The Peanut card isn’t available with this document.')
        fireEvent.click(licence)
        expect(onContinue).not.toHaveBeenCalled()
        expect(
            within(screen.getByTestId('verify-id-limited-drawer')).getByText('Continue with this document?')
        ).toBeInTheDocument()
    })

    it('greys out an Argentine licence for a Manteca local account alone', () => {
        render({
            documentPlan: plan(['AR'], {
                documentTypeRefusals: { AR: { DRIVERS: ['local'] } },
                features: { ...NONE, local: true },
            }),
            residence: 'AR',
        })
        expect(screen.getByTestId('verify-id-refused-DRIVERS-AR')).toHaveAttribute('aria-disabled', 'true')
        expect(option('ID_CARD', 'AR')).toBeInTheDocument()
    })
})

// "ID from another country": any country the route accepts, with the same rules as the main list.
describe('IdentityDocumentScreen: an ID from another country', () => {
    const NONE = { qr: false, local: false, card: false, bank: false }
    const openCountries = () => {
        fireEvent.click(screen.getByTestId('verify-id-other-country'))
        return within(screen.getByTestId('verify-id-other-country-drawer'))
    }
    const pickCountry = (name: string) => {
        const drawer = openCountries()
        fireEvent.focus(drawer.getByRole('combobox'))
        fireEvent.click(drawer.getByRole('option', { name }))
        return drawer
    }

    it('shows one line under the list', () => {
        render({ documentPlan: plan(['ES', 'FR']), residence: 'ES' })
        expect(screen.getByTestId('verify-id-other-country')).toHaveTextContent('ID from another country')
    })

    it('is hidden when a document is already frozen', () => {
        render({
            documentPlan: plan(['ES', 'FR']),
            residence: 'ES',
            frozenDocument: { type: 'PASSPORT', issuingCountry: 'ES' },
        })
        expect(screen.queryByTestId('verify-id-other-country')).toBeNull()
    })

    it('lists the countries of the route, minus the residence and the nationality the lists above show', () => {
        render({ documentPlan: plan(['ES', 'FR', 'DE', 'PT']), residence: 'ES', nationality: 'DE' })
        const drawer = openCountries()
        fireEvent.focus(drawer.getByRole('combobox'))
        expect(drawer.getAllByRole('option').map((o) => o.textContent)).toEqual(['France', 'Portugal'])
        // a restricted country is not on the route, so it is never offered
        expect(drawer.queryByRole('option', { name: 'North Korea' })).toBeNull()
    })

    it('filters the long list as the user types', () => {
        const everyCountry = ['ES', 'FR', 'DE', 'PT', 'IT', 'NL', 'BE', 'AT', 'IE', 'GB', 'MX', 'AR', 'BR', 'US']
        render({ documentPlan: plan(everyCountry), residence: 'ES' })
        const drawer = openCountries()
        const input = drawer.getByRole('combobox')
        fireEvent.focus(input)
        fireEvent.change(input, { target: { value: 'ger' } })
        expect(drawer.getAllByRole('option').map((o) => o.textContent)).toEqual(['Germany'])
    })

    it('lists the passport, ID card and driver’s licence a country issues, never a residence permit', () => {
        render({ documentPlan: plan(['ES', 'FR']), residence: 'ES' })
        const drawer = pickCountry('France')
        expect(drawer.getByTestId('verify-id-option-PASSPORT-FR')).toHaveTextContent('Issued by France')
        expect(drawer.getByTestId('verify-id-option-ID_CARD-FR')).toBeInTheDocument()
        expect(drawer.getByTestId('verify-id-option-DRIVERS-FR')).toBeInTheDocument()
        expect(drawer.queryByTestId('verify-id-option-RESIDENCE_PERMIT-FR')).toBeNull()
    })

    it('lists only the document types the route allows for the country', () => {
        render({ documentPlan: plan(['ES', 'FR'], { types: ['PASSPORT', 'ID_CARD'] }), residence: 'ES' })
        const drawer = pickCountry('France')
        expect(drawer.getByTestId('verify-id-option-PASSPORT-FR')).toBeInTheDocument()
        expect(drawer.queryByTestId('verify-id-option-DRIVERS-FR')).toBeNull()
    })

    it('freezes the pick before Sumsub opens: the choice is the country and type picked', () => {
        const onContinue = render({ documentPlan: plan(['ES', 'FR']), residence: 'ES' })
        fireEvent.click(pickCountry('France').getByTestId('verify-id-option-ID_CARD-FR'))
        expect(onContinue).toHaveBeenCalledTimes(1)
        expect(onContinue).toHaveBeenCalledWith({ type: 'ID_CARD', issuingCountry: 'FR' })
    })

    it('notes the proof of address and applies the closing rules the main list uses', () => {
        const onContinue = render({
            documentPlan: plan(['ES', 'FR', 'GB'], {
                proofOfAddressIdCountries: ['FR'],
                documentRefusals: { GB: ['card'] },
                documentTypeRefusals: { FR: { DRIVERS: ['card'] } },
                features: { ...NONE, card: true },
            }),
            residence: 'ES',
        })
        const france = pickCountry('France')
        expect(france.getByTestId('verify-id-option-PASSPORT-FR')).toHaveTextContent(
            'Issued by France. You’ll also add a proof of address.'
        )
        expect(france.getByTestId('verify-id-refused-DRIVERS-FR')).toHaveAttribute('aria-disabled', 'true')
        fireEvent.focus(france.getByRole('combobox'))
        fireEvent.click(france.getByRole('option', { name: 'United Kingdom' }))
        expect(france.getByTestId('verify-id-refused-PASSPORT-GB')).toHaveTextContent(
            'Issued by United Kingdom. Can’t be used for what you picked.'
        )
        expect(onContinue).not.toHaveBeenCalled()
    })

    it('asks before opening Sumsub on a document that closes some of the picks', () => {
        const onContinue = render({
            documentPlan: plan(['ES', 'FR'], {
                documentTypeRefusals: { FR: { DRIVERS: ['card'] } },
                features: { ...NONE, card: true, bank: true },
            }),
            residence: 'ES',
        })
        fireEvent.click(pickCountry('France').getByTestId('verify-id-option-DRIVERS-FR'))
        expect(onContinue).not.toHaveBeenCalled()
        fireEvent.click(
            within(screen.getByTestId('verify-id-limited-drawer')).getByTestId('verify-id-limited-continue')
        )
        expect(onContinue).toHaveBeenCalledWith({ type: 'DRIVERS', issuingCountry: 'FR' })
    })

    it('on a restart, greys against the open picks the API left, not the saved ones', () => {
        render({
            documentPlan: {
                ...plan(['ES', 'FR'], {
                    documentTypeRefusals: { FR: { DRIVERS: ['card'] } },
                    features: { ...NONE, local: true, card: true },
                }),
                openFeatures: { ...NONE, card: true },
            },
            residence: 'ES',
            restart: true,
        })
        expect(pickCountry('France').getByTestId('verify-id-refused-DRIVERS-FR')).toBeInTheDocument()
    })

    it('records the open and the type picked with codes only', () => {
        render({ documentPlan: plan(['ES', 'FR']), residence: 'ES', tracked: true })
        fireEvent.click(pickCountry('France').getByTestId('verify-id-option-PASSPORT-FR'))
        const calls = jest.mocked(posthog.capture).mock.calls.filter(([event]) => event === 'control_used')
        expect(calls.map(([, p]) => [p?.screen_id, p?.control, p?.action, p?.value])).toEqual([
            ['documents', 'other_country', 'open', undefined],
            ['other-country', 'country', 'select', undefined],
            ['other-country', 'document_type', 'select', 'PASSPORT'],
        ])
        expect(JSON.stringify(jest.mocked(posthog.capture).mock.calls)).not.toContain('"FR"')
    })
})
