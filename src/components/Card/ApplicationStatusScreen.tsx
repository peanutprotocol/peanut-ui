'use client'
import type { FC } from 'react'
import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { useTranslations } from 'next-intl'
import NavHeader from '@/components/Global/NavHeader'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import Loading from '@/components/Global/Loading'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { DocumentRequestState } from '@/components/Kyc/DocumentRequestState'
import { CardTermsCard } from '@/components/Card/CardTermsCard'
import { useKycControl } from '@/features/paperwork-verification/analytics'
import type { IdCheckGate } from '@/features/verification/idCheckStage'
import type { CardHoldReason } from '@/services/rain'
import type { RainHostedRemediationKind } from '@/utils/bridge-tasks.utils'

export interface RainHostedStatus {
    kind: RainHostedRemediationKind
    onStart: () => void
    isStarting?: boolean
    isSettling?: boolean
    stillPendingAfterReturn?: boolean
}

type Variant =
    | 'pending'
    | 'creating-card'
    | 'pending-identity'
    | 'setup-hold'
    | 'manual-review'
    | 'requires-info'
    | 'requires-support'
    | 'rejected'
    | 'geo-blocked'

interface Props {
    variant: Variant
    /** Display-ready reason from the capabilities read-model
     *  (`rail.reason.userMessage`) — rendered above the generic body so the
     *  user sees what specifically is missing. Provider-neutral by contract.
     *  Fallback only: when `reasonCode` maps to catalog copy, that wins. */
    reasonMessage?: string
    /** Stable `rail.reason.code` — mapped onto localized identity.reasons.*
     *  copy; unknown codes fall back to `reasonMessage` prose. */
    reasonCode?: string
    onContactSupport?: () => void
    /** When the rail carries a self-serve proof-of-address action, this opens
     *  the Sumsub upload flow — rendered as the primary CTA so users fix it
     *  themselves instead of messaging support. */
    onUploadProofOfAddress?: () => void
    /** When the rail carries a `rain-hosted` action (proof of address, identity,
     *  additional information, or card terms), opens Rain's card-member portal
     *  and tracks the 60s return settle window. */
    rainHosted?: RainHostedStatus
    /** Selects the US vs international card terms documents on the Rain ToS prompt. */
    isUsCardResident?: boolean
    /** When the rail carries an identity restart or plan-refusal reupload,
     *  starts the identity check as the primary CTA. */
    onUploadIdentity?: () => void
    informationActions?: Array<{ key: string; kind: InformationKind; label: string; onClick: () => void }>
    /** Inline failure from starting the upload (a silent primary CTA on a
     *  stuck-application screen reads as broken). */
    uploadError?: string
    /** setup-hold: why the card gate holds the card. Unset from an API that does not say. */
    holdReason?: CardHoldReason
    /** setup-hold for an ID check restart: where the check stands and its start (`useIdCheckGate`), with the
     *  start's own wait and failure once tapped (a restart that fails opens nothing, so it must say so). */
    idCheck?: { gate: IdCheckGate | null; open: () => void; loading?: boolean; error?: string | null }
    onPrev?: () => void
}

// The rejected variant's `reasonMessage` (when known) renders above its body;
// the body itself stays reassuring — a declined card doesn't touch the rest of
// the account, so it points the user back to what still works. `geo-blocked`
// is terminal and regulatory (nothing support can do), so it carries the same
// reassurance and no support CTA.
const COPY_KEYS = {
    'creating-card': { title: 'status.creatingCardTitle', body: 'status.creatingCardBody' },
    pending: { title: 'status.pendingTitle', body: 'status.pendingBody' },
    'pending-identity': { title: 'status.pendingTitle', body: 'status.pendingIdentityBody' },
    // Work on the account holds the card and nothing re-applies by itself: no spinner, no promise.
    // A step or a wait has its own body; every other hold, and one from an API that gives no reason, is for support.
    'setup-hold': { title: 'status.setupHoldTitle', body: 'status.setupHoldSupportBody' },
    'manual-review': { title: 'status.manualReviewTitle', body: 'status.manualReviewBody' },
    'requires-info': { title: 'status.requiresInfoTitle', body: 'status.requiresInfoBody' },
    'requires-support': { title: 'status.requiresSupportTitle', body: 'status.requiresSupportBody' },
    rejected: { title: 'status.rejectedTitle', body: 'status.rejectedBody' },
    'geo-blocked': { title: 'status.geoBlockedTitle', body: 'status.geoBlockedBody' },
} as const satisfies Record<Variant, { title: string; body: string }>

