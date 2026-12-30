import type { TRequestChargeResponse } from '@/services/services.types'

/** A payment this far under the price still counts as paid in full, as on the API. */
const TOLERANCE_USD = 0.25

/** How much of a charge payable to Peanut has arrived, read from the charge itself. */
export function chargeProgress(charge: TRequestChargeResponse | undefined, fallbackObligationUsd: number) {
    const parsedObligation = charge?.tokenAmount != null ? Number(charge.tokenAmount) : NaN
    const obligationUsd =
        Number.isFinite(parsedObligation) && parsedObligation > 0 ? parsedObligation : fallbackObligationUsd
    const status = charge?.status
    const parsedSettled =
        (status === 'COMPLETED' || status === 'PROCESSING') && charge?.settledAmount != null
            ? Number(charge.settledAmount)
            : 0
    const settledUsd =
        Number.isFinite(parsedSettled) && parsedSettled > 0
            ? Math.floor(Math.round(parsedSettled * 1e6) / 1e4) / 100
            : 0
    const threshold = Math.max(0, Math.round((obligationUsd - TOLERANCE_USD) * 100) / 100)
    const isFullyPaid = status === 'COMPLETED' && settledUsd >= threshold
    const isShortSettled = status === 'COMPLETED' && settledUsd > 0 && !isFullyPaid
    const outstandingUsd = isFullyPaid ? 0 : Math.max(0, Math.round((obligationUsd - settledUsd) * 100) / 100)
    const isProcessing = status === 'PROCESSING'
    const isTerminalUnpayable = status === 'CANCELLED' || status === 'FAILED'
    return {
        status,
        obligationUsd,
        settledUsd,
        outstandingUsd,
        isFullyPaid,
        isShortSettled,
        isProcessing,
        isTerminalUnpayable,
    }
}
