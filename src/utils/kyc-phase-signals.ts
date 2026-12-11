import posthog from 'posthog-js'
import { confirmBridgeTos } from '@/app/actions/users'
import type { KYCRegionIntent } from '@/app/actions/types/sumsub.types'
import type { IframeCloseSource } from '@/components/Global/IframeWrapper'
import type { KycCompletionNotice } from '@/components/Kyc/KycVerificationInProgressModal'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { entryAction, reportEntry, UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { markSubmitted } from '@/hooks/useSubmissionWindow'
import type { IUserProfile } from '@/interfaces/interfaces'
import type { FeatureReportEntry, UserCapabilities } from '@/types/capabilities'
import { railJurisdictionForBank } from '@/utils/bridge.utils'

export type CapabilityActionScope = 'card' | 'local' | 'bank'

/**
 * Phase-transition signals for the preparing -> tos -> complete orchestrator,
 * read from the API's feature report entry for the account the flow opens:
 * an explicit `featureScope` (`card` | `local` | `bank`), else the target
 * country's, else the intent's (LATAM the local account, EU the euro one,
 * NA the dollar one), else the bank feature.
 */
export function deriveCapabilityPhaseSignals(
    capabilities: UserCapabilities | undefined,
    intent?: KYCRegionIntent,
    targetCountry?: string,
    featureScope?: CapabilityActionScope
) {
    const report = capabilities?.features ?? UNKNOWN_REPORT
    const nextActions = capabilities?.nextActions ?? []
    const country = featureScope
        ? undefined
        : (railJurisdictionForBank(targetCountry) ?? (intent === 'EU' ? 'EU' : intent === 'NA' ? 'US' : undefined))
    const entry =
        featureScope === 'card'
            ? report.card
            : featureScope === 'local'
              ? report.local
              : featureScope === 'bank'
                ? reportEntry(report, 'deposit', { channel: 'bank' })
                : country
                  ? reportEntry(report, 'deposit', { channel: 'bank', country })
                  : intent === 'LATAM'
                    ? report.local
                    : reportEntry(report, 'deposit', { channel: 'bank' })
    const entries = featureScope ? [entry] : [entry, report.bank, report.local, report.card]
    const noticeKind = (candidate: FeatureReportEntry): KycCompletionNotice['kind'] | null => {
        const action = entryAction(candidate, nextActions)
        if (
            candidate.state === 'setting_up' &&
            (action?.kind === 'wait' || candidate.reason === 'requirements_in_review')
        )
            return 'review'
        if (
            candidate.state === 'action_required' &&
            action &&
            !action.key.startsWith('supplement:') &&
            ['questions', 'sumsub', 'bridge-hosted', 'rain-hosted', 'provide-email'].includes(action.kind)
        )
            return 'action'
        return null
    }
    const kind = noticeKind(entry)
    const accounts =
        featureScope === 'card'
            ? []
            : country
              ? Object.entries({ ...report.bank.accounts, ...report.local.accounts }).filter(
                    ([, account]) => account === entry
                )
              : Object.entries(entry === report.local ? report.local.accounts : report.bank.accounts)
    const currencies = accounts.filter(([, account]) => noticeKind(account) === kind).map(([currency]) => currency)
    const completionNotice: KycCompletionNotice | null = kind ? { kind, currencies } : null
    return {
        needsTos: entryAction(entry, nextActions)?.kind === 'accept-tos',
        anyPending: entry.state === 'setting_up' || entry.state === 'pending',
        allBlocked: entry.state === 'refused',
        allSettled: entry.state === 'on',
        completionNotice,
        notOpened: entry.state === 'ready',
        supplementInReview: entry.reason === 'requirements_in_review',
        // A provider parked until a supplement collects what it needs (today Bridge's proof of address).
        supplementKey: entries.map((candidate) => candidate.action).find((key) => !!key?.startsWith('supplement:')),
    }
}

/**
 * Settles a Bridge ToS page that closed by itself: asks Bridge whether the
 * terms are signed, and when they are, records the acceptance and polls
 * fetchUser (max 3 x 2s) until the bank rails leave the ToS-required state.
 */
export async function resolveBridgeTosClose(
    fetchUser: () => Promise<IUserProfile | null>,
    source: Exclude<IframeCloseSource, 'manual'>,
    country?: string
): Promise<'accepted' | 'unconfirmed' | 'not-accepted' | 'failed'> {
    let confirmation = await confirmBridgeTos()
    if (!confirmation.data?.accepted) {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        confirmation = await confirmBridgeTos()
    }

    if (!confirmation.data?.accepted) return confirmation.error ? 'failed' : 'not-accepted'

    posthog.capture(ANALYTICS_EVENTS.KYC_TOS_ACCEPTED, { source })
    markSubmitted()

    for (let i = 0; i < 3; i++) {
        const updatedUser = await fetchUser()
        if (
            updatedUser?.capabilities &&
            !deriveCapabilityPhaseSignals(updatedUser.capabilities, undefined, country).needsTos
        )
            return 'accepted'
        if (i < 2) await new Promise((resolve) => setTimeout(resolve, 2000))
    }

    return 'unconfirmed'
}
