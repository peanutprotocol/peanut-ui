/**
 * Step-up authentication client.
 *
 * Sensitive routes (card PAN/CVV, PIN, withdrawal, bank-account add) want more
 * than a week-old session cookie: they want proof the person is still holding
 * the device. This runs a WebAuthn assertion against the user's own passkey and
 * exchanges it for a short-lived proof token.
 *
 * The token is cached for its lifetime so a multi-step flow (approve → prepare)
 * costs one Face ID prompt, not one per request. A login mints one too
 * (primeStepUpToken via the verify-capture fetch wrapper), so opening the
 * card right after logging in costs no extra sheet.
 */

import { startAuthentication } from '@simplewebauthn/browser'
import { customDecoder, decodeApiResponse, openApiDecoder } from '@/utils/api-decode'
import { apiErrorFromResponse } from '@/services/api-error'
import { apiFetch } from '@/utils/api-fetch'
import { getNativeRpId, isCapacitor } from '@/utils/capacitor'
import { guardPasskeyCeremony, isCeremonyGuardError } from '@/utils/passkeyCeremony.utils'
import { classifyPasskeyError } from '@/utils/webauthn.utils'
import { captureSessionFence } from '@/utils/session-fence'
import { withCeremonyPurpose } from '@/utils/webauthn-ceremony-telemetry'
import { beginCeremonyTiming, startCeremonyPhase, type CeremonyTiming } from '@/utils/webauthn-ceremony-telemetry'
import { clearCachedStepUpToken, getCachedStepUpToken, setCachedStepUpToken } from './step-up-cache'

export const STEP_UP_HEADER = 'x-step-up-token'

type StepUpAuthOptions = Parameters<typeof startAuthentication>[0]

const stepUpOptionsDecoder = customDecoder<StepUpAuthOptions>('POST /auth/step-up/options', (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    if (typeof record.challenge !== 'string' || record.challenge.length === 0) return null
    return body as StepUpAuthOptions
})

const stepUpVerifyDecoder = openApiDecoder('POST /auth/step-up/verify')

export class StepUpError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'StepUpError'
    }
}

function currentRpId(): string {
    return isCapacitor() ? getNativeRpId() : window.location.hostname.replace(/^www\./, '')
}

/** The one passkey prompt in progress. Every caller that needs a proof meanwhile waits for it. */
let inFlight: { proof: Promise<string>; isCurrent: () => boolean } | null = null

/** Ends the proof with its session (logout): the cached one, and one still being obtained. */
export function clearStepUpToken(): void {
    inFlight = null
    clearCachedStepUpToken()
}

/**
 * Seeds the cache from a token minted alongside a login: a login assertion
 * seconds old is as fresh as a step-up one, so the card does not ask again.
 */
export function primeStepUpToken(token: string, expiresIn: number): void {
    setCachedStepUpToken(token, expiresIn)
}

/**
 * The cached proof, or a new one. Concurrent callers share one passkey prompt
 * and its outcome: a second prompt would fail while the first is open.
 */
export async function getStepUpToken(): Promise<string> {
    const cached = getCachedStepUpToken()
    if (cached) return cached
    if (inFlight?.isCurrent()) return inFlight.proof

    const session = captureSessionFence()
    const attempt: { proof: Promise<string>; isCurrent: () => boolean } = {
        proof: Promise.resolve(''),
        isCurrent: () => inFlight === attempt && session.current(),
    }
    inFlight = attempt
    attempt.proof = obtainProof(attempt.isCurrent).finally(() => {
        if (inFlight === attempt) inFlight = null
    })
    return attempt.proof
}

