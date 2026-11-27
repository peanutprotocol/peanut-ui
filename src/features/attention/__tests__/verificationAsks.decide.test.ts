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
    test('a due task replaces the checklist', () => {
        expect(verdict('verification-due', { dueTasks: 1 })).toBe('show')
        expect(run({ dueTasks: 1 }).zone).toEqual({ id: 'verification-due', mode: 'ask', underlay: 'checklist' })
    })

    test('a dated document request replaces the checklist', () => {
        expect(run({ documentSlideKey: 'document' }).zone).toEqual({
            id: 'verification-advisory',
            mode: 'ask',
            underlay: 'checklist',
        })
    })

    test('the final refusal of the ID replaces the checklist', () => {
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

    test('with nothing due no verification ask is live', () => {
        const zone = run(after).zone
        expect(['verification-due', 'verification-advisory', 'blocked-card', 'checklist']).not.toContain(zone?.id)
    })
})
