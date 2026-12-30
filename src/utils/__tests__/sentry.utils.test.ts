import * as Sentry from '@sentry/nextjs'
import { RETRY_STRATEGIES } from '../retry.utils'
import {
    CLIENT_FETCH_TIMEOUT_MS,
    SERVER_FETCH_TIMEOUT_MS,
    TRANSPORT_TIMEOUT_RETRY_DELAY_MS,
    NON_OK_REPORT_WINDOW_MS,
    fetchWithSentry,
    resetNonOkReportThrottle,
    resolveDefaultTimeoutMs,
    sanitizeRequestBody,
    sanitizeResponseBody,
    scrubObject,
} from '../sentry.utils'

jest.mock('@sentry/nextjs', () => ({
    withScope: jest.fn((cb: (scope: unknown) => void) => cb({ setFingerprint: jest.fn(), setTag: jest.fn() })),
    captureMessage: jest.fn(),
    captureException: jest.fn(),
}))

// sentry.utils reports through the lazy wrapper, which dynamically imports the
// SDK. Its surface matches the mock above, so aliasing it keeps the calls
// synchronous and the assertions below unchanged.
jest.mock('@/utils/sentry-lazy', () => require('@sentry/nextjs'))

jest.mock('../connectivity', () => ({
    getConnectivityGeneration: jest.fn(() => 0),
    reportNetworkError: jest.fn(),
    hasRecentFailure: jest.fn(() => false),
}))

// Read timeouts are sampled in production; report every one here so assertions are deterministic.
// 0.05, not 0: see sentry-timeout-reporting.test.ts (a constant 0 overflows source-map's quicksort).
beforeEach(() => {
    jest.spyOn(Math, 'random').mockReturnValue(0.05)
    resetNonOkReportThrottle()
})

