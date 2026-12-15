/**
 * createPixWithdrawAttemptTelemetry — the client stages of a Pix key withdrawal (`pix_withdraw_stage`).
 *
 * Contracts: the property names of `qr_payment_stage`, one id per attempt, monotonic runtime-local
 * elapsed_ms, the strategy sticks from strategy_ready on, closed labels only, and a broken analytics
 * client can neither throw nor block.
 */
import posthog from 'posthog-js'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

import { createPixWithdrawAttemptTelemetry } from '../pixWithdrawTelemetry'

const mockCapture = posthog.capture as jest.Mock
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const stageEvents = () =>
    mockCapture.mock.calls.filter(([event]) => event === 'pix_withdraw_stage').map(([, props]) => props)

let now = 0
beforeEach(() => {
    jest.clearAllMocks()
    now = 1000
    jest.spyOn(performance, 'now').mockImplementation(() => now)
})
afterEach(() => jest.restoreAllMocks())

// C4 (review 2026-12-13): an attempt has an end, and a second tap on an opened withdrawal says so
test('an attempt ends once, and a continuation tap carries continuation on every stage', () => {
    const attempt = createPixWithdrawAttemptTelemetry({ provider: 'avenia' })
    attempt.stage('pay_clicked')
    attempt.stage('attempt_finished', { outcome: 'cancelled' })
    attempt.stage('attempt_finished', { outcome: 'failed' })
    attempt.stage('signature_ready', { outcome: 'failed' })

    const next = createPixWithdrawAttemptTelemetry({ provider: 'avenia', continuation: true })
    next.stage('pay_clicked', { prepared: 'none' })

    expect(stageEvents().map((props) => [props.stage, props.outcome, props.continuation])).toEqual([
        ['pay_clicked', undefined, undefined],
        ['attempt_finished', 'cancelled', undefined],
        ['pay_clicked', undefined, true],
    ])
})

test('every stage carries the shared fields, under one id per attempt', () => {
    const a = createPixWithdrawAttemptTelemetry({ provider: 'avenia' })
    const b = createPixWithdrawAttemptTelemetry({})

    now = 1250
    a.stage('pay_clicked')
    b.stage('pay_clicked')

    const [first, second] = stageEvents()
    expect(first).toEqual({
        schema_version: 1,
        client_payment_attempt_id: expect.stringMatching(UUID_V4),
        source: 'client',
        stage: 'pay_clicked',
        elapsed_ms: 250,
        provider: 'avenia',
    })
    expect(second.client_payment_attempt_id).toMatch(UUID_V4)
    expect(second.client_payment_attempt_id).not.toBe(first.client_payment_attempt_id)
    // no provider key at all when unknown, never a null placeholder
    expect(second).not.toHaveProperty('provider')
})

test('a refused open names its code; the strategy sticks once known; outcomes ride their stage', () => {
    const refused = createPixWithdrawAttemptTelemetry({ provider: 'avenia' })
    refused.stage('lock_ready', { outcome: 'failed', failureCode: 'PIX_LIMIT_EXCEEDED' })

    const signed = createPixWithdrawAttemptTelemetry({ provider: 'avenia' })
    signed.stage('lock_ready', { outcome: 'success' })
    signed.stage('strategy_ready', { strategy: 'smart-only' })
    signed.stage('signing_preparation_ready')
    signed.stage('signature_ready', { outcome: 'success' })
    signed.stage('request_sent')

    expect(stageEvents().map((props) => [props.stage, props.outcome, props.strategy, props.failure_code])).toEqual([
        ['lock_ready', 'failed', undefined, 'PIX_LIMIT_EXCEEDED'],
        ['lock_ready', 'success', undefined, undefined],
        ['strategy_ready', undefined, 'smart-only', undefined],
        ['signing_preparation_ready', undefined, 'smart-only', undefined],
        ['signature_ready', 'success', 'smart-only', undefined],
        ['request_sent', undefined, 'smart-only', undefined],
    ])
})

test('elapsed_ms never goes backwards, even if the clock does', () => {
    const attempt = createPixWithdrawAttemptTelemetry({ provider: 'avenia' })
    now = 1400
    attempt.stage('pay_clicked')
    now = 1100
    attempt.stage('lock_ready', { outcome: 'success' })
    now = 1900
    attempt.stage('strategy_ready', { strategy: 'smart-only' })
    expect(stageEvents().map((props) => props.elapsed_ms)).toEqual([400, 400, 900])
})

test('a broken analytics client or a runtime without WebCrypto never throws into the withdrawal', () => {
    mockCapture.mockImplementation(() => {
        throw new Error('posthog down')
    })
    // jsdom has no randomUUID: this one refuses, as an insecure context does
    Object.defineProperty(crypto, 'randomUUID', {
        configurable: true,
        value: () => {
            throw new Error('insecure context')
        },
    })
    try {
        expect(() => {
            const attempt = createPixWithdrawAttemptTelemetry({ provider: 'avenia' })
            attempt.stage('pay_clicked')
        }).not.toThrow()
    } finally {
        delete (crypto as { randomUUID?: unknown }).randomUUID
    }
})
