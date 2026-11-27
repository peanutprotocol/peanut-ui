import type { FeatureReport } from '@/types/capabilities'

/**
 * The "Verified" check mark beside the user's own name (spec section 3, rule 7): on when one
 * provider account works or the card is available. Passing the ID check alone does not turn it on,
 * and QR payments do not count: every verified user can pay a QR with no account of their own.
 */
export function isProviderVerified(report: FeatureReport | undefined): boolean {
    if (!report) return false
    // the feature itself too: a bank account the report lists by no currency (COP) still turns it on
    const accounts = [
        report.bank,
        report.local,
        ...Object.values(report.bank.accounts),
        ...Object.values(report.local.accounts),
    ]
    return report.card.state === 'on' || accounts.some((account) => account.state === 'on')
}