describe('fetchWithSentry — expected-response suppression', () => {
    const mockResponse = (status: number, body: unknown): Response =>
        ({
            ok: status >= 200 && status < 300,
            status,
            clone: () => ({
                json: () => Promise.resolve(body),
                text: () => Promise.resolve(JSON.stringify(body)),
            }),
        }) as unknown as Response

    let warnSpy: jest.SpyInstance

    beforeEach(() => {
        jest.clearAllMocks()
        warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})
    })

    afterEach(() => {
        warnSpy.mockRestore()
    })

    // Pins the fix for PEANUT-UI-QDR: a 400 from /invites/validate means the
    // user typed an invalid invite code during onboarding — expected input
    // validation surfaced inline, not a bug. Must never reach Sentry.
    it('does NOT report /invites/validate 400 (invalid invite code is expected user input)', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(400, { error: 'Invalid Invite' }))

        const res = await fetchWithSentry('https://api.peanut.me/invites/validate', {
            method: 'POST',
            body: JSON.stringify({ inviteCode: 'nosuchuser' }),
        })

        expect(res.status).toBe(400)
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
        expect(warnSpy).not.toHaveBeenCalled()
    })

    it('still reports /invites/validate 500 (real server failure)', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(500, { error: 'boom' }))

        await fetchWithSentry('https://api.peanut.me/invites/validate', { method: 'POST', body: '{}' })

        expect(Sentry.captureMessage).toHaveBeenCalledWith(
            'POST to https://api.peanut.me/invites/validate failed with status 500',
            expect.objectContaining({ level: 'error' })
        )
    })

    // A 409 means the code resolves to a campaign only — validateInviteCode
    // treats it as a success (`typedCampaignOnly`), so it is never a failure.
    it('does NOT report /invites/validate 409 (campaign-only code is a success here)', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(409, { error: 'CAMPAIGN_ONLY' }))

        const res = await fetchWithSentry('https://api.peanut.me/invites/validate', { method: 'POST', body: '{}' })

        expect(res.status).toBe(409)
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    // Deliberately NOT skipped: useGetExchangeRate swallows the failure into a
    // rate of '1', which bankWithdrawMinUsd turns into a wrong withdrawal
    // minimum. This 429 is the alert for that, and for the FX stampede behind
    // it. Do not add a skip rule without fixing the fallback first.
    it.each([429, 500])('still reports /bridge/exchange-rate %i', async (status) => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(status, { error: 'RATE_LIMITED' }))

        await fetchWithSentry('https://api.peanut.me/bridge/exchange-rate?accountType=iban')

        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)
    })

    // A stale session is the normal way this endpoint 401s — the UI just shows
    // no perks. Pins the "Expected stale-session 401 on /perks/pending" row.
    it('does NOT report /perks/pending 401 (stale session)', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(401, { error: 'Unauthorized' }))

        const res = await fetchWithSentry('https://api.peanut.me/perks/pending')

        expect(res.status).toBe(401)
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('still reports /manteca/qr-payment/init 500 (a real payment failure)', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(500, { error: 'boom' }))

        await fetchWithSentry('https://api.peanut.me/manteca/qr-payment/init', { method: 'POST', body: '{}' })

        expect(Sentry.captureMessage).toHaveBeenCalledWith(
            'POST to https://api.peanut.me/manteca/qr-payment/init failed with status 500',
            expect.objectContaining({ level: 'error' })
        )
    })

    it('does not report an expected exact-username quota response', async () => {
        global.fetch = jest
            .fn()
            .mockResolvedValue(mockResponse(429, { error: 'Too many username checks', retryAfterSeconds: 60 }))

        const response = await fetchWithSentry('https://api.peanut.me/users/username/check', {
            method: 'POST',
            body: JSON.stringify({ username: 'alice' }),
        })

        expect(response.status).toBe(429)
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
        expect(warnSpy).not.toHaveBeenCalled()
    })

    it('still reports unrelated /users rate limits', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(429, { error: 'RATE_LIMITED' }))

        await fetchWithSentry('https://api.peanut.me/users/interaction-status', { method: 'POST', body: '{}' })

        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)
    })

    it('does not report an unknown public FX pair, but still returns the 404', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(404, { error: 'FX_RATE_UNAVAILABLE' }))

        const res = await fetchWithSentry('https://api.peanut.me/fx/rate?from=ZZZ&to=EUR', { method: 'GET' })

        expect(res.status).toBe(404)
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
        expect(warnSpy).not.toHaveBeenCalled()
    })

    it('does not report an expected public FX rate limit response', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(429, { error: 'RATE_LIMITED' }))

        const res = await fetchWithSentry('https://api.peanut.me/fx/rate?from=PLN&to=EUR', { method: 'GET' })

        expect(res.status).toBe(429)
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
        expect(warnSpy).not.toHaveBeenCalled()
    })

    it('does not report a /tokens/price 404 (no fresh price upstream)', async () => {
        // A missing price is a missing USD label, a degraded display and never a
        // wrong number — and the backend already downgraded its own log for
        // this (PEANUT-API-75).
        global.fetch = jest.fn().mockResolvedValue(mockResponse(404, { error: 'Token price not available' }))

        const response = await fetchWithSentry('https://api.peanut.me/tokens/price?address=0xaf88&chainId=42161', {})

        expect(response.status).toBe(404)
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    // qr-payment/init 409 is expected for exactly one outcome: the cashier's
    // charge on the till timed out (BE peanut-api-ts #1484). The suppression is
    // scoped to that code so a different conflict on the same route still pages
    // us — the pair below pins both halves.
    it('does NOT report qr-payment/init 409 when the body is PAYMENT_DESTINATION_EXPIRED', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(409, { error: 'PAYMENT_DESTINATION_EXPIRED' }))

        const res = await fetchWithSentry('https://api.peanut.me/manteca/qr-payment/init', {
            method: 'POST',
            body: '{}',
        })

        expect(res.status).toBe(409)
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('does NOT report qr-payment/init 409 when the retry guard held the key', async () => {
        // QR_INIT_IN_PROGRESS is the idempotency guard doing its job: a retry met
        // the in-flight attempt instead of minting a second Manteca price lock.
        // Paging on it would page us for every rescued scan.
        global.fetch = jest.fn().mockResolvedValue(mockResponse(409, { error: 'QR_INIT_IN_PROGRESS' }))

        await fetchWithSentry('https://api.peanut.me/manteca/qr-payment/init', { method: 'POST', body: '{}' })

        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('DOES report a refused idempotency key — that one means our derivation broke', async () => {
        /*
         * QR_INIT_KEY_MISMATCH is deliberately NOT suppressed. The client derives
         * a key per (scan, amount), so the backend refusing it can only mean our
         * own key derivation is wrong — exactly the thing Sentry should show us.
         */
        global.fetch = jest.fn().mockResolvedValue(mockResponse(409, { error: 'QR_INIT_KEY_MISMATCH' }))

        await fetchWithSentry('https://api.peanut.me/manteca/qr-payment/init', { method: 'POST', body: '{}' })

        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)
    })

    it('DOES report a different qr-payment/init 409 — the status alone must not suppress', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(409, { error: 'DUPLICATE_PAYMENT_IN_FLIGHT' }))

        await fetchWithSentry('https://api.peanut.me/manteca/qr-payment/init', { method: 'POST', body: '{}' })

        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)
    })

    it('reports a non-2xx exactly once, via captureMessage and never via console.warn', async () => {
        // captureConsoleIntegration listens on ['error','warn'], so a console.warn
        // here produced a SECOND event for every non-2xx in the app, grouped by
        // call site instead of by request — one bucket holding ~32k events and
        // titling itself after whatever failed last (PEANUT-UI-60Y).
        global.fetch = jest.fn().mockResolvedValue(mockResponse(500, { error: 'boom' }))

        await fetchWithSentry('https://api.peanut.me/some/endpoint', { method: 'POST', body: '{}' })

        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)
        expect(warnSpy).not.toHaveBeenCalled()
    })

    // Same integration, other path: the per-attempt retry notice on a GET
    // timeout must not become its own Sentry event either.
    it('retries a GET timeout without a console.warn', async () => {
        const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {})
        const abort = () => Object.assign(new Error('aborted'), { name: 'AbortError' })
        global.fetch = jest.fn().mockRejectedValue(abort())

        await expect(fetchWithSentry('https://api.peanut.me/users/me', { method: 'GET' })).rejects.toThrow(
            'Peanut is taking too long to respond. Check your connection and try again.'
        )

        expect(global.fetch).toHaveBeenCalledTimes(2)
        expect(warnSpy).not.toHaveBeenCalled()
        expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining('timed out — retrying'))
        infoSpy.mockRestore()
    })

    // A name with no address record 404s, `resolveEns` handles it and the UI
    // says so inline. The name is a path segment, so reporting it opened one
    // issue per typed value, each carrying the raw input.
    it('does NOT report /ens/{name} 404 (unresolved name is expected)', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(404, {}))

        await fetchWithSentry('https://api.peanut.me/ens/vitalik.eth', { method: 'GET' })

        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('does NOT report /ens/{name} 404 when a chainId is forwarded', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(404, {}))

        await fetchWithSentry('https://api.peanut.me/ens/vitalik.eth?chainId=42161', { method: 'GET' })

        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('still reports an /ens 500 and fingerprints it without the name', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(500, { error: 'upstream down' }))
        const setFingerprint = jest.fn()
        ;(Sentry.withScope as jest.Mock).mockImplementationOnce((cb: (scope: unknown) => void) =>
            cb({ setFingerprint, setTag: jest.fn() })
        )

        await fetchWithSentry('https://api.peanut.me/ens/vitalik.eth', { method: 'GET' })

        expect(Sentry.captureMessage).toHaveBeenCalled()
        expect(setFingerprint).toHaveBeenCalledWith(['GET', 'https://api.peanut.me/ens/{value}', '500'])
    })

    it('still reports 400s from endpoints without a skip rule', async () => {
        global.fetch = jest.fn().mockResolvedValue(mockResponse(400, { error: 'bad request' }))

        await fetchWithSentry('https://api.peanut.me/some/endpoint', { method: 'POST', body: '{}' })

        expect(Sentry.captureMessage).toHaveBeenCalledWith(
            'POST to https://api.peanut.me/some/endpoint failed with status 400',
            expect.objectContaining({ level: 'warning' })
        )
    })
})

