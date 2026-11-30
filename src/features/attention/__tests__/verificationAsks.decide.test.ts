/**
 * The verification asks on Home (TASK-25133, spec 6.1 rule 3 and 6.2): which card takes the zone
 * during onboarding (the checklist live) and after it. The UI decides these asks
 * (`verification-due`, `verification-advisory`, `blocked-card`); the server sends tier, rank and policy.
 */
import { ASKS } from '../registry'
import type { AskId, JourneyState } from '../types'
import { run, state } from './legacy-manager.fixture'

const ONBOARDING_DONE: JourneyState['onboarding'] = {
    verify: 'done',
    addMoneyDone: true,
    firstPaymentDone: true,
    firstPaymentRoute: 'card_qr',
    step: 'completed',
}
const after = { onboarding: ONBOARDING_DONE, activated: true }

const verdict = (id: AskId, patch: Partial<JourneyState>) => ASKS.find((ask) => ask.id === id)!.eligible(state(patch))

describe('verification asks during onboarding', () => {
    test('a due task does not replace the checklist: the row of its step carries it', () => {
        expect(verdict('verification-due', { dueTasks: 1 })).toBe('ineligible')
        expect(run({ dueTasks: 1 }).zone).toEqual({ id: 'checklist', mode: 'ask' })
    })

    test('a dated document request does not replace the checklist', () => {
        expect(verdict('verification-advisory', { documentSlideKey: 'document' })).toBe('ineligible')
        expect(run({ documentSlideKey: 'document' }).zone).toEqual({ id: 'checklist', mode: 'ask' })
    })

    test("the ID check's card waits for the end of the checklist too", () => {
        expect(run({ homeIdentityCard: 'selfie_retake' }).zone).toEqual({ id: 'checklist', mode: 'ask' })
    })

    test('the postal code card sits above the checklist, in its surface: the checklist keeps the zone', () => {
        expect(run({ homePostalStep: true }).zone).toEqual({ id: 'checklist', mode: 'ask' })
    })

    test('while the checklist inputs load, the verification asks are unknown', () => {
        expect(verdict('verification-due', { onboarding: null, dueTasks: 1 })).toBe('unknown')
        expect(verdict('verification-advisory', { onboarding: null, documentSlideKey: 'document' })).toBe('unknown')
    })

    test('the final refusal of the ID still replaces the checklist', () => {
        const blocked = 'blocked-card:verification-issue:identity_failed'
        expect(run({ blockedCardId: blocked }).zone).toEqual({ id: 'blocked-card', mode: 'ask' })
    })

    test('with nothing due the checklist holds the zone', () => {
        expect(run().zone).toEqual({ id: 'checklist', mode: 'ask' })
    })
})

describe('verification asks after onboarding', () => {
    test('a due task takes the zone', () => {
        expect(run({ ...after, dueTasks: 1 }).zone).toEqual({ id: 'verification-due', mode: 'ask' })
    })

    test('a dated document request takes the zone', () => {
        expect(run({ ...after, documentSlideKey: 'document' }).zone).toEqual({
            id: 'verification-advisory',
            mode: 'ask',
        })
    })

    test.each(['selfie_retake', 'documents_refused'] as const)("the ID check's card, %s, takes the zone", (card) => {
        expect(run({ ...after, homeIdentityCard: card }).zone).toEqual({ id: 'verification-due', mode: 'ask' })
    })

    test('the postal code card takes the zone', () => {
        expect(run({ ...after, homePostalStep: true }).zone).toEqual({ id: 'verification-due', mode: 'ask' })
    })

    test('with nothing due no verification ask is live', () => {
        const zone = run(after).zone
        expect(['verification-due', 'verification-advisory', 'blocked-card', 'checklist']).not.toContain(zone?.id)
    })
})
