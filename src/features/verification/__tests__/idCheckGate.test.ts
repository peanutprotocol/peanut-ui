/**
 * TASK-25514: what a "verify first" gate offers for the ID check. A check left before the scan was sent,
 * or sent back for a retake or a fix, continues; a sent check in review waits; only a check never begun
 * starts.
 */
import type { IdentityVerification } from '@/types/capabilities'
import { idCheckGate } from '../idCheckStage'

const identity = (fields: IdentityVerification): IdentityVerification => fields

describe('idCheckGate', () => {
    it.each([
        ['never started', identity({ status: 'not_started' }), 'start'],
        ['started, scan not sent', identity({ status: 'action_required', notSubmitted: true }), 'resume'],
        ['sent, in review', identity({ status: 'processing' }), 'wait'],
        ['a selfie retake', identity({ status: 'action_required', rejectLabels: ['BAD_SELFIE'] }), 'resume'],
        ['a fix the provider asked for', identity({ status: 'action_required' }), 'resume'],
        ['a failed check that can retry', identity({ status: 'failed', canRetry: true }), 'resume'],
    ] as const)('%s: %s', (_, value, expected) => {
        expect(idCheckGate(value, false)).toBe(expected)
    })

    it.each([
        ['a verified identity', identity({ status: 'verified' })],
        ['a region refusal', identity({ status: 'failed' })],
    ])('leaves %s to the gate’s own answer', (_, value) => {
        expect(idCheckGate(value, false)).toBeNull()
    })

    it('never offers a final refusal a start or a resume', () => {
        expect(idCheckGate(identity({ status: 'action_required', notSubmitted: true }), true)).toBeNull()
    })
})