describe('fetchWithSentry — a failing read reports once per window', () => {
    const failing = (status: number, body: unknown = {}): Response =>
        ({
            ok: false,
            status,
            clone: () => ({
                json: () => Promise.resolve(body),
                text: () => Promise.resolve(JSON.stringify(body)),
            }),
        }) as unknown as Response

    beforeEach(() => {
        jest.clearAllMocks()
        jest.spyOn(console, 'info').mockImplementation(() => {})
    })

    afterEach(() => jest.useRealTimers())

    it('reports a repeating read failure once, then again with the count after the window', async () => {
        jest.useFakeTimers({ now: 1_000_000 })
        global.fetch = jest.fn().mockResolvedValue(failing(429))
        const url = 'https://api.peanut.me/users/history?limit=50'

        for (let i = 0; i < 5; i++) await fetchWithSentry(url)
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)

        jest.setSystemTime(1_000_000 + NON_OK_REPORT_WINDOW_MS)
        await fetchWithSentry(url)
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(2)
        expect((Sentry.captureMessage as jest.Mock).mock.calls[1][1].extra.suppressedSinceLast).toBe(4)
    })

    it('keeps a different status or endpoint separate', async () => {
        global.fetch = jest
            .fn()
            .mockResolvedValueOnce(failing(429))
            .mockResolvedValueOnce(failing(500))
            .mockResolvedValueOnce(failing(429))
        await fetchWithSentry('https://api.peanut.me/users/history?limit=50')
        await fetchWithSentry('https://api.peanut.me/users/history?limit=50')
        await fetchWithSentry('https://api.peanut.me/rain/cards')
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(3)
    })

    it('reports a failure for each distinct resource on one route', async () => {
        global.fetch = jest.fn().mockResolvedValue(failing(500))
        await fetchWithSentry('https://api.peanut.me/rhino/status/0x1111111111111111111111111111111111111111')
        await fetchWithSentry('https://api.peanut.me/rhino/status/0x2222222222222222222222222222222222222222')
        await fetchWithSentry('https://api.peanut.me/rhino/status/0x2222222222222222222222222222222222222222')
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(2)
    })

    it('never throttles a mutation', async () => {
        global.fetch = jest.fn().mockResolvedValue(failing(500))
        await fetchWithSentry('https://api.peanut.me/manteca/qr-payment/init', { method: 'POST' })
        await fetchWithSentry('https://api.peanut.me/manteca/qr-payment/init', { method: 'POST' })
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(2)
    })

    it('does not report a currency with no published card comparison', async () => {
        global.fetch = jest.fn().mockResolvedValue(failing(404, { error: 'FX_CARD_MARKUP_UNAVAILABLE' }))
        await fetchWithSentry('https://api.peanut.me/fx/card-markup?currency=ARS')
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('still reports any other card-markup 404', async () => {
        global.fetch = jest.fn().mockResolvedValue(failing(404, { error: 'NOT_FOUND' }))
        await fetchWithSentry('https://api.peanut.me/fx/card-markup?currency=ARS')
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)
    })

    it('does not report a card whose collateral contract Rain has not deployed yet', async () => {
        global.fetch = jest
            .fn()
            .mockResolvedValue(
                failing(409, { error: 'Your card account is still being set up', code: 'collateral_not_deployed' })
            )
        await fetchWithSentry('https://api.peanut.me/rain/cards/funding')
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it('still reports any other card funding 409', async () => {
        global.fetch = jest
            .fn()
            .mockResolvedValue(
                failing(409, { error: 'Card collateral is unavailable', code: 'collateral_unavailable' })
            )
        await fetchWithSentry('https://api.peanut.me/rain/cards/funding')
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)
    })

    it('does not report a deposit address that has received nothing yet', async () => {
        global.fetch = jest.fn().mockResolvedValue(failing(404, { error: 'No update found for given deposit address' }))
        await fetchWithSentry('https://api.peanut.me/rhino/status/TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t')
        expect(Sentry.captureMessage).not.toHaveBeenCalled()
    })

    it.each([
        ['any other 404', 404, 'Not Found'],
        ['a gateway error', 502, 'No update found for given deposit address'],
    ])('still reports %s on the deposit status route', async (_, status, error) => {
        global.fetch = jest.fn().mockResolvedValue(failing(status, { error }))
        await fetchWithSentry('https://api.peanut.me/rhino/status/TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t')
        expect(Sentry.captureMessage).toHaveBeenCalledTimes(1)
    })
})

describe('sanitizeRequestBody', () => {
    it('redacts the PIN-set endpoint body wholesale (sensitive URL)', () => {
        const body = JSON.stringify({ pin: '1234' })
        expect(sanitizeRequestBody('https://api.peanut.me/rain/cards/abc-123/pin', body)).toBe(
            '[REDACTED: sensitive endpoint]'
        )
    })

    it('redacts regardless of cardId shape', () => {
        const body = JSON.stringify({ pin: '0000' })
        expect(sanitizeRequestBody('/rain/cards/00000000-0000-0000-0000-000000000000/pin', body)).toBe(
            '[REDACTED: sensitive endpoint]'
        )
    })

    it('key-scrubs non-sensitive URL bodies (preserves shape, redacts PII keys)', () => {
        const body = JSON.stringify({ amount: 1000, firstName: 'Hugo' })
        const out = sanitizeRequestBody('https://api.peanut.me/rain/cards/abc-123/withdraw/submit', body) as string
        const parsed = JSON.parse(out)
        expect(parsed.amount).toBe(1000)
        expect(parsed.firstName).toBe('[REDACTED]')
    })

    it('returns null for null/undefined bodies', () => {
        expect(sanitizeRequestBody('/rain/cards/abc-123/pin', null)).toBeNull()
        expect(sanitizeRequestBody('/rain/cards/abc-123/pin', undefined)).toBeNull()
    })

    it('does not over-match — /pin must be a path segment, not a substring', () => {
        const body = JSON.stringify({ thing: 'pin-pad' })
        expect(sanitizeRequestBody('/rain/cards/abc-123/pinpad-config', body)).toBe(body)
    })

    it('wholesale-redacts send-link password endpoints', () => {
        const body = JSON.stringify({ password: 'hunter2' })
        expect(sanitizeRequestBody('/api/send-link/create', body)).toBe('[REDACTED: sensitive endpoint]')
        expect(sanitizeRequestBody('/api/send-link/verify-password', body)).toBe('[REDACTED: sensitive endpoint]')
    })

    it('wholesale-redacts auth endpoints', () => {
        const body = JSON.stringify({ email: 'x@example.com', password: 'hunter2' })
        expect(sanitizeRequestBody('/api/login', body)).toBe('[REDACTED: sensitive endpoint]')
        expect(sanitizeRequestBody('/api/signup', body)).toBe('[REDACTED: sensitive endpoint]')
    })

    it('wholesale-redacts KYC endpoints', () => {
        const body = JSON.stringify({ firstName: 'Hugo', dni: '12345678' })
        expect(sanitizeRequestBody('/api/kyc/start', body)).toBe('[REDACTED: sensitive endpoint]')
        expect(sanitizeRequestBody('/api/bridge/customers', body)).toBe('[REDACTED: sensitive endpoint]')
    })
})

describe('sanitizeResponseBody', () => {
    it('wholesale-redacts sensitive URL responses', () => {
        expect(sanitizeResponseBody('/api/rain/cards/abc/pin', { ok: false })).toBe('[REDACTED: sensitive endpoint]')
    })

    it('key-scrubs non-sensitive URL responses (preserves shape, redacts PII keys)', () => {
        const out = sanitizeResponseBody('/api/users/me', {
            user: { email: 'hugo@peanut.me', firstName: 'Hugo', userId: 'u-1' },
        }) as { user: { email: string; firstName: string; userId: string } }
        expect(out.user.email).toBe('hugo@peanut.me')
        expect(out.user.userId).toBe('u-1')
        expect(out.user.firstName).toBe('[REDACTED]')
    })
})

describe('scrubObject — exact-match contract', () => {
    it('identity fields stay unredacted (already in PostHog)', () => {
        const result = scrubObject({
            userId: 'u-1',
            username: 'hugo',
            email: 'hugo@peanut.me',
            inviteCode: 'PEANUT42',
        }) as Record<string, string>
        expect(result.userId).toBe('u-1')
        expect(result.username).toBe('hugo')
        expect(result.email).toBe('hugo@peanut.me')
        expect(result.inviteCode).toBe('PEANUT42')
    })

    it('CRITICAL: onchain addresses stay visible (debugging onchain flows)', () => {
        // If this test fails, someone substring-matched on `address` and broke
        // debugging for every onchain flow in the app.
        const result = scrubObject({
            address: '0xabc',
            walletAddress: '0xdef',
            recipientAddress: '0x123',
            payerAddress: '0x456',
            depositAddress: '0x789',
            destinationAddress: 'TCNRtkx',
            sdaAddress: '0xsda',
            tokenAddress: '0xtoken',
            contractAddress: '0xcontract',
        }) as Record<string, string>
        expect(result.address).toBe('0xabc')
        expect(result.walletAddress).toBe('0xdef')
        expect(result.recipientAddress).toBe('0x123')
        expect(result.payerAddress).toBe('0x456')
        expect(result.depositAddress).toBe('0x789')
        expect(result.destinationAddress).toBe('TCNRtkx')
        expect(result.sdaAddress).toBe('0xsda')
        expect(result.tokenAddress).toBe('0xtoken')
        expect(result.contractAddress).toBe('0xcontract')
    })

    it('PII names get redacted (English + Bridge customer_* + Manteca Spanish)', () => {
        const result = scrubObject({
            firstName: 'Hugo',
            lastName: 'Monte',
            customerFirstName: 'Hugo',
            customerLastName: 'Monte',
            nombre: 'Hugo',
            apellido: 'Monte',
        }) as Record<string, string>
        Object.values(result).forEach((v) => expect(v).toBe('[REDACTED]'))
    })

    it('home address variants redacted; crypto addresses NOT', () => {
        const result = scrubObject({
            billingAddress: 'X',
            mailingAddress: 'X',
            homeAddress: 'X',
            street_line_1: 'X',
            direccion: 'X',
            walletAddress: '0xstay',
        }) as Record<string, string>
        expect(result.billingAddress).toBe('[REDACTED]')
        expect(result.mailingAddress).toBe('[REDACTED]')
        expect(result.homeAddress).toBe('[REDACTED]')
        expect(result.street_line_1).toBe('[REDACTED]')
        expect(result.direccion).toBe('[REDACTED]')
        expect(result.walletAddress).toBe('0xstay')
    })

    it('card data', () => {
        const result = scrubObject({
            pan: '4111',
            cvv: '123',
            cardPin: '1234',
            pin: '1234',
            expiryMonth: 12,
            cardholderName: 'Hugo',
        }) as Record<string, string>
        Object.values(result).forEach((v) => expect(v).toBe('[REDACTED]'))
    })

    it('government IDs (English + Bridge long-form + Manteca)', () => {
        const result = scrubObject({
            ssn: '111',
            social_security_number: '111',
            tax_identification_number: 'X',
            government_id_number: 'Z',
            dni: '12345678',
            documento: '12345678',
        }) as Record<string, string>
        Object.values(result).forEach((v) => expect(v).toBe('[REDACTED]'))
    })

    it('bank accounts', () => {
        const result = scrubObject({
            iban: 'ES12',
            cbu: '0123',
            clabe: '012345',
            routingNumber: '021000021',
            accountNumber: '9876',
        }) as Record<string, string>
        Object.values(result).forEach((v) => expect(v).toBe('[REDACTED]'))
    })

    it('handles arrays + nested objects', () => {
        const result = scrubObject({
            items: [{ pan: '4111' }],
            nested: { profile: { firstName: 'Hugo', userId: 'u-1' } },
        }) as { items: Array<{ pan: string }>; nested: { profile: { firstName: string; userId: string } } }
        expect(result.items[0].pan).toBe('[REDACTED]')
        expect(result.nested.profile.firstName).toBe('[REDACTED]')
        expect(result.nested.profile.userId).toBe('u-1')
    })

    it('depth-caps to defend against cycles (no throw)', () => {
        const cyclic: Record<string, unknown> = { name: 'root' }
        cyclic.self = cyclic
        expect(() => scrubObject(cyclic)).not.toThrow()
    })

    it('PROTO-POLLUTION DEFENSE: __proto__ / constructor / prototype dropped (CodeQL)', () => {
        // JSON.parse creates __proto__ as an OWN property. Without the
        // defense, scrubObject's `out[key] = …` walks into prototype
        // pollution. Pinned because CodeQL flagged the equivalent shape.
        const malicious = JSON.parse('{"__proto__":{"polluted":true},"constructor":"x","prototype":"y","clean":"z"}')
        const out = scrubObject(malicious) as Record<string, unknown>
        expect(Object.prototype.hasOwnProperty.call(out, '__proto__')).toBe(false)
        expect(Object.prototype.hasOwnProperty.call(out, 'constructor')).toBe(false)
        expect(Object.prototype.hasOwnProperty.call(out, 'prototype')).toBe(false)
        expect(out.clean).toBe('z')
        // Global Object.prototype must NOT have been mutated
        expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    })
})

describe('fetch timeout budgets', () => {
    // `resolveDefaultTimeoutMs`'s default parameter reads the real process.env,
    // so a shell or CI runner that exports NEXT_PUBLIC_FETCH_TIMEOUT_MS would
    // otherwise fail this suite for reasons unrelated to the code under test.
    const realOverride = process.env.NEXT_PUBLIC_FETCH_TIMEOUT_MS
    beforeAll(() => {
        delete process.env.NEXT_PUBLIC_FETCH_TIMEOUT_MS
    })
    afterAll(() => {
        if (realOverride !== undefined) process.env.NEXT_PUBLIC_FETCH_TIMEOUT_MS = realOverride
    })

    describe('resolveDefaultTimeoutMs', () => {
        // Both branches, explicitly. An inverted check is the failure mode that
        // actually bites: hand the server the long budget and a Vercel function
        // hangs past its ceiling, producing exactly the opaque 504s the original
        // 10s existed to prevent.
        it('uses the client budget in a browser, the server budget in a function', () => {
            expect(resolveDefaultTimeoutMs(false, undefined)).toBe(CLIENT_FETCH_TIMEOUT_MS)
            expect(resolveDefaultTimeoutMs(true, undefined)).toBe(SERVER_FETCH_TIMEOUT_MS)
        })

        // Regression pin: 10s was smaller than a page load in high-latency
        // markets, aborting healthy browser requests. Don't go back there.
        // (The server budget deliberately stays at 10s — see sentry.utils.ts.)
        it('keeps the client budget clear of the 10s that caused false timeouts', () => {
            expect(CLIENT_FETCH_TIMEOUT_MS).toBeGreaterThan(10_000)
        })

        it('lets NEXT_PUBLIC_FETCH_TIMEOUT_MS override both contexts', () => {
            expect(resolveDefaultTimeoutMs(false, '45000')).toBe(45_000)
            expect(resolveDefaultTimeoutMs(true, '45000')).toBe(45_000)
            // Boundary: the largest value setTimeout can honour is still accepted.
            expect(resolveDefaultTimeoutMs(false, '2147483647')).toBe(2_147_483_647)
        })

        // parseInt would have read "30s" as 30ms and "0" as 0, and anything past
        // 2^31-1 overflows setTimeout and clamps to ~1ms — all of which abort every
        // request instantly. A malformed override must fall back, not brick fetches.
        it.each([undefined, '', 'not-a-number', '30s', '0.5', '0', '-1', 'Infinity', '2147483648'])(
            'falls back to the context default for a malformed override: %p',
            (override) => {
                expect(resolveDefaultTimeoutMs(false, override)).toBe(CLIENT_FETCH_TIMEOUT_MS)
                expect(resolveDefaultTimeoutMs(true, override)).toBe(SERVER_FETCH_TIMEOUT_MS)
            }
        )
    })

    // The client budget is per transport attempt. GET/HEAD also get one local
    // timeout retry before React Query retries, so account for both layers.
    // Pinned here because the multiplier lives in another file: bump
    // RETRY_STRATEGIES.FAST or the budget far enough and this fails instead of
    // silently shipping a long spinner.
    // Bounds the DEFAULT strategy only — queries that set their own `retry`
    // (e.g. Claim.tsx) are not covered by this.
    it('models the bounded worst case for the default retry strategy', () => {
        const { retry, retryDelay } = RETRY_STRATEGIES.FAST
        const attempts = retry + 1
        const backoff = Array.from({ length: retry }, (_, i) => retryDelay(i)).reduce((a, b) => a + b, 0)
        const transportAttempts = 2
        const transportBackoff = (transportAttempts - 1) * TRANSPORT_TIMEOUT_RETRY_DELAY_MS

        const worstCaseMs = attempts * (transportAttempts * CLIENT_FETCH_TIMEOUT_MS + transportBackoff) + backoff

        expect(worstCaseMs).toBe(123_900)
        expect(worstCaseMs).toBeLessThan(125_000)
    })

    describe('fetchWithSentry timeout resolution', () => {
        const abort = () => {
            const error = new Error('aborted')
            error.name = 'AbortError'
            return error
        }
        let infoSpy: jest.SpyInstance

        beforeEach(() => {
            jest.clearAllMocks()
            infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {})
        })

        afterEach(() => infoSpy.mockRestore())

        const reportedTimeoutMs = () =>
            (Sentry.captureException as jest.Mock).mock.calls[0][1].extra.timeoutMs as number

        // Re-imported with the env cleared: the module captures its default at
        // LOAD time, so the surrounding beforeAll can't reach it and an ambient
        // NEXT_PUBLIC_FETCH_TIMEOUT_MS would otherwise fail this for the wrong reason.
        it('defaults to the client budget under a browser global', async () => {
            let freshFetchWithSentry!: typeof fetchWithSentry
            jest.isolateModules(() => {
                freshFetchWithSentry = require('../sentry.utils').fetchWithSentry
            })

            global.fetch = jest.fn().mockRejectedValue(abort())
            await expect(freshFetchWithSentry('https://api.peanut.me/users/me')).rejects.toThrow(
                'Peanut is taking too long to respond. Check your connection and try again.'
            )
            expect(reportedTimeoutMs()).toBe(CLIENT_FETCH_TIMEOUT_MS)
        })

        it('still lets a per-call timeoutMs win over the default', async () => {
            global.fetch = jest.fn().mockRejectedValue(abort())
            await expect(fetchWithSentry('https://api.peanut.me/users/me', {}, 1234)).rejects.toThrow(
                'Peanut is taking too long to respond. Check your connection and try again.'
            )
            expect(reportedTimeoutMs()).toBe(1234)
        })
    })
})

