'use client'

import { useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { useModalsContextOptional } from '@/context/ModalsContext'
import { reasonCodeKey, refusalTitleKey } from '@/constants/capability-reason-labels.consts'
import { useKycControl } from '@/features/paperwork-verification/analytics'
import { ReplacementDocumentAction } from '@/features/paperwork-verification/ReplacementDocumentAction'
import { VerifyFooter, VerifyHeroLayout } from '@/features/paperwork-verification/components/VerifyLayout'
import { kycFeatureRefusalCopy } from '@/utils/kyc-feature-outcome.utils'
import { isBankWaitlist, isLocalResidenceRefusal } from '@/features/kyc-features/report'
import { noteRailUnavailableShown } from '@/features/stuck-detector/signalStore'
import type { RailOperation } from '@/types/capabilities'
import { useWorkingAddMoneyRoute } from './useWorkingAddMoneyRoute'

export function CurrencyRefusalScreen({
    currency,
    reason,
    message,
    operation,
    onBack,
}: {
    /** Absent when the refusal covers every bank account, not one currency. */
    currency?: string
    reason: string | undefined
    message?: string
    /** Only `'deposit'` refusals lead with an alternate add-money route; withdraw and other flows keep support. */
    operation?: RailOperation
    onBack: () => void
}) {
    const tDeposit = useTranslations('depositAccounts')
    const tIdentity = useTranslations('identity')
    const tKyc = useTranslations('kyc')
    const t = useTranslations('common')
    const tRoot = useTranslations()
    const workingRoute = useWorkingAddMoneyRoute({ excludeCurrency: currency })
    const activeWorkingRoute = operation === 'deposit' ? workingRoute : null
    const controls = useKycControl('feature-status', 'kyc_status')
    const modals = useModalsContextOptional()
    // the Peanut helper's checkpoint records that a bank rail was refused (S3)
    useEffect(() => noteRailUnavailableShown(), [])
    const reasonKey = reasonCodeKey(reason)
    const titleKey = refusalTitleKey(reason)
    // the Bridge waitlist refuses nothing: a wait with no error tone, and no support, which cannot lift it
    const waitlist = isBankWaitlist(reason)
    // A local refusal for the residence names the residence under a currency title: the Pix line
    // (`local_served_elsewhere`) answers a Brazil resident on the ARS page with Pix (TASK-24947).
    const description =
        currency && (reason === 'account_unavailable_in_residence' || isLocalResidenceRefusal(reason))
            ? tDeposit('list.residenceRestrictedBody', { currency })
            : currency && reason === 'bridge_region_unavailable'
              ? tDeposit('list.regionUnavailableBody', { currency })
              : reasonKey
                ? tIdentity(reasonKey)
                : (message ??
                  (currency && !reason
                      ? tDeposit('list.notOfferedBody', { currency })
                      : tKyc(kycFeatureRefusalCopy(reason), { feature: tKyc('documents.bank') })))
    return (
        <VerifyHeroLayout
            statusTone={waitlist ? 'warning' : 'error'}
            screenId="feature-status"
            pose={waitlist ? 'thinking' : 'sad'}
            onBack={onBack}
            title={
                titleKey
                    ? tDeposit(titleKey)
                    : currency
                      ? tDeposit('gate.blockedTitle', { currency })
                      : tDeposit('gate.blockedTitleAll')
            }
            description={description}
            footer={
                <VerifyFooter
                    actions={
                        reason === 'identity_document_insufficient' ? (
                            <ReplacementDocumentAction
                                onTap={(action) => controls.track(action, 'tap')}
                                returnToFeature
                            />
                        ) : activeWorkingRoute ? (
                            <Button
                                href={activeWorkingRoute.href}
                                className="w-full"
                                onClick={() => controls.track('other_ways', 'tap')}
                                data-testid="currency-refusal-working-route"
                            >
                                {tRoot('addMoney.workingRoute.primary', { kind: activeWorkingRoute.kind })}
                            </Button>
                        ) : waitlist ? (
                            <Button className="w-full" onClick={onBack}>
                                {t('gotIt')}
                            </Button>
                        ) : (
                            <Button
                                className="w-full"
                                onClick={() => {
                                    if (!modals) return onBack()
                                    controls.track('contact_support', 'tap')
                                    modals.setIsSupportModalOpen(true)
                                }}
                            >
                                {t(modals ? 'contactSupport' : 'gotIt')}
                            </Button>
                        )
                    }
                    secondary={
                        reason === 'identity_document_insufficient' || !activeWorkingRoute || waitlist ? undefined : (
                            <LinkButton
                                onClick={() => {
                                    if (!modals) return onBack()
                                    controls.track('contact_support', 'tap')
                                    modals.setIsSupportModalOpen(true)
                                }}
                            >
                                {t(modals ? 'contactSupport' : 'gotIt')}
                            </LinkButton>
                        )
                    }
                />
            }
        />
    )
}
