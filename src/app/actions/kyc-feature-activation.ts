import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import type { paths } from '@/types/api.generated'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'
import { kycClientHeaders } from '@/utils/kyc-client-headers'
import { featureReverificationConflict } from '@/utils/kyc-reverification'
import type { FeatureReverificationConflict } from './types/kyc-reverification.types'

type Activation = paths['/users/kyc/features/{feature}/activate']['post']
export type KycActivationFeature = Activation['parameters']['path']['feature']
export type KycActivationReport = Activation['responses'][200]['content']['application/json']
type Conflict = Activation['responses'][409]['content']['application/json']
export type KycFeatureActivationResult =
    | { kind: 'report'; report: KycActivationReport }
    | ({ kind: 'conflict' } & Conflict)
    | ({ kind: 'conflict' } & FeatureReverificationConflict)
    | { kind: 'failed' }

const FEATURES: ReadonlySet<string> = new Set<KycActivationFeature>(['qr', 'bank', 'local', 'card', 'pix'])
const STATES: ReadonlySet<string> = new Set<KycActivationReport['state']>([
    'ready',
    'on',
    'setting_up',
    'pending',
    'action_required',
    'refused',
    'not_requested',
])
const CONFLICTS: ReadonlySet<string> = new Set<Conflict['code']>([
    'identity_not_approved',
    'feature_not_open',
    'questions_missing',
])

const kycActivationBodyDecoder = customDecoder<{ body: unknown }>('KycActivationBody', (body) => ({ body }))

export async function activateKycFeature(feature: KycActivationFeature): Promise<KycFeatureActivationResult> {
    if (!FEATURES.has(feature)) return { kind: 'failed' }
    let status: number | undefined
    try {
        const response = await serverFetch(`/users/kyc/features/${feature}/activate`, {
            method: 'POST',
            offeredStep: {
                step: 'feature_activation',
                family: feature,
                follows: ['questions_missing', 'identity_not_approved'],
            },
            headers: kycClientHeaders(),
            cache: 'no-store',
            redactTelemetry: true,
        })
        status = response.status
        const decoded = await decodeApiResponse(response, kycActivationBodyDecoder, {
            route: '/users/kyc/features/:feature/activate',
            method: 'POST',
            fallbackMessage: 'KYC activation failed',
        })
        if (!decoded.ok && decoded.kind === 'invalid_json') {
            throw new SyntaxError('Invalid JSON response')
        }
        const body = decoded.ok ? decoded.data.body : decoded.kind === 'http' ? decoded.body : null
        const reverification = featureReverificationConflict(status, body)
        if (reverification) return { kind: 'conflict', ...reverification }
        if (!isRecord(body)) {
            if (!(status >= 400 && status < 500))
                Sentry.captureException(new Error('Invalid KYC activation response'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'feature_activation' },
                })
            return { kind: 'failed' }
        }
        if (
            response.status === 200 &&
            typeof body.state === 'string' &&
            STATES.has(body.state) &&
            (body.action === undefined || typeof body.action === 'string') &&
            (body.reason === undefined || typeof body.reason === 'string')
        )
            return { kind: 'report', report: body as unknown as KycActivationReport }
        if (
            response.status === 409 &&
            typeof body.code === 'string' &&
            CONFLICTS.has(body.code) &&
            (body.step === undefined || typeof body.step === 'string')
        )
            return {
                kind: 'conflict',
                code: body.code as Conflict['code'],
                ...(body.step === undefined ? {} : { step: body.step }),
            } as KycFeatureActivationResult
        if (!(status >= 400 && status < 500))
            Sentry.captureException(new Error('KYC activation failed'), {
                tags: { ...criticalFlowTags('kyc'), kyc_step: 'feature_activation' },
            })
    } catch (error) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'feature_activation' } })
        return { kind: 'failed' }
    }
    return { kind: 'failed' }
}