describe('fetchWithSentry — one report per endpoint per outage window', () => {
    const { hasRecentFailure, reportNetworkError } = require('../connectivity') as {
        hasRecentFailure: jest.Mock
        reportNetworkError: jest.Mock
    }
    let infoSpy: jest.SpyInstance

    beforeEach(() => {
        jest.clearAllMocks()
        infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {})
        global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    })

    afterEach(() => infoSpy.mockRestore())

    it('captures the first failure for an endpoint', async () => {
        hasRecentFailure.mockReturnValue(false)
        await expect(fetchWithSentry('https://api.peanut.me/users/me')).rejects.toThrow(
            'Something went wrong. Please try again.'
        )
        expect(Sentry.captureException).toHaveBeenCalledTimes(1)
    })

    /*
     * The amplifier this exists to kill: React Query retries the route, several
     * mounted hooks fetch it, and a poll keeps firing while the device is
     * offline. The user still gets the same thrown error — only the duplicate
     * report is dropped.
     */
    it('skips the capture when the endpoint already failed inside the window', async () => {
        hasRecentFailure.mockReturnValue(true)
        await expect(fetchWithSentry('https://api.peanut.me/users/me')).rejects.toThrow(
            'Something went wrong. Please try again.'
        )
        expect(Sentry.captureException).not.toHaveBeenCalled()
    })

    /*
     * The dedupe window is keyed by url alone, and REST puts both verbs on one
     * path: /home polls `GET /charges` while the pay flow issues `POST /charges`.
     * Suppressing the POST because the poll failed first would hide exactly the
     * failure this change exists to surface — its capture never happens, so the
     * shouldIgnoreError rescue never runs and `alreadyReported` eats the rethrow.
     */
    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
        'still captures a failed %s after a GET to the same url failed in the window',
        async (method) => {
            hasRecentFailure.mockReturnValue(true)
            await expect(fetchWithSentry('https://api.peanut.me/charges', { method })).rejects.toThrow(
                'Something went wrong. Please try again.'
            )
            expect(Sentry.captureException).toHaveBeenCalledTimes(1)
        }
    )

    it('still dedupes a repeated GET to the same url', async () => {
        hasRecentFailure.mockReturnValue(true)
        await expect(fetchWithSentry('https://api.peanut.me/charges', { method: 'GET' })).rejects.toThrow()
        expect(Sentry.captureException).not.toHaveBeenCalled()
    })

    it('still records the failure for the connectivity banner either way', async () => {
        hasRecentFailure.mockReturnValue(true)
        await expect(fetchWithSentry('https://api.peanut.me/users/me')).rejects.toThrow()
        expect(reportNetworkError).toHaveBeenCalledWith('https://api.peanut.me/users/me', 0)
    })
})

