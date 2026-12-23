import { screen, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { FeatureReport, NextAction } from '@/types/capabilities'
import { selectCardDocumentTask } from '@/utils/bridge-tasks.utils'
import en from '@/i18n/app/messages/en.json'
import { StepsScreen } from '../components/StepsScreen'
import { followUpStep, verifiedFollowUps } from '../followUps'

const steps = en.kyc.paperworkVerification.steps

const rowTexts = () =>
    within(screen.getByTestId('verify-steps'))
        .getAllByRole('listitem')
        .map((row) => ({
            text: row.textContent?.replace(` ${steps.done}`, ''),
            current: row.getAttribute('aria-current') === 'step',
            done: row.textContent?.includes(steps.done) ?? false,
        }))

// TASK-25133: the four steps the user acts on. In review, the review follows them as the step in progress
// (Release 171 UX audit R4): the timeline no longer says every step is done while the note says "in review".
const USER_STEPS = [steps.residence, steps.questions, steps.photo, steps.selfie]
const done = (text: string) => ({ text, current: false, done: true })

describe('the ID check timeline', () => {
    it('in review lists the four steps done, then the review in progress', () => {
        renderWithIntl(<StepsScreen phase="review" onBack={jest.fn()} onContinue={jest.fn()} />)
        expect(rowTexts()).toEqual([...USER_STEPS.map(done), { text: steps.review, current: true, done: false }])
    })

    it('verified lists the four steps, every one done', () => {
        renderWithIntl(<StepsScreen phase="verified" onBack={jest.fn()} onContinue={jest.fn()} />)
        expect(rowTexts()).toEqual(USER_STEPS.map(done))
    })

    it('without questions lists three, then the review', () => {
        renderWithIntl(<StepsScreen phase="review" hasQuestions={false} onBack={jest.fn()} onContinue={jest.fn()} />)
        expect(rowTexts().map((row) => row.text)).toEqual([steps.residence, steps.photo, steps.selfie, steps.review])
    })

    it('in review says how long it takes and that the user may leave, and leads Home', () => {
        renderWithIntl(<StepsScreen phase="review" onBack={jest.fn()} onContinue={jest.fn()} />)
        expect(screen.getByRole('heading', { name: 'ID check' })).toBeInTheDocument()
        expect(screen.getByTestId('verify-steps-note')).toHaveTextContent(
            'Checks usually come back in a few minutes. If a reviewer needs to look, it takes 1 to 3 business days. You can leave this screen, and we’ll let you know when it’s done.'
        )
        expect(screen.getByTestId('verify-review-home')).toHaveTextContent('Go to Home')
    })
})

describe('followUpStep', () => {
    const rainPoa: NextAction = {
        key: 'sumsub:proof_of_address',
        kind: 'sumsub',
        purpose: 'rain-card',
        levelKey: 'proof_of_address',
    }
    const cardTask = selectCardDocumentTask([rainPoa], {
        qr: { state: 'on' },
        bank: { state: 'on', accounts: {} },
        local: { state: 'on', accounts: {} },
        card: { state: 'action_required', action: rainPoa.key },
    })

    it("the card's proof of address is done on /card", () => {
        expect(followUpStep(cardTask!)).toEqual({
            label: 'cardAddress',
            note: 'home.pendingTasks.cardAddressDescription',
            href: '/card',
        })
    })

    // Release 171 UX audit F6: Home hides its terms card during onboarding, so a link there led nowhere
    it("a bank's asks start in place, never on Home", () => {
        expect(followUpStep({ key: 'accept-tos:sepa', kind: 'accept-tos', purpose: 'unlock-bridge' })).toEqual({
            label: 'bankTerms',
            note: 'home.pendingTasks.tosDescription',
        })
        expect(followUpStep({ key: 'bridge-document:sumsub:poa', kind: 'sumsub', purpose: 'unlock-bridge' })).toEqual({
            label: 'bankDocument',
            note: 'kyc.setup.documentDescription',
        })
        expect(
            followUpStep({ key: 'bridge-hosted', kind: 'bridge-hosted', purpose: 'unlock-bridge', currency: 'EUR' })
        ).toEqual({ label: 'bankCheck', note: 'home.pendingTasks.verifyDescription' })
    })
})

// Chip, ui#3913: a dated request on a working bank feature made "Unlock eligible payments" look locked.
describe('verifiedFollowUps', () => {
    const dated = '2099-01-01T00:00:00Z'
    const terms: NextAction = {
        key: 'accept-tos:sepa',
        kind: 'accept-tos',
        purpose: 'unlock-bridge',
        effectiveDate: dated,
    }
    const hosted: NextAction = {
        key: 'bridge-hosted',
        kind: 'bridge-hosted',
        purpose: 'unlock-bridge',
        currency: 'EUR',
        effectiveDate: dated,
    }
    const report = (bank: FeatureReport['bank']): FeatureReport => ({
        qr: { state: 'on' },
        bank,
        local: { state: 'on', accounts: {} },
        card: { state: 'on' },
    })

    it("a dated request on a bank feature that is on is Home's, not a step: Unlock stays done", () => {
        expect(verifiedFollowUps([terms], report({ state: 'on', action: terms.key, accounts: {} }))).toEqual([])
        expect(verifiedFollowUps([hosted], report({ state: 'on', action: hosted.key, accounts: {} }))).toEqual([])
    })

    it('the same request once its feature waits on it is a step', () => {
        expect(
            verifiedFollowUps([terms], report({ state: 'action_required', action: terms.key, accounts: {} }))
        ).toEqual([{ label: 'bankTerms', note: 'home.pendingTasks.tosDescription' }])
    })

    it("the card's proof of address is a step", () => {
        const rainPoa: NextAction = {
            key: 'sumsub:proof_of_address',
            kind: 'sumsub',
            purpose: 'rain-card',
            levelKey: 'proof_of_address',
        }
        expect(
            verifiedFollowUps([rainPoa], {
                ...report({ state: 'on', accounts: {} }),
                card: { state: 'action_required', action: rainPoa.key },
            }).map((step) => step.label)
        ).toEqual(['cardAddress'])
    })

    it.each([
        ['proof_of_address', 'cardAddress', 'home.pendingTasks.cardAddressDescription'],
        ['additional_information', 'cardInfo', 'home.pendingTasks.cardInfoDescription'],
        ['tos_not_accepted', 'cardTerms', 'home.pendingTasks.cardTosDescription'],
        ['document_rejected', 'cardIdentity', 'home.pendingTasks.cardIdentityDescription'],
        [undefined, 'cardIdentity', 'home.pendingTasks.cardIdentityDescription'],
    ] as const)('classifies rain-hosted with requirementKey=%s as %s', (requirementKey, label, note) => {
        const rainHosted: NextAction = {
            key: 'rain-hosted',
            kind: 'rain-hosted',
            purpose: 'rain-card',
            ...(requirementKey ? { requirementKey } : {}),
        }
        expect(
            verifiedFollowUps([rainHosted], {
                ...report({ state: 'on', accounts: {} }),
                card: { state: 'action_required', action: rainHosted.key },
            })
        ).toEqual([{ label, note, href: '/card' }])
    })

    it('falls back to report.card.reason when rain-hosted omits requirementKey', () => {
        const rainHosted: NextAction = { key: 'rain-hosted', kind: 'rain-hosted', purpose: 'rain-card' }
        expect(
            verifiedFollowUps([rainHosted], {
                ...report({ state: 'on', accounts: {} }),
                card: { state: 'action_required', action: rainHosted.key, reason: 'proof_of_address' },
            })
        ).toEqual([{ label: 'cardAddress', note: 'home.pendingTasks.cardAddressDescription', href: '/card' }])
    })
})
