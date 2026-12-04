/** @jest-environment jsdom */
import React from 'react'
import { render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import ResidenceChangeDrawer from '@/components/Profile/views/ResidenceChangeDrawer'
import { updateUserById } from '@/app/actions/users'
import { readSecondResidence, storeSecondResidence } from '@/utils/declared-residence.storage'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { PaperworkVerificationTrackingProvider } from '@/features/paperwork-verification/analytics'

jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('@/app/actions/users', () => ({ updateUserById: jest.fn() }))
let mockRestrictionsKnown = true
jest.mock('@/hooks/useResidenceRestrictionSets', () => ({
    useResidenceRestrictionSets: () =>
        mockRestrictionsKnown
            ? {
                  full: new Set(['RU']),
                  cardOnly: new Set<string>(),
                  bankingOnly: new Set<string>(),
                  refusedIdIssuers: new Set<string>(),
                  bankingNewCustomersOnly: new Set<string>(),
              }
            : null,
}))
const mockOpenSupportWithMessage = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => ({ openSupportWithMessage: mockOpenSupportWithMessage }),
}))
const mockedUpdate = updateUserById as jest.MockedFunction<typeof updateUserById>

const render = (props?: Partial<React.ComponentProps<typeof ResidenceChangeDrawer>>) => {
    const onClose = jest.fn()
    const onSaved = jest.fn()
    rtlRender(
        <ResidenceChangeDrawer
            visible
            onClose={onClose}
            userId="u1"
            declared="ES"
            approved={null}
            onSaved={onSaved}
            {...props}
        />,
        { wrapper: IntlWrapper }
    )
    return { onClose, onSaved }
}