describe('sensitive QR lookup telemetry', () => {
    const secret = 'private-qr-id#p=private-link-secret'
    const url = `https://api.peanut.me/qr/${secret}`
    let info: jest.SpyInstance
    beforeEach(() => {
        jest.clearAllMocks()
        jest.mocked(require('../connectivity').hasRecentFailure).mockReturnValue(false)
        info = jest.spyOn(console, 'info').mockImplementation(() => {})
    })
    afterEach(() => {
        info.mockRestore()
        jest.useRealTimers()
    })
    const assertPrivate = () => {
        const calls = [
            jest.mocked(Sentry.captureMessage).mock.calls,
            jest.mocked(Sentry.captureException).mock.calls,
            info.mock.calls,
        ]
        const serialized = JSON.stringify(calls, (_key, value) =>
            value instanceof Error ? { message: value.message, stack: value.stack, cause: value.cause } : value
        )
        expect(serialized).not.toContain(secret)
        expect(serialized).not.toContain('private-response')
    }
    it('reports a failed status without the request URL or echoed response, preserving the response', async () => {
        const response = {
            ok: false,
            status: 500,
            clone: jest.fn(() => ({ json: async () => ({ error: 'private-response' }) })),
        } as unknown as Response
        global.fetch = jest.fn().mockResolvedValue(response)
        expect(await fetchWithSentry(url, { redactTelemetry: true })).toBe(response)
        expect(response.clone).not.toHaveBeenCalled()
        expect(Sentry.captureMessage).toHaveBeenCalledWith('Request failed with status 500', {
            level: 'error',
            extra: { method: 'GET', status: 500 },
        })
        expect(global.fetch).toHaveBeenCalledWith(url, expect.not.objectContaining({ redactTelemetry: true }))
        assertPrivate()
    })
    it('replaces network errors that echo the scanned URL', async () => {
        global.fetch = jest.fn().mockRejectedValue(new Error(secret))
        await expect(fetchWithSentry(url, { redactTelemetry: true })).rejects.toThrow('Something went wrong')
        expect(Sentry.captureException).toHaveBeenCalledWith(
            new Error('Request failed'),
            expect.objectContaining({ extra: expect.objectContaining({ url: '[redacted]' }) })
        )
        assertPrivate()
    })
    it('redacts both timeout retry logs and the final report', async () => {
        jest.useFakeTimers()
        global.fetch = jest.fn().mockRejectedValue(Object.assign(new Error(secret), { name: 'AbortError' }))
        const failed = expect(fetchWithSentry(url, { redactTelemetry: true }, 1000)).rejects.toThrow(
            'Peanut is taking too long'
        )
        await jest.runAllTimersAsync()
        await failed
        expect(global.fetch).toHaveBeenCalledTimes(2)
        expect(Sentry.captureException).toHaveBeenCalled()
        assertPrivate()
    })
})