async function obtainProof(isCurrent: () => boolean): Promise<string> {
    // Step-up's API requests sit outside its credential guard; preserve that timeout boundary.
    let timing: CeremonyTiming | undefined
    try {
        timing = beginCeremonyTiming?.(Date.now(), 'step_up')
        timing?.activate()
    } catch {}
    try {
        const rpID = currentRpId()

        const optionsDone = startCeremonyPhase?.(timing, 'options')
        let optionsResponse: Response
        try {
            optionsResponse = await apiFetch('/auth/step-up/options', {
                method: 'POST',
                body: JSON.stringify({ rpID }),
            })
        } finally {
            try {
                optionsDone?.()
            } catch {}
        }
        if (!optionsResponse.ok) {
            throw new StepUpError(
                optionsResponse.status === 404
                    ? 'No passkey is registered for this account.'
                    : 'Could not start verification.'
            )
        }
        const decodedOptions = await decodeApiResponse(optionsResponse, stepUpOptionsDecoder, {
            route: '/auth/step-up/options',
            method: 'POST',
            fallbackMessage: 'Could not start verification.',
        })
        if (!decodedOptions.ok) {
            throw new StepUpError('Could not start verification.')
        }
        const options = decodedOptions.data
        try {
            timing?.bindChallenge(options.challenge)
        } catch {}

        // Same guard class as login (TASK-21782): a step-up racing the async shim
        // install on native runs the webview's raw WebAuthn, which silently never
        // settles. Gate on the shim and bound the ceremony; guard failures surface
        // as StepUpError so callers render the curated copy, not a raw timeout.
        let cred: Awaited<ReturnType<typeof startAuthentication>>
        try {
            cred = await withCeremonyPurpose('step_up', () =>
                guardPasskeyCeremony(() => startAuthentication(options), { timing })
            )
        } catch (error) {
            if (isCeremonyGuardError(error)) throw new StepUpError(classifyPasskeyError(error).message)
            throw error
        }

        const verifyDone = startCeremonyPhase?.(timing, 'verify')
        let verifyResponse: Response
        try {
            verifyResponse = await apiFetch('/auth/step-up/verify', {
                method: 'POST',
                body: JSON.stringify({ cred, rpID }),
            })
        } finally {
            try {
                verifyDone?.()
            } catch {}
        }
        if (!verifyResponse.ok) {
            throw new StepUpError('Could not confirm it is you.')
        }

        const decodedVerify = await decodeApiResponse(verifyResponse, stepUpVerifyDecoder, {
            route: '/auth/step-up/verify',
            method: 'POST',
            fallbackMessage: 'Could not confirm it is you.',
        })
        if (!decodedVerify.ok) {
            throw new StepUpError('Could not confirm it is you.')
        }
        // The person logged out or switched account meanwhile: this proof is not for the next one.
        if (!isCurrent()) throw new StepUpError('Could not confirm it is you.')
        const { token, expiresIn } = decodedVerify.data
        setCachedStepUpToken(token, expiresIn)
        return token
    } catch (error) {
        try {
            timing?.finish(error)
        } catch {}
        throw error
    } finally {
        try {
            timing?.finish()
            timing?.dispose()
        } catch {}
    }
}

/** Adds the proof header, acquiring one if needed. */
export async function withStepUpHeader(headers: Record<string, string>): Promise<Record<string, string>> {
    return { ...headers, [STEP_UP_HEADER]: await getStepUpToken() }
}

async function rejectsStepUpProof(response: Response): Promise<boolean> {
    if (response.status !== 401) return false
    // A clone, so the caller can still read the answer.
    return (await apiErrorFromResponse(response.clone(), '')).code === 'STEP_UP_REQUIRED'
}

/**
 * Sends a request with a step-up proof. If the API answers that the proof is
 * no longer good, asks for the passkey again and sends the request once more.
 * That 401 comes before the route does any work, so sending again is safe. A
 * second refusal is returned as it is, and a cancelled prompt throws. Nothing is
 * sent again once the session that started the request has ended.
 */
export async function requestWithStepUp(send: (proof: string) => Promise<Response>): Promise<Response> {
    const session = captureSessionFence()
    const proof = await getStepUpToken()
    const response = await send(proof)
    if (!(await rejectsStepUpProof(response)) || !session.current()) return response
    // Another request may have replaced the proof already: keep that newer one.
    if (getCachedStepUpToken() === proof) clearCachedStepUpToken()
    const replacement = await getStepUpToken()
    if (!session.current()) throw new StepUpError('Could not confirm it is you.')
    return send(replacement)
}