/** A collected proof of address on its way to, or with, the card partner: nothing for the user to do. */
const AWAITING_DOCUMENT_REVIEW: ReadonlySet<string> = new Set([
    'proof_of_address_received',
    'proof_of_address_review',
    'identity_verification_received',
    'identity_verification_review',
])

export type InformationKind = 'taxId' | 'birthDate'
type SelfServeKind = RainHostedRemediationKind | InformationKind

interface SelfServeAction {
    kind: SelfServeKind
    label: string
    onClick: () => void
}

const SELF_SERVE_CONTROLS = {
    proofOfAddress: 'upload_proof_of_address',
    identity: 'upload_identity',
    additionalInfo: 'rain_hosted_additional_info',
    tos: 'rain_hosted_tos',
    taxId: 'tax_id',
    birthDate: 'birth_date',
} as const satisfies Record<SelfServeKind, string>

/** A self-serve step on the screen replaces the support line with what to do. */
const REQUIRES_INFO_BODY_KEYS = {
    proofOfAddress: 'status.requiresInfoProofOfAddressBody',
    identity: 'status.requiresInfoIdentityBody',
    additionalInfo: 'status.requiresInfoAdditionalInfoBody',
    tos: 'status.requiresInfoTosBody',
    taxId: 'status.requiresInfoTaxIdBody',
    birthDate: 'status.requiresInfoBirthDateBody',
} as const satisfies Record<SelfServeKind, string>

/** Variants where support is the only path forward — these render the CTA. */
const SUPPORT_VARIANTS: ReadonlySet<Variant> = new Set(['requires-info', 'requires-support', 'rejected'])

/**
 * The legal policy behind the geo block — §1 "Restricted Countries" lists the
 * issuance denylist. A LEGAL page on purpose: Rain's marketing-compliance
 * rules ban country names / eligibility framing in card-marketing surfaces
 * (help articles included), so this policy page is the one compliant place
 * the full list is published. Mirrors CardTermsScreen's absolute-URL pattern.
 */
const PROHIBITED_ACTIVITIES_POLICY_URL = 'https://peanut.me/en/card-prohibited-activities'