describe('the verified address never reaches Sentry', () => {
    it('is redacted wholesale, request and response alike', () => {
        const body = JSON.stringify({ streetLine1: '9 Sample Road', city: 'Sampleton', postalCode: '99999' })
        expect(sanitizeRequestBody('/users/me/verified-address', body)).toBe('[REDACTED: sensitive endpoint]')
        expect(sanitizeResponseBody('/users/me/verified-address', JSON.parse(body))).toBe(
            '[REDACTED: sensitive endpoint]'
        )
    })
})

describe('profile and identity saves never reach Sentry', () => {
    it.each([
        'https://api.peanut.me/update-user',
        'https://api.peanut.me/users/email-change',
        'https://api.peanut.me/users/identity',
        'https://api.peanut.me/users/identity/restart',
        'https://api.peanut.me/users/residence-change/start',
    ])('redacts %s wholesale', (url) => {
        const body = JSON.stringify({ taxId: '12-345', street: '9 Sample Road', citizenship: 'AR' })
        expect(sanitizeRequestBody(url, body)).toBe('[REDACTED: sensitive endpoint]')
        expect(sanitizeResponseBody(url, JSON.parse(body))).toBe('[REDACTED: sensitive endpoint]')
    })

    it('does not over-match similarly named paths', () => {
        const body = JSON.stringify({ amount: 1 })
        expect(sanitizeRequestBody('/update-username', body)).toBe(body)
        expect(sanitizeRequestBody('/users/identity-check', body)).toBe(body)
    })

    it('scrubs the bare personal-data keys on any other endpoint', () => {
        const out = scrubObject({
            phone: '+1 555 0100',
            street: '9 Sample Road',
            town: 'Sampleton',
            postCode: '99999',
            nationality: 'AR',
            citizenship: 'AR',
            countryOfBirth: 'AR',
            cityOfBirth: 'Rosario',
            taxId: '20-12345678-9',
            country: 'AR',
        }) as Record<string, string>
        for (const key of [
            'phone',
            'street',
            'town',
            'postCode',
            'nationality',
            'citizenship',
            'countryOfBirth',
            'cityOfBirth',
            'taxId',
        ]) {
            expect(out[key]).toBe('[REDACTED]')
        }
        expect(out.country).toBe('AR')
    })
})

