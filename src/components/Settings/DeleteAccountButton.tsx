'use client'

import { type FC, useState, useLayoutEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import PeanutMascot from '@/components/Global/PeanutMascot'
import type { MascotPose } from '@/components/Global/PeanutMascot/PeanutMascot.types'
import { useToast } from '@/components/0_Bruddle/Toast'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import ActionModal, { type ActionModalButtonProps, type ActionModalTertiaryCta } from '@/components/Global/ActionModal'
import { useAuth } from '@/context/authContext'
import { useWallet } from '@/hooks/wallet/useWallet'
import { useVerification } from '@/hooks/useVerification'
import { AccountHasBalanceError, usersApi } from '@/services/users'
import { wireErrorCode } from '@/services/api-error'
import { DELETION_BALANCE_DUST_UNITS } from '@/utils/balance.utils'

type ModalState = 'closed' | 'blocked' | 'confirm' | 'done'

type Step = {
    mascotPose: MascotPose
    mascotAlt: string
    title: string
    description: string
    ctas: ActionModalButtonProps[]
    tertiaryCta?: ActionModalTertiaryCta
}

const DeleteAccountButton: FC = () => {
    const t = useTranslations('settings.deleteAccount')
    const { logoutUser } = useAuth()
    const { identityVerified } = useVerification()
    const { spendableBalance, formattedSpendableBalance } = useWallet()
    const router = useRouter()
    const toast = useToast()
    const [modalState, setModalState] = useState<ModalState>('closed')
    const [isSubmitting, setIsSubmitting] = useState(false)
    // Amount to show on the blocked step. Null means "use the live wallet
    // figure" — it is only set when the server refused a request the client had
    // waved through (stale/unreadable local balance), and then the server's
    // number is the one that actually blocked the deletion.
    const [blockedAmount, setBlockedAmount] = useState<string | null>(null)

    // A deleted account can be restored for 30 days only (TASK-26084); after
    // that, funds left behind can never be reached again.
    // On a failed read behind a cached balance, formattedSpendableBalance is ''
    // so we fall through to the server's live balance gate instead of printing
    // an empty amount string.
    const hasFundsToMove =
        spendableBalance !== undefined &&
        formattedSpendableBalance !== '' &&
        spendableBalance >= DELETION_BALANCE_DUST_UNITS

    const block = (amount: string | null) => {
        setBlockedAmount(amount)
        setModalState('blocked')
        posthog.capture(ANALYTICS_EVENTS.DELETE_ACCOUNT_BLOCKED_BALANCE)
    }

    const open = () => {
        posthog.capture(ANALYTICS_EVENTS.DELETE_ACCOUNT_INITIATED)
        // A balance that hasn't loaded yet falls through to the confirm step —
        // the server runs the same gate and refuses on a live read.
        if (hasFundsToMove) block(null)
        else setModalState('confirm')
    }

    const close = () => {
        if (isSubmitting) return
        setModalState('closed')
    }

    const moveMoney = () => {
        setModalState('closed')
        router.push('/withdraw')
    }

    const confirmDelete = async () => {
        setIsSubmitting(true)
        posthog.capture(ANALYTICS_EVENTS.DELETE_ACCOUNT_CONFIRMED)
        try {
            await usersApi.requestDeletion()
            setModalState('done')
        } catch (error) {
            if (error instanceof AccountHasBalanceError) {
                block(error.balanceUsd)
            } else {
                posthog.capture(ANALYTICS_EVENTS.DELETE_ACCOUNT_FAILED)
                const code = wireErrorCode(error)
                toast.error(
                    code === 'DEPOSIT_IN_FLIGHT'
                        ? t('depositInFlight')
                        : code === 'DEPOSIT_ACCOUNTS_UNAVAILABLE'
                          ? t('depositAccountsUnavailable')
                          : t('error')
                )
            }
        } finally {
            setIsSubmitting(false)
        }
    }

    // After the user reads the notice, clear local session and redirect. A log-in
    // now finds a deleted account; within 30 days it offers the restore.
    const finish = () => {
        logoutUser({ skipBackendCall: true })
    }

    // Once submitting (or on the final notice) the modal can't be dismissed —
    // the user must complete the flow through the CTA.
    const lockModal = isSubmitting || modalState === 'done'

    // Keep the blocked message through dismissal. Showing the confirmation
    // during the exit would briefly offer deletion to someone with funds.
    const previousStep = useRef<Exclude<ModalState, 'closed'>>('confirm')
    useLayoutEffect(() => {
        if (modalState !== 'closed') previousStep.current = modalState
    }, [modalState])
    const steps: Record<Exclude<ModalState, 'closed'>, Step> = {
        blocked: {
            mascotPose: 'pointing',
            mascotAlt: t('pointingPeanutAlt'),
            title: t('blockedTitle'),
            description: t('blockedDescription', { amount: blockedAmount ?? formattedSpendableBalance }),
            ctas: [{ text: t('blockedCta'), variant: 'primary', shadowSize: '4', onClick: moveMoney }],
            tertiaryCta: { text: t('blockedCancelCta'), onClick: close },
        },
        confirm: {
            mascotPose: 'sad',
            mascotAlt: t('sadPeanutAlt'),
            title: t('confirmTitle'),
            // A verified ID stays with the partners after deletion, and users who delete to start over
            // often hit a duplicate refusal (China wave, Dec 2026: 116 stranded by duplicates).
            description: t(identityVerified ? 'confirmDescriptionVerified' : 'confirmDescription'),
            ctas: [
                {
                    text: t('confirmCta'),
                    variant: 'primary',
                    shadowSize: '4',
                    loading: isSubmitting,
                    disabled: isSubmitting || modalState !== 'confirm',
                    stationary: true,
                    onClick: confirmDelete,
                },
            ],
            tertiaryCta: { text: t('cancelCta'), disabled: isSubmitting, onClick: close },
        },
        done: {
            mascotPose: 'worried',
            mascotAlt: t('cryingPeanutAlt'),
            title: t('doneTitle'),
            description: t('doneDescription'),
            ctas: [{ text: t('doneCta'), variant: 'primary', shadowSize: '4', onClick: finish }],
        },
    }

    const step = steps[modalState === 'closed' ? previousStep.current : modalState]

    return (
        <>
            {/* design.md scopes red to the confirm modal's icon bubble only — no
                red Button/link variant exists, so this rides LinkButton's own
                neutral tokens (foreground-secondary → foreground-primary on hover). */}
            <LinkButton onClick={open} className="w-full justify-center">
                {t('button')}
            </LinkButton>

            <ActionModal
                visible={modalState !== 'closed'}
                onClose={close}
                preventClose={lockModal}
                hideModalCloseButton={lockModal}
                // Auto margins keep the top reachable when the warning is taller than the viewport.
                modalPanelClassName="my-auto"
                tone="peanut"
                icon={<PeanutMascot pose={step.mascotPose} alt={step.mascotAlt} className="h-full w-auto" />}
                iconContainerClassName="size-32 rounded-none bg-transparent"
                title={step.title}
                description={step.description}
                ctas={step.ctas}
                tertiaryCta={step.tertiaryCta}
            />
        </>
    )
}

export default DeleteAccountButton
