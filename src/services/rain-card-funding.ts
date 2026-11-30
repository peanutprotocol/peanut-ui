import type { RainCardFunding, RainFundingManagementStatus } from './rain'
import { finite, list, narrow, nullable, oneOf, optional, record, text, type Narrowed } from '@/utils/json-shape'

const KNOWN_STATUSES: Record<RainFundingManagementStatus, true> = {
    required: true,
    migration_required: true,
    pending: true,
    ready: true,
    temporarily_unavailable: true,
}

const FUNDING = record({
    allowance: text,
    chainId: text,
    sessionKeyAddress: text,
    spenderAddress: text,
    tokenAddress: text,
    walletAddress: text,
    permission: record({ scopeVersion: finite, ceiling: text, termsVersion: text, authorizationText: text }),
    management: record({
        status: oneOf(KNOWN_STATUSES),
        reason: nullable(text),
        // absent from fixtures written before them; absent reads as null
        migration: optional(
            nullable(
                record({
                    invalidateNonceFloor: finite,
                    uninstall: list(record({ deinitData: text, validationId: text })),
                })
            )
        ),
        stop: optional(nullable(record({ cause: text, state: text }))),
    }),
})

/**
 * The body of GET /rain/cards/funding. `response.json()` is untyped: without
 * this check a `{}` crashed the card holder's screen on `management.status`
 * (Release 171 chaos test).
 *
 * A status this build does not know is rejected, not guessed: the funding
 * state then reads as unknown, and an unknown state signs nothing.
 */
export const parseRainCardFunding = (value: unknown): Narrowed<RainCardFunding> => narrow(value, FUNDING)