describe('the step-up proof never reaches Sentry (TASK-24812)', () => {
    it('redacts x-step-up-token in the reported request headers', async () => {
        jest.clearAllMocks()
        jest.spyOn(console, 'info').mockImplementation(() => {})
        global.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 503,
            clone: () => ({ json: () => Promise.resolve({ error: 'disabled' }), text: () => Promise.resolve('') }),
        } as unknown as Response)

        await fetchWithSentry('https://api.peanut.me/users/email-change', {
            method: 'POST',
            headers: { 'x-step-up-token': 'proof-jwt', 'content-type': 'application/json' },
            body: JSON.stringify({ email: 'new@example.com' }),
        })

        const extra = (Sentry.captureMessage as jest.Mock).mock.calls[0][1].extra
        expect(extra.requestHeaders).toEqual({ 'x-step-up-token': '[REDACTED]', 'content-type': 'application/json' })
        expect(extra.requestBody).toBe('[REDACTED: sensitive endpoint]')
    })
})

describe('the owner of a bank account never reaches Sentry (TASK-24177)', () => {
    it.each([
        ['a company', { businessName: 'Acme Trading LLC' }],
        ['a person', { firstName: 'Ada', lastName: 'Lovelace' }],
    ])('a refused add of the account of %s is reported without the name', async (_, accountOwnerName) => {
        jest.clearAllMocks()
        jest.spyOn(console, 'info').mockImplementation(() => {})
        const refusal = {
            error: 'Some of your bank details could not be validated.',
            accountOwnerName: 'Acme Lovelace',
        }
        global.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 422,
            clone: () => ({ json: () => Promise.resolve(refusal), text: () => Promise.resolve('') }),
        } as unknown as Response)

        await fetchWithSentry('https://api.peanut.me/users/accounts', {
            method: 'POST',
            body: JSON.stringify({ accountType: 'us', accountOwnerName }),
        })

        const { calls } = (Sentry.captureMessage as jest.Mock).mock
        expect(calls).toHaveLength(1)
        expect(calls[0][1].extra.requestBody).toContain('"accountType":"us"')
        expect(JSON.stringify(calls)).not.toMatch(/Acme|Ada|Lovelace/)
    })

    it('hides the company name wherever it is nested', () => {
        expect(scrubObject({ owner: { businessName: 'Acme' }, business_name: 'Acme', bankName: 'Test Bank' })).toEqual({
            owner: { businessName: '[REDACTED]' },
            business_name: '[REDACTED]',
            bankName: 'Test Bank',
        })
    })
})

describe('Manteca limit-increase PII redaction in Sentry (CG3)', () => {
    it('redacts request and response bodies for /users/manteca/limit-increase and scrubs comment fields', () => {
        expect(
            sanitizeRequestBody(
                'https://api.peanut.me/users/manteca/limit-increase',
                JSON.stringify({ userComment: 'My employer pays $5000' })
            )
        ).toBe('[REDACTED: sensitive endpoint]')
        expect(
            sanitizeResponseBody('https://api.peanut.me/users/manteca/limit-increase?geo=AR', {
                request: { rejectionComment: 'Missing full name on payslip' },
            })
        ).toBe('[REDACTED: sensitive endpoint]')
        expect(
            scrubObject({
                userComment: 'My employer pays $5000',
                rejectionComment: 'Missing full name on payslip',
                geo: 'AR',
            })
        ).toEqual({
            userComment: '[REDACTED]',
            rejectionComment: '[REDACTED]',
            geo: 'AR',
        })
    })
})