describe('ResidenceChangeDrawer, residence approved', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        window.localStorage.clear()
    })

    it('heads the drawer with the approved country and its flag, and shows the way to support, with no editor and no save', () => {
        render({ declared: 'BR', approved: 'BR' })
        expect(screen.getByRole('heading', { name: 'Brazil' })).toBeInTheDocument()
        expect(screen.getByText('Your country of residence')).toBeInTheDocument()
        expect(screen.getByRole('dialog').querySelector('img[src*="/flags/br.svg"]')).not.toBeNull()
        expect(screen.queryByRole('heading', { name: 'Residence' })).not.toBeInTheDocument()
        expect(screen.getByText('Moved to another country? Contact support to change it.')).toBeInTheDocument()
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
        expect(screen.queryByText('Save')).not.toBeInTheDocument()
    })

    it('keeps the approved country when the declared one differs', () => {
        render({ declared: 'ES', approved: 'BR' })
        expect(screen.getByRole('heading', { name: 'Brazil' })).toBeInTheDocument()
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    })

    it('opens support with the residence request prefill', () => {
        render({ approved: 'PT' })
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith('Residence change request')
    })

    it('explains the document in a tooltip, and never writes the residence', () => {
        render({ approved: 'PT' })
        fireEvent.click(screen.getByRole('button', { name: 'What you need to change it' }))
        expect(
            screen.getByText(
                "You'll need an official ID issued by your new country, such as a residence permit or passport."
            )
        ).toBeInTheDocument()
        expect(mockedUpdate).not.toHaveBeenCalled()
    })

    // C10: a missing, ended or Sumsub-only approval has no verified country; the API still refuses the editor's write.
    it('shows the way to support, with no editor, when the API marks the residence support-only', () => {
        render({ declared: 'ES', approved: null, supportOnly: true })
        expect(screen.getByRole('heading', { name: 'Residence' })).toBeInTheDocument()
        expect(screen.queryByText('Your country of residence')).not.toBeInTheDocument()
        expect(screen.getByRole('dialog').querySelector('img[src*="/flags/"]')).toBeNull()
        expect(screen.getByText('Moved to another country? Contact support to change it.')).toBeInTheDocument()
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
        expect(screen.queryByText('Save')).not.toBeInTheDocument()
    })

    // C11: a move support opened is shown in the note, and support gets the state in the prefill.
    it('shows a move under review and tells support so', () => {
        render({ approved: 'PT', move: { country: 'ES', state: 'in_review' } })
        expect(screen.getByText('Your move to Spain is under review.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith('Residence change under review')
    })

    it('shows a move waiting for the document and tells support so', () => {
        render({ approved: 'PT', move: { country: 'ES', state: 'waiting' } })
        expect(screen.getByText('Your move to Spain is waiting for your document.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith('Residence change waiting for the document')
    })

    it('shows a move Sumsub refused and tells support so', () => {
        render({ approved: 'PT', move: { country: 'ES', state: 'refused' } })
        expect(screen.getByText('Your move to Spain was not approved.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledWith('Residence change not approved')
    })
})

describe('ResidenceChangeDrawer', () => {
    beforeEach(() => {
        mockRestrictionsKnown = true
        jest.clearAllMocks()
        window.localStorage.clear()
        mockedUpdate.mockResolvedValue({ data: undefined })
    })

    it('saves the declared residence, refetches and closes', async () => {
        const { onClose, onSaved } = render()
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(mockedUpdate).toHaveBeenCalledWith({ userId: 'u1', residenceCountry: 'ES' })
        expect(onSaved).toHaveBeenCalled()
    })

    it('changing the dropdown only updates the selection; Save persists it', async () => {
        const { onClose } = render({ declared: 'BR' })
        for (const country of ['France', 'Germany']) {
            fireEvent.click(screen.getByRole('combobox'))
            fireEvent.click(screen.getByText(country))
        }
        expect(mockedUpdate).not.toHaveBeenCalled()
        expect(screen.getByText('Save').closest('button')).not.toBeDisabled()
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(mockedUpdate).toHaveBeenCalledWith({ userId: 'u1', residenceCountry: 'DE' })
    })

    it('offers no document submission and no review state', () => {
        render()
        expect(screen.queryByText('Submit documents')).not.toBeInTheDocument()
        expect(screen.queryByText(/under review/i)).not.toBeInTheDocument()
    })

    it('a failed save surfaces the error and never closes', async () => {
        mockedUpdate.mockResolvedValue({ error: 'nope' })
        const { onClose } = render()
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(screen.getByText('nope')).toBeInTheDocument())
        expect(onClose).not.toHaveBeenCalled()
    })

    // The user was approved after this screen loaded: the API answers 409 and names support.
    it('a refused write names support in the app language', async () => {
        mockedUpdate.mockResolvedValue({ error: 'Conflict', code: 'RESIDENCE_CHANGE_SUPPORT_ONLY' })
        const { onClose } = render()
        fireEvent.click(screen.getByText('Save'))
        // the error callout turns "contact support" into the support link itself
        await waitFor(() => expect(screen.getByText(/To change your country of residence,/)).toBeInTheDocument())
        expect(screen.getByRole('button', { name: 'contact support' })).toBeInTheDocument()
        expect(onClose).not.toHaveBeenCalled()
    })

    // A dual-residence pair is stricter than either country alone: the
    // restriction hook intersects both slots. Promoting the second document
    // country must therefore SWAP the pair, not overwrite the primary and
    // leave both slots holding the same country — that silently drops the
    // outgoing country from the intersection.
    it('promoting the second document country swaps the pair instead of dropping one', async () => {
        storeSecondResidence('u1', 'FR')
        const { onClose } = render({ declared: 'ES' })
        fireEvent.click(screen.getByRole('combobox'))
        fireEvent.click(screen.getByText('France'))
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        // both slots travel with the request: the server pair is the durable
        // one, and a local-only swap would just hide the loss on this device
        expect(mockedUpdate).toHaveBeenCalledWith({
            userId: 'u1',
            residenceCountry: 'FR',
            secondResidenceCountry: 'ES',
        })
        expect(readSecondResidence('u1')).toBe('ES')
    })

    it('moving to a country in neither slot leaves the second document alone', async () => {
        storeSecondResidence('u1', 'FR')
        const { onClose } = render({ declared: 'ES' })
        fireEvent.click(screen.getByRole('combobox'))
        fireEvent.click(screen.getByText('Germany'))
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(mockedUpdate).toHaveBeenCalledWith({ userId: 'u1', residenceCountry: 'DE' })
        expect(readSecondResidence('u1')).toBe('FR')
    })

    // The device mirror is absent on a fresh device, so trusting it there is
    // exactly what let a reorder wipe the outgoing country. The durable value
    // comes from /users/me.
    it('swaps from the server value with no device mirror at all', async () => {
        const { onClose } = render({ declared: 'ES', declaredSecond: 'FR' })
        fireEvent.click(screen.getByRole('combobox'))
        fireEvent.click(screen.getByText('France'))
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(mockedUpdate).toHaveBeenCalledWith({
            userId: 'u1',
            residenceCountry: 'FR',
            secondResidenceCountry: 'ES',
        })
    })

    it('prefers the server value over a stale device mirror', async () => {
        storeSecondResidence('u1', 'DE')
        const { onClose } = render({ declared: 'ES', declaredSecond: 'FR' })
        fireEvent.click(screen.getByRole('combobox'))
        fireEvent.click(screen.getByText('France'))
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(mockedUpdate).toHaveBeenCalledWith({
            userId: 'u1',
            residenceCountry: 'FR',
            secondResidenceCountry: 'ES',
        })
    })

    it('a server answer of no second residence keeps a stale device mirror from reordering', async () => {
        storeSecondResidence('u1', 'FR')
        const { onClose } = render({ declared: 'ES', declaredSecond: null })
        fireEvent.click(screen.getByRole('combobox'))
        fireEvent.click(screen.getByText('France'))
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(mockedUpdate).toHaveBeenCalledWith({ userId: 'u1', residenceCountry: 'FR' })
    })

    it('warns when the picked country is restricted', () => {
        render({ declared: 'RU' })
        expect(
            screen.getByText(
                "Heads up: bank transfers and card issuing aren't available for residents of this country."
            )
        ).toBeInTheDocument()
    })
    it('shows no restriction note when lists are unknown', () => {
        mockRestrictionsKnown = false
        render({ declared: 'RU' })
        expect(screen.queryByText(/Heads up:/)).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    })
})

describe('ResidenceChangeDrawer control analytics', () => {
    const controls = () =>
        (posthog.capture as jest.Mock).mock.calls
            .filter(([event]) => event === ANALYTICS_EVENTS.CONTROL_USED)
            .map(([, props]) => props)
    const renderInFlow = () => {
        const onClose = jest.fn()
        rtlRender(
            <PaperworkVerificationTrackingProvider
                value={{ flow: 'paperwork_verification', residence: 'BR', features: { card: true } }}
            >
                <ResidenceChangeDrawer
                    visible
                    onClose={onClose}
                    userId="u1"
                    declared="BR"
                    approved={null}
                    onSaved={jest.fn()}
                />
            </PaperworkVerificationTrackingProvider>,
            { wrapper: IntlWrapper }
        )
        return onClose
    }

    beforeEach(() => {
        mockRestrictionsKnown = true
        jest.clearAllMocks()
        window.localStorage.clear()
        mockedUpdate.mockResolvedValue({ data: undefined })
    })

    it("reports the country pick and the save inside /verify's flow, never the typed search", async () => {
        const onClose = renderInFlow()
        fireEvent.click(screen.getByRole('combobox'))
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'privatequery' } })
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Fra' } })
        fireEvent.click(screen.getByText('France'))
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(controls().map(({ control, action, value }) => [control, action, value])).toEqual([
            ['residence_country', 'select', 'FR'],
            ['save', 'tap', undefined],
        ])
        expect(controls()).toEqual(
            controls().map(() =>
                expect.objectContaining({
                    flow: 'paperwork_verification',
                    residence: 'BR',
                    feature_card: true,
                    screen_id: 'change-residence',
                })
            )
        )
        expect(JSON.stringify((posthog.capture as jest.Mock).mock.calls)).not.toContain('privatequery')
    })

    it('reports a Save, and a close without one as a dismissal', async () => {
        const onClose = renderInFlow()
        fireEvent.click(screen.getByText('Save'))
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        fireEvent.keyDown(document, { key: 'Escape' })
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2))
        expect(controls().map(({ control, action }) => `${control}:${action}`)).toEqual([
            'save:tap',
            'change_residence:dismiss',
        ])
    })

    it('sends nothing from the profile page, outside the flow', () => {
        render({ declared: 'BR' })
        fireEvent.click(screen.getByRole('combobox'))
        fireEvent.click(screen.getByText('France'))
        fireEvent.click(screen.getByText('Save'))
        expect(controls()).toEqual([])
    })
})
