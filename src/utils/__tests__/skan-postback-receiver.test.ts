/**
 * @jest-environment node
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
    APPLE_PRODUCTION_P256_PUBLIC_KEY_B64,
    PEANUT_IOS_APP_ID,
    buildPostHogCaptureBody,
    buildSkanSignedString,
    deterministicPostbackUuid,
    handleAttributionPostback,
    verifyAdAttributionKitPostback,
    verifySkanPostback,
    type NormalizedAttributionPostback,
} from '../skan-postback-receiver'
import { POST as postAppAttribution } from '@/app/.well-known/appattribution/report-attribution/route'
import { POST as postSkan } from '@/app/.well-known/skadnetwork/report-attribution/route'

function generateTestKeyPair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const spkiDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer
    return { publicKeyB64: spkiDer.toString('base64'), privateKey }
}

function signSkan4(payload: Record<string, unknown>, privateKey: crypto.KeyObject): Record<string, unknown> {
    const signed = buildSkanSignedString(payload)
    if (!signed) throw new Error('test payload failed buildSkanSignedString')
    const sig = crypto.sign('sha256', new Uint8Array(Buffer.from(signed, 'utf8')), {
        key: privateKey,
        dsaEncoding: 'der',
    })
    return { ...payload, 'attribution-signature': sig.toString('base64') }
}

function signAdAttributionKitJws(
    payload: Record<string, unknown>,
    privateKey: crypto.KeyObject,
    alg = 'ES256'
): { 'jws-string': string } {
    const headerB64 = Buffer.from(JSON.stringify({ alg, kid: 'apple-cas-identifier/0' })).toString('base64url')
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const sig = crypto.sign('sha256', new Uint8Array(Buffer.from(`${headerB64}.${payloadB64}`, 'ascii')), {
        key: privateKey,
        dsaEncoding: 'ieee-p1363',
    })
    return { 'jws-string': `${headerB64}.${payloadB64}.${sig.toString('base64url')}` }
}

describe('SKAdNetwork 4 & AdAttributionKit postback receivers', () => {
    const { publicKeyB64, privateKey } = generateTestKeyPair()

    test('Apple production NIST P-256 SPKI public key parses cleanly', () => {
        const key = crypto.createPublicKey({
            key: Buffer.from(APPLE_PRODUCTION_P256_PUBLIC_KEY_B64, 'base64'),
            format: 'der',
            type: 'spki',
        })
        expect(key.asymmetricKeyType).toBe('ec')
    })

    test('AdAttributionKit route lives at Apple documented /.well-known/appattribution/report-attribution path', () => {
        const expected = path.resolve(__dirname, '../../app/.well-known/appattribution/report-attribution/route.ts')
        const wrong = path.resolve(__dirname, '../../app/.well-known/adattributionkit/report-attribution/route.ts')
        expect(fs.existsSync(expected)).toBe(true)
        expect(fs.existsSync(wrong)).toBe(false)
    })

    test('verifies signed SKAN 4.0 app-ad and web-ad postbacks and extracts fields', () => {
        const appPayload = signSkan4(
            {
                version: '4.0',
                'ad-network-id': 'example123.skadnetwork',
                'source-identifier': '42',
                'app-id': PEANUT_IOS_APP_ID,
                'transaction-id': 'tx-skan-app-1',
                redownload: false,
                'source-app-id': 987654321,
                'fidelity-type': 1,
                'did-win': true,
                'postback-sequence-index': 0,
                'conversion-value': 40,
                'coarse-conversion-value': 'medium',
            },
            privateKey
        )
        expect(verifySkanPostback(appPayload, publicKeyB64)).toEqual({
            scheme: 'skadnetwork',
            version: '4.0',
            transactionId: 'tx-skan-app-1',
            adNetworkId: 'example123.skadnetwork',
            sourceIdentifier: '42',
            conversionValue: 40,
            coarseConversionValue: 'medium',
            postbackSequenceIndex: 0,
            didWin: true,
            redownload: false,
            fidelityType: 1,
            conversionType: null,
            marketplaceIdentifier: null,
        })

        const webPayload = signSkan4(
            {
                version: '4.0',
                'ad-network-id': 'example123.skadnetwork',
                'source-identifier': '0123',
                'app-id': PEANUT_IOS_APP_ID,
                'transaction-id': 'tx-skan-web-2',
                redownload: false,
                'source-domain': 'x.com',
                'fidelity-type': 1,
                'did-win': true,
                'postback-sequence-index': 1,
                'coarse-conversion-value': 'high',
            },
            privateKey
        )
        expect(verifySkanPostback(webPayload, publicKeyB64)?.postbackSequenceIndex).toBe(1)
    })

    test('rejects unsigned, forged, tampered, or wrong-app-id SKAN postbacks without emitting telemetry', async () => {
        const emitted: NormalizedAttributionPostback[] = []
        const emit = async (p: NormalizedAttributionPostback) => {
            emitted.push(p)
        }

        // Unsigned forged minimal payload (Chip P3)
        const forgedReq = new Request('https://peanut.me/.well-known/skadnetwork/report-attribution', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ version: '4.0', 'did-win': true }),
        })
        const forgedRes = await handleAttributionPostback(forgedReq, 'skadnetwork', { publicKeyB64, emit })
        expect(forgedRes.status).toBe(400)

        // Signed payload tampered after signing
        const signed = signSkan4(
            {
                version: '4.0',
                'ad-network-id': 'example123.skadnetwork',
                'source-identifier': '42',
                'app-id': PEANUT_IOS_APP_ID,
                'transaction-id': 'tx-tamper',
                redownload: false,
                'fidelity-type': 1,
                'did-win': true,
                'postback-sequence-index': 0,
            },
            privateKey
        )
        const tampered = { ...signed, 'source-identifier': '99' }
        expect(verifySkanPostback(tampered, publicKeyB64)).toBeNull()

        // Signed with wrong key (default Apple prod key rejects test key)
        const wrongKeyRes = await postSkan(
            new Request('https://peanut.me/.well-known/skadnetwork/report-attribution', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(signed),
            })
        )
        expect(wrongKeyRes.status).toBe(400)

        // Wrong app-id
        expect(
            buildSkanSignedString({
                version: '4.0',
                'ad-network-id': 'example123.skadnetwork',
                'source-identifier': '42',
                'app-id': 1111111,
                'transaction-id': 'tx-wrong-app',
                redownload: false,
                'fidelity-type': 1,
                'did-win': true,
                'postback-sequence-index': 0,
            })
        ).toBeNull()

        expect(emitted).toHaveLength(0)
    })

    test('verifies signed Apple AdAttributionKit JWS stanza, reads outer conversion values, and emits deterministic PostHog UUID', async () => {
        // Per Apple spec, conversion-value and coarse-conversion-value sit on the outer JSON stanza,
        // NOT inside the signed JWS payload.
        const jwsBody = {
            ...signAdAttributionKitJws(
                {
                    'postback-identifier': 'aak-postback-1',
                    'advertised-item-identifier': PEANUT_IOS_APP_ID,
                    'ad-network-identifier': 'meta.adattributionkit',
                    'source-identifier': '0077',
                    'conversion-type': 'download',
                    'postback-sequence-index': 2,
                    'did-win': true,
                    'marketplace-identifier': 'com.apple.AppStore',
                },
                privateKey
            ),
            'conversion-value': 63,
            'coarse-conversion-value': 'high',
        }

        const parsed = verifyAdAttributionKitPostback(jwsBody, publicKeyB64)
        expect(parsed).toEqual({
            scheme: 'adattributionkit',
            version: 'aak',
            transactionId: 'aak-postback-1',
            adNetworkId: 'meta.adattributionkit',
            sourceIdentifier: '0077',
            conversionValue: 63,
            coarseConversionValue: 'high',
            postbackSequenceIndex: 2,
            didWin: true,
            redownload: null,
            fidelityType: null,
            conversionType: 'download',
            marketplaceIdentifier: 'com.apple.AppStore',
        })

        // Deterministic PostHog UUID prevents Apple retries from inflating counts
        const uuid1 = deterministicPostbackUuid('adattributionkit', 'aak-postback-1')
        const uuid2 = deterministicPostbackUuid('adattributionkit', 'aak-postback-1')
        const uuidOther = deterministicPostbackUuid('skadnetwork', 'aak-postback-1')
        expect(uuid1).toBe(uuid2)
        expect(uuid1).not.toBe(uuidOther)
        expect(uuid1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
        const capture = buildPostHogCaptureBody('phc_test', parsed!)
        expect(capture.uuid).toBe(uuid1)
        expect((capture.properties as Record<string, unknown>).postback_id).toBe('aak-postback-1')
        expect((capture.properties as Record<string, unknown>).conversion_value_authenticated).toBe(false)

        const emitted: NormalizedAttributionPostback[] = []
        const okRes = await handleAttributionPostback(
            new Request('https://peanut.me/.well-known/appattribution/report-attribution', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(jwsBody),
            }),
            'adattributionkit',
            {
                publicKeyB64,
                emit: async (p) => {
                    emitted.push(p)
                },
            }
        )
        expect(okRes.status).toBe(200)
        expect(emitted).toHaveLength(1)
        expect(emitted[0].transactionId).toBe('aak-postback-1')

        // Wrong advertised-item-identifier rejected
        const wrongAppJws = signAdAttributionKitJws(
            {
                'postback-identifier': 'aak-bad-app',
                'advertised-item-identifier': 999999,
                'ad-network-identifier': 'meta.adattributionkit',
                'did-win': true,
            },
            privateKey
        )
        expect(verifyAdAttributionKitPostback(wrongAppJws, publicKeyB64)).toBeNull()

        // Default production Apple key rejects test-signed JWS on the route handler
        const prodReject = await postAppAttribution(
            new Request('https://peanut.me/.well-known/appattribution/report-attribution', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(jwsBody),
            })
        )
        expect(prodReject.status).toBe(400)
    })
})
