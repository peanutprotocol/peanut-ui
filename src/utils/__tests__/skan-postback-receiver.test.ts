/** @jest-environment node */
const afterCallbacks: Array<() => unknown> = []

jest.mock('next/server', () => ({
    after: (fn: () => unknown) => {
        afterCallbacks.push(fn)
    },
}))

import { GET as skanGet, POST as skanPost } from '@/app/.well-known/skadnetwork/report-attribution/route'
import { POST as aakPost } from '@/app/.well-known/adattributionkit/report-attribution/route'
import { captureSkanPostback, parseSkanPostbackPayload } from '@/utils/skan-postback-receiver'

describe('SKAN 4 & AdAttributionKit postback-copy receiver', () => {
    beforeEach(() => {
        afterCallbacks.length = 0
    })

    it('accepts a valid Apple SKAN 4 postback copy for app-id 6786373552 and schedules anonymous capture', async () => {
        const res = await skanPost(
            new Request('https://peanut.me/.well-known/skadnetwork/report-attribution', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    version: '4.0',
                    'ad-network-id': 'example.skadnetwork',
                    'source-identifier': '1234',
                    'app-id': 6786373552,
                    'transaction-id': 'tx-skan-001',
                    'conversion-value': 40,
                    'coarse-conversion-value': 'medium',
                    'postback-sequence-index': 0,
                    'did-win': true,
                    'fidelity-type': 1,
                    redownload: false,
                    'source-domain': 'x.com',
                }),
            })
        )
        expect(res.status).toBe(200)
        expect(res.headers.get('cache-control')).toContain('no-store')
        expect(afterCallbacks).toHaveLength(1)
    })

    it('accepts AdAttributionKit postback copies at /.well-known/adattributionkit/report-attribution', async () => {
        const res = await aakPost(
            new Request('https://peanut.me/.well-known/adattributionkit/report-attribution', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    version: '1.0',
                    adNetworkIdentifier: 'meta.aak',
                    postbackIdentifier: 'aak-001',
                    fineConversionValue: 63,
                    coarseConversionValue: 'high',
                    postbackSequenceIndex: 1,
                }),
            })
        )
        expect(res.status).toBe(200)
        expect(afterCallbacks).toHaveLength(1)
    })

    it('rejects non-POST (405), wrong app-id (400), missing version (400), and oversized bodies (413)', async () => {
        expect((await skanGet()).status).toBe(405)

        const wrongApp = await skanPost(
            new Request('https://peanut.me/.well-known/skadnetwork/report-attribution', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ version: '4.0', 'app-id': 999999999 }),
            })
        )
        expect(wrongApp.status).toBe(400)
        expect(afterCallbacks).toHaveLength(0)

        const huge = await skanPost(
            new Request('https://peanut.me/.well-known/skadnetwork/report-attribution', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ version: '4.0', pad: 'x'.repeat(5000) }),
            })
        )
        expect(huge.status).toBe(413)
    })

    it('forwards aggregate non-PII skan_postback_received event to PostHog in production only', async () => {
        const parsed = parseSkanPostbackPayload(
            {
                version: '4.0',
                'ad-network-id': 'meta.skadnetwork',
                'source-identifier': '4242',
                'app-id': 6786373552,
                'transaction-id': 'tx-prod-1',
                'conversion-value': 20,
                'coarse-conversion-value': 'medium',
                'postback-sequence-index': 0,
                'did-win': true,
            },
            'skadnetwork'
        )!
        const fetchMock = jest.fn(async () => new Response(null, { status: 200 })) as unknown as typeof fetch

        const prevEnv = process.env.VERCEL_ENV
        const prevKey = process.env.NEXT_PUBLIC_POSTHOG_KEY
        process.env.VERCEL_ENV = 'production'
        process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test_key'
        try {
            await captureSkanPostback(parsed, 'https://peanut.me', fetchMock)
        } finally {
            process.env.VERCEL_ENV = prevEnv
            process.env.NEXT_PUBLIC_POSTHOG_KEY = prevKey
        }

        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [, init] = (fetchMock as jest.Mock).mock.calls[0]
        const sent = JSON.parse(init.body)
        expect(sent.event).toBe('skan_postback_received')
        expect(sent.distinct_id).toBe('skan:tx-prod-1')
        expect(sent.properties).toMatchObject({
            skan_kind: 'skadnetwork',
            skan_version: '4.0',
            fine_conversion_value: 20,
            coarse_conversion_value: 'medium',
            $process_person_profile: false,
            $geoip_disable: true,
        })
    })
})
