import type {
    FeatureReverificationEntry,
    FeatureReverificationStartConflictCode,
} from '@/app/actions/types/kyc-reverification.types'
import type { PaperworkVerificationFeature } from '@/app/actions/types/kyc-paperwork-verification.types'
import { isFeatureReverificationEntry } from '@/utils/kyc-reverification'

export type ReverificationStartResolution = 'residence-not-supported' | 'refused' | 'blocked' | 'reconcile'

export const REVERIFICATION_INVITATION_COPY = {
    card: 'inviteCard',
    bank: 'inviteBank',
    local: 'inviteLocal',
} as const

export const REVERIFICATION_REFUSAL_COPY = {
    card: 'refusalCard',
    bank: 'refusalBank',
    local: 'refusalLocal',
} as const

export const REVERIFICATION_RECONCILE_CODES: readonly string[] = [
    'reverification_not_required',
    'reverification_finished',
] satisfies readonly FeatureReverificationStartConflictCode[]

export const REVERIFICATION_REFUSAL_CODE: FeatureReverificationStartConflictCode = 'feature_not_open'

const UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i

export function reverificationStorageKey(owner: string, feature: PaperworkVerificationFeature): string {
    return 'kyc:feature-reverification:' + JSON.stringify([owner, feature])
}

export function reverificationResumeKey(
    storageKey: string,
    targetProvider: FeatureReverificationEntry['targetProvider'] | null | undefined,
    destination: string | null | undefined
): string {
    return storageKey + ':' + JSON.stringify([targetProvider ?? null, destination ?? null])
}

export function clearReverificationStorage(key: string): void {
    try {
        sessionStorage.removeItem(key)
    } catch {
        // embedded browsers can deny session storage access
    }
}

export function readReverificationResume(
    storageKey: string
): { entry: FeatureReverificationEntry; allowReturn: boolean } | null {
    try {
        const raw = sessionStorage.getItem(storageKey)
        if (!raw || raw.length > 2048) return null
        const saved = JSON.parse(raw) as { entry?: unknown; allowReturn?: unknown }
        if (!isFeatureReverificationEntry(saved?.entry) || !saved.entry.attemptId) return null
        return { entry: saved.entry, allowReturn: saved.allowReturn === true }
    } catch {
        return null
    }
}

export function saveReverificationResume(
    storageKey: string,
    entry: FeatureReverificationEntry,
    allowReturn: boolean
): void {
    try {
        const { kind, feature, targetProvider, attemptId } = entry
        sessionStorage.setItem(
            storageKey,
            JSON.stringify({ entry: { kind, feature, targetProvider, attemptId }, allowReturn })
        )
    } catch {
        // the current view can still continue when storage is unavailable
    }
}

export function allocateReverificationRequestKey(storageKey: string): string {
    let saved: string | null = null
    try {
        saved = sessionStorage.getItem(storageKey)
    } catch {
        // storage can be unavailable in embedded browsers
    }
    if (saved && UUID_PATTERN.test(saved)) return saved
    const key = crypto.randomUUID()
    try {
        sessionStorage.setItem(storageKey, key)
    } catch {
        // the mounted invitation still retains the key for retries
    }
    return key
}
