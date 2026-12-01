import { useState, useMemo, useCallback } from 'react'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import { KycStatusDrawer } from './KycStatusDrawer'
import { type HTMLAttributes } from 'react'
import { KYCStatusIcon } from './KYCStatusIcon'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useTranslations } from 'next-intl'
import { useKycControl } from '@/features/paperwork-verification/analytics'
import { profileIdentityRejection } from '@/utils/identity-rejection.utils'

// kyc history entry type + type guard — a marker the timeline injects so the
// identity-verification row renders inline. Status is read from
// useIdentityVerification() inside the component, so the entry carries no status.
export interface KycHistoryEntry {
    isKyc: true
    uuid: string
    timestamp: string
}

export const isKycStatusItem = (entry: object): entry is KycHistoryEntry => {
    return 'isKyc' in entry && entry.isKyc === true
}

// this component shows the current identity-verification status and opens a
// drawer with more details on click. Status is sourced from the provider-agnostic
// identityVerification read-model — no provider names, no props for status.
export const KycStatusItem = ({
    position = 'top',
    className,
}: {
    position?: CardPosition
    className?: HTMLAttributes<HTMLDivElement>['className']
}) => {
    const { track } = useKycControl('kyc-status', 'kyc_status')
    const t = useTranslations()
    const { identity, status, isTerminalFailure } = useIdentityVerification()
    const [isDrawerOpen, setIsDrawerOpen] = useState(false)
    // keep drawer component mounted when SDK flow is active (so SumsubKycModals persists
    // even after the drawer visually closes)
    const [keepDrawerMounted, setKeepDrawerMounted] = useState(false)

    const handleCloseDrawer = useCallback(() => {
        setIsDrawerOpen(false)
    }, [])

    // Align with GettingStartedChecklist & KycStatusDrawer on the same Home screen:
    // a FINAL action_required is not accepted (support-only), while a retryable failed check
    // is Action needed.
    const displayStatus =
        status === 'action_required' && isTerminalFailure
            ? 'failed'
            : status === 'failed' && identity.canRetry === true
              ? 'action_required'
              : status

    // the ID check's own lines (design.md, the id check); it has no pill, and no line while the state is unknown
    const subtitle = useMemo(() => {
        switch (displayStatus) {
            case 'processing':
                return t('home.gettingStarted.documentsInReview')
            case 'verified':
                return t('home.gettingStarted.verifyIdentityDone')
            case 'action_required':
                return t('kyc.actionNeeded')
            case 'failed':
                return t(
                    (profileIdentityRejection(identity).titleKey ?? 'home.verification.documentsRefusedTitle') as never
                )
            default:
                return undefined
        }
    }, [displayStatus, identity, t])

    // not_started ⇒ hide the card entirely.
    if (status === 'not_started') {
        return null
    }

    return (
        <>
            <ListItem
                position={position}
                onClick={() => {
                    track('kyc_status', 'open')
                    setIsDrawerOpen(true)
                }}
                className={className}
                leading={<KYCStatusIcon />}
                title={t('verification.screen.idCheckTitle')}
                body={subtitle}
            />

            {(isDrawerOpen || keepDrawerMounted) && (
                <KycStatusDrawer
                    isOpen={isDrawerOpen}
                    onClose={handleCloseDrawer}
                    onKeepMounted={setKeepDrawerMounted}
                />
            )}
        </>
    )
}