const ApplicationStatusScreen: FC<Props> = ({
    variant,
    reasonMessage,
    reasonCode,
    onContactSupport,
    onUploadProofOfAddress,
    rainHosted,
    isUsCardResident = false,
    onUploadIdentity,
    informationActions = [],
    uploadError,
    holdReason,
    idCheck,
    onPrev,
}) => {
    const isProviderRequest = variant === 'requires-info'
    const { track } = useKycControl(
        isProviderRequest ? 'provider-request' : 'card-status',
        isProviderRequest ? 'kyc_provider_request' : 'kyc_status'
    )
    const handleBack = onPrev
        ? () => {
              track('back', 'tap')
              onPrev()
          }
        : undefined
    const t = useTranslations('card')
    const tCommon = useTranslations('common')
    const tIdentity = useTranslations('identity')
    const tKyc = useTranslations('kyc')
    const tRoot = useTranslations()
    const copyKeys = COPY_KEYS[variant]
    const reasonKey = reasonCodeKey(reasonCode)
    const reasonText = reasonKey ? tIdentity(reasonKey) : reasonMessage
    // One fix at a time: if the rail ever carries several, the next shows once this one is done.
    let selfServeAction: SelfServeAction | undefined
    let hostedBusy = false
    let hostedNotice: { priority: 'info' | 'attention'; text: string; testId: string } | undefined
    if (SUPPORT_VARIANTS.has(variant)) {
        if (onUploadProofOfAddress) {
            selfServeAction = {
                kind: 'proofOfAddress',
                label: t('uploadProofOfAddress'),
                onClick: onUploadProofOfAddress,
            }
        } else if (rainHosted) {
            const hostedLabel =
                rainHosted.kind === 'proofOfAddress'
                    ? t('uploadProofOfAddress')
                    : rainHosted.kind === 'additionalInfo' || rainHosted.kind === 'tos'
                      ? tCommon('continue')
                      : t('uploadIdentityDocuments')
            selfServeAction = {
                kind: rainHosted.kind,
                label: hostedLabel,
                onClick: rainHosted.onStart,
            }
            hostedBusy = Boolean(rainHosted.isStarting || rainHosted.isSettling)
            if (rainHosted.isSettling) {
                hostedNotice = {
                    priority: 'info',
                    text: tKyc('hostedPrep.checking'),
                    testId: 'hosted-settling',
                }
            } else if (rainHosted.stillPendingAfterReturn) {
                hostedNotice = {
                    priority: 'attention',
                    text: t('status.hostedStillPending'),
                    testId: 'hosted-still-pending',
                }
            }
        } else if (onUploadIdentity) {
            selfServeAction = { kind: 'identity', label: t('uploadIdentityDocuments'), onClick: onUploadIdentity }
        } else if (variant === 'requires-info') {
            selfServeAction = informationActions[0]
        }
    }
    // An ID check restart holds the card: the start the Verification screen's ID check uses, while the check can
    // start or go on. Once it is sent the check is in review; while the identity still reads verified, support.
    const idCheckLabel =
        variant !== 'setup-hold' || holdReason !== 'identity-restart'
            ? null
            : idCheck?.gate === 'start'
              ? tRoot('home.gettingStarted.verifyIdentity')
              : idCheck?.gate === 'resume'
                ? tCommon('continue')
                : null
    // requires-info's default body points at support; the step on screen, or a wait, is the way forward instead
    const bodyKey =
        variant === 'setup-hold'
            ? idCheckLabel
                ? 'status.setupHoldIdCheckBody'
                : holdReason === 'in-review' || (holdReason === 'identity-restart' && idCheck?.gate === 'wait')
                  ? 'status.setupHoldReviewBody'
                  : copyKeys.body
            : variant !== 'requires-info'
              ? copyKeys.body
              : selfServeAction
                ? REQUIRES_INFO_BODY_KEYS[selfServeAction.kind]
                : reasonCode && AWAITING_DOCUMENT_REVIEW.has(reasonCode)
                  ? 'status.requiresInfoWaitBody'
                  : copyKeys.body
    // A document or hosted step Rain asks for gets the one provider-request look the Add money screens share.
    if (
        variant === 'requires-info' &&
        (selfServeAction?.kind === 'proofOfAddress' ||
            selfServeAction?.kind === 'identity' ||
            selfServeAction?.kind === 'additionalInfo' ||
            selfServeAction?.kind === 'tos')
    ) {
        const requestTitle =
            selfServeAction.kind === 'additionalInfo'
                ? t(copyKeys.title)
                : selfServeAction.kind === 'tos'
                  ? t('terms.title')
                  : undefined
        const requestIcon =
            selfServeAction.kind === 'proofOfAddress' || selfServeAction.kind === 'identity' ? 'upload-cloud' : null
        return (
            <PageStack>
                <NavHeader title={t('navAddCard')} onPrev={handleBack} />
                <PageStack.Center>
                    <DocumentRequestState
                        icon={selfServeAction.kind === 'tos' ? 'badge' : 'user-id'}
                        title={requestTitle}
                        reason={reasonText}
                        body={t(bodyKey)}
                        content={
                            selfServeAction.kind === 'tos' ? (
                                <CardTermsCard isUsResident={isUsCardResident} />
                            ) : undefined
                        }
                        ctaLabel={selfServeAction.label}
                        ctaIcon={requestIcon}
                        ctaLoading={hostedBusy}
                        notice={hostedNotice}
                        onCta={selfServeAction.onClick}
                        error={uploadError}
                        onContactSupport={onContactSupport}
                    />
                </PageStack.Center>
            </PageStack>
        )
    }
    if (variant === 'setup-hold') {
        const isReview = bodyKey === 'status.setupHoldReviewBody'
        return (
            <PageStack>
                <NavHeader title={t('navAddCard')} onPrev={handleBack} />
                <PageStack.Center>
                    <CenteredStatusCard
                        title={t(copyKeys.title)}
                        description={
                            <>
                                {reasonText && <p>{reasonText}</p>}
                                <p>{t(bodyKey)}</p>
                            </>
                        }
                        tone={idCheckLabel ? 'neutral' : isReview ? 'pending' : 'warning'}
                        mascot={false}
                    >
                        {idCheckLabel && idCheck && (
                            <Button
                                variant="primary"
                                className="w-full"
                                loading={idCheck.loading}
                                disabled={idCheck.loading}
                                onClick={() => {
                                    track('id_check', 'tap')
                                    idCheck.open()
                                }}
                            >
                                {idCheckLabel}
                            </Button>
                        )}
                        {/* a flow failure (design.md, error display) */}
                        {idCheckLabel && idCheck?.error && (
                            <Callout priority="error" className="w-full text-left">
                                {idCheck.error}
                            </Callout>
                        )}
                        {/* support is secondary only beside the ID check button (design.md: a lone button is primary) */}
                        {onContactSupport && (
                            <Button
                                variant={idCheckLabel ? 'secondary' : 'primary'}
                                className="w-full"
                                onClick={() => {
                                    track('support', 'tap')
                                    onContactSupport()
                                }}
                            >
                                {tCommon('contactSupport')}
                            </Button>
                        )}
                    </CenteredStatusCard>
                </PageStack.Center>
            </PageStack>
        )
    }
    return (
        <PageStack>
            <NavHeader title={t('navAddCard')} onPrev={handleBack} />
            {['pending', 'pending-identity', 'manual-review', 'creating-card'].includes(variant) ? (
                <div className="my-auto flex flex-col items-center gap-6 text-center">
                    {(variant === 'pending' || variant === 'pending-identity' || variant === 'creating-card') && (
                        <Loading />
                    )}
                    <div className="flex flex-col gap-3">
                        <h1 className="text-heading-s text-foreground-primary">{t(copyKeys.title)}</h1>
                        {reasonText && <p className="text-foreground-secondary">{reasonText}</p>}
                        <p className="text-foreground-secondary">{t(bodyKey)}</p>
                    </div>
                </div>
            ) : (
                <PageStack.Center>
                    <CenteredStatusCard
                        title={t(copyKeys.title)}
                        description={
                            <>
                                {reasonText && <p>{reasonText}</p>}
                                <p>{t(bodyKey)}</p>
                            </>
                        }
                        tone={variant === 'requires-info' ? 'warning' : 'error'}
                        pose={variant === 'geo-blocked' ? 'worried' : undefined}
                    >
                        {variant === 'geo-blocked' && (
                            <LinkButton
                                href={PROHIBITED_ACTIVITIES_POLICY_URL}
                                external
                                onClick={() => track('policy', 'tap')}
                            >
                                {t('status.geoBlockedPolicyLink')}
                            </LinkButton>
                        )}
                        {hostedNotice && (
                            <Callout
                                priority={hostedNotice.priority}
                                className="w-full text-left"
                                data-testid={hostedNotice.testId}
                            >
                                {hostedNotice.text}
                            </Callout>
                        )}
                        {selfServeAction && (
                            <Button
                                variant="primary"
                                className="w-full"
                                loading={hostedBusy}
                                disabled={hostedBusy}
                                onClick={() => {
                                    track(SELF_SERVE_CONTROLS[selfServeAction.kind], 'tap')
                                    selfServeAction.onClick()
                                }}
                            >
                                {selfServeAction.label}
                            </Button>
                        )}
                        {SUPPORT_VARIANTS.has(variant) && uploadError && (
                            <p role="alert" className="text-body-s text-foreground-error">
                                {uploadError}
                            </p>
                        )}
                        {SUPPORT_VARIANTS.has(variant) && onContactSupport && (
                            <LinkButton
                                onClick={() => {
                                    track('support', 'tap')
                                    onContactSupport()
                                }}
                            >
                                {tCommon('contactSupport')}
                            </LinkButton>
                        )}
                    </CenteredStatusCard>
                </PageStack.Center>
            )}
        </PageStack>
    )
}

export default ApplicationStatusScreen
