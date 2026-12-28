import { type MantecaDepositResponseData } from '@/types/manteca.types'

// Session cache for the active Manteca deposit order, scoped by userId and currency.
// Cleared on logout and only used after an authenticated open-order lookup confirms the
// same order id is still active, so account switches and remote replacements never leak
// or show stale transfer instructions.
const MANTECA_DEPOSIT_CACHE_PREFIX = 'peanut:manteca-open-deposit:'

interface CachedMantecaDeposit {
    userId: string
    orderId: string
    data: MantecaDepositResponseData
}

function cacheKey(userId: string, currency: string): string {
    return `${MANTECA_DEPOSIT_CACHE_PREFIX}${userId}:${currency}`
}

export function readCachedMantecaDeposit(
    userId: string | undefined,
    currency: string | undefined,
    expectedOrderId?: string
): MantecaDepositResponseData | undefined {
    if (!userId || !currency || typeof window === 'undefined') return undefined
    const key = cacheKey(userId, currency)
    try {
        const raw = window.sessionStorage.getItem(key)
        if (!raw) return undefined
        const parsed = JSON.parse(raw) as Partial<CachedMantecaDeposit>
        if (
            parsed?.userId !== userId ||
            !parsed?.orderId ||
            !parsed?.data?.id ||
            parsed.data.id !== parsed.orderId ||
            !parsed.data.stages?.['1']
        ) {
            window.sessionStorage.removeItem(key)
            return undefined
        }
        if (expectedOrderId && parsed.orderId !== expectedOrderId) {
            return undefined
        }
        const expireAt = parsed.data.stages['1'].expireAt
        if (expireAt) {
            const ms = Date.parse(expireAt)
            if (Number.isFinite(ms) && ms <= Date.now()) {
                window.sessionStorage.removeItem(key)
                return undefined
            }
        }
        return parsed.data
    } catch {
        return undefined
    }
}

export function writeCachedMantecaDeposit(
    userId: string | undefined,
    currency: string | undefined,
    data: MantecaDepositResponseData
): void {
    if (!userId || !currency || !data?.id || typeof window === 'undefined') return
    try {
        const entry: CachedMantecaDeposit = { userId, orderId: data.id, data }
        window.sessionStorage.setItem(cacheKey(userId, currency), JSON.stringify(entry))
    } catch {
        // storage unavailable (private mode / quota)
    }
}

export function clearCachedMantecaDeposit(userId: string | undefined, currency: string | undefined): void {
    if (!userId || !currency || typeof window === 'undefined') return
    try {
        window.sessionStorage.removeItem(cacheKey(userId, currency))
    } catch {
        // ignore
    }
}

export function forgetAllMantecaOpenDepositCaches(): void {
    if (typeof window === 'undefined') return
    try {
        const keysToRemove: string[] = []
        for (let i = 0; i < window.sessionStorage.length; i += 1) {
            const key = window.sessionStorage.key(i)
            if (key?.startsWith(MANTECA_DEPOSIT_CACHE_PREFIX)) {
                keysToRemove.push(key)
            }
        }
        keysToRemove.forEach((key) => window.sessionStorage.removeItem(key))
    } catch {
        // ignore
    }
}
