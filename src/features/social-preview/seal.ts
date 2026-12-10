import { createCipheriv, createDecipheriv, createHash, createHmac } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { SPEC_TEXT_MAX } from './format'
import { CARD_LOCALES, CARD_TEMPLATES, type Audience, type CardSpec } from './types'
import { isRecord } from '@/utils/is-record'

/*
 * Card specs travel sealed (encrypted and authenticated) in the image address,
 * so /api/og can never draw text it did not write (bug 1), and names and notes
 * stay out of request logs. Plan: mono projects/social-previews/architecture.md,
 * section 1.4.
 *
 * Token: base64url(version ‖ nonce(12) ‖ ciphertext ‖ tag(16)), AES-256-GCM over
 * the deflated JSON, the audience as additional data. The nonce is derived from
 * the plaintext, so the same card always gets the same address and every cache
 * works.
 */

const VERSION = 1
const NONCE_BYTES = 12
const TAG_BYTES = 16
// a spec is a few hundred bytes; the cap stops a crafted token from inflating far
const MAX_SPEC_BYTES = 16 * 1024

// Local runs, CI, boat, PR previews, tests and native builds. Anyone with the
// repo can read it, so production and staging refuse to use it.
const DEVELOPMENT_KEY = createHash('sha256').update('peanut social preview development key').digest()

type Env = Partial<Record<'SOCIAL_PREVIEW_KEY' | 'VERCEL_ENV' | 'VERCEL_GIT_COMMIT_REF', string>>

/**
 * SOCIAL_PREVIEW_KEY (32 bytes, base64) when it is set. Production
 * (VERCEL_ENV=production) and staging (the Vercel deploy of branch dev) throw
 * without it, so their build fails instead of sealing with a public key.
 */
export function resolveSealKey(env: Env): Buffer {
    const configured = env.SOCIAL_PREVIEW_KEY?.trim()
    if (configured) {
        const key = Buffer.from(configured, 'base64')
        if (key.length !== 32) throw new Error('SOCIAL_PREVIEW_KEY must be 32 bytes, base64-encoded')
        return key
    }
    if (env.VERCEL_ENV === 'production' || env.VERCEL_GIT_COMMIT_REF === 'dev') {
        throw new Error(
            'SOCIAL_PREVIEW_KEY is not set: production and staging must not seal cards with the development key'
        )
    }
    return DEVELOPMENT_KEY
}

const KEY = resolveSealKey(process.env)
// separate keys for encryption and nonce derivation, both from the one secret
const ENCRYPTION_KEY = createHmac('sha256', KEY).update('social-preview encrypt').digest()
const NONCE_KEY = createHmac('sha256', KEY).update('social-preview nonce').digest()

export function sealCard(spec: CardSpec): string {
    const plaintext = deflateRawSync(Buffer.from(JSON.stringify(spec), 'utf8'))
    const aad = Buffer.from(spec.audience, 'utf8')
    const nonce = createHmac('sha256', NONCE_KEY).update(aad).update(plaintext).digest().subarray(0, NONCE_BYTES)
    const cipher = createCipheriv('aes-256-gcm', ENCRYPTION_KEY, nonce)
    cipher.setAAD(aad)
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
    return Buffer.concat([Buffer.from([VERSION]), nonce, ciphertext, cipher.getAuthTag()]).toString('base64url')
}

/** The spec, or null for any token that does not open as a valid spec for this audience. */
export function openCard(token: string, audience: Audience): CardSpec | null {
    try {
        const bytes = Buffer.from(token, 'base64url')
        if (bytes.length <= 1 + NONCE_BYTES + TAG_BYTES || bytes[0] !== VERSION) return null
        const nonce = bytes.subarray(1, 1 + NONCE_BYTES)
        const ciphertext = bytes.subarray(1 + NONCE_BYTES, bytes.length - TAG_BYTES)
        const decipher = createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, nonce)
        decipher.setAAD(Buffer.from(audience, 'utf8'))
        decipher.setAuthTag(bytes.subarray(bytes.length - TAG_BYTES))
        const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()])
        const spec: unknown = JSON.parse(
            inflateRawSync(plaintext, { maxOutputLength: MAX_SPEC_BYTES }).toString('utf8')
        )
        return isCardSpec(spec, audience) ? spec : null
    } catch {
        return null
    }
}

// Authentication already proves the server wrote the spec. This check keeps a
// spec from an older deploy, or a bug, from reaching the renderer malformed.
function isCardSpec(value: unknown, audience: Audience): value is CardSpec {
    return (
        isRecord(value) &&
        value.v === 1 &&
        value.audience === audience &&
        (CARD_LOCALES as readonly unknown[]).includes(value.locale) &&
        typeof value.t === 'string' &&
        Object.hasOwn(CARD_TEMPLATES, value.t) &&
        typeof value.alt === 'string' &&
        textWithinCaps(value)
    )
}

function textWithinCaps(value: unknown): boolean {
    if (typeof value === 'string') return value.length <= SPEC_TEXT_MAX
    if (typeof value === 'number') return Number.isFinite(value)
    if (Array.isArray(value)) return value.every(textWithinCaps)
    if (isRecord(value)) return Object.values(value).every(textWithinCaps)
    return false
}
