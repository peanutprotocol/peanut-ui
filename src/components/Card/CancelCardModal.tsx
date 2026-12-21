'use client'
import { type FC, useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import ActionModal from '@/components/Global/ActionModal'
import { Callout } from '@/components/0_Bruddle/Callout'
import SlideToConfirm from '@/components/0_Bruddle/SlideToConfirm'
import CardReturnNotice from '@/components/Card/CardReturnNotice'
import CardReturnWait from '@/components/Card/CardReturnWait'
import CardStopNotice from '@/components/Card/CardStopNotice'
import { cardReturnFacts, cardReturnUnits } from '@/components/Card/cardReturn.utils'
import { API_ERROR_CODES, wireErrorCode } from '@/services/api-error'
import { rainApi, type CardCollateralReturn, type CardFundingStop } from '@/services/rain'
import { RAIN_CARD_OVERVIEW_QUERY_KEY, useRainCardOverview } from '@/hooks/useRainCardOverview'
import { newStopAttemptId, type StopAttempt } from '@/hooks/useCardStopConfirmation'
import { useStopAttemptReporter } from '@/hooks/useStopAttemptReporter'
import { useCardWithdrawalProof } from '@/hooks/wallet/useCardWithdrawalProof'
import { useSignSpendBundle } from '@/hooks/wallet/useSignSpendBundle'
import { InsufficientSpendableError, SessionKeyGrantRequiredError } from '@/hooks/wallet/spendPreflight'
import { useWallet } from '@/hooks/wallet/useWallet'
import { rainCentsToUsdcUnits } from '@/utils/balance.utils'

type Phase = 'confirm' | 'canceling' | 'canceled'

interface Props {
    cardId: string
    isOpen: boolean
    onClose: () => void
    onStopAttempt?: (attempt: StopAttempt | null) => void
}

const CancelCardModal: FC<Props> = ({ cardId, isOpen, onClose, onStopAttempt }) => {
    const t = useTranslations('card')
    const tCommon = useTranslations('common')
    const tErrors = useTranslations('errors')
    const [phase, setPhase] = useState<Phase>('confirm')
    const [error, setError] = useState<string | null>(null)
    const [stop, setStop] = useState<
        { attemptId: string; stop?: CardFundingStop | null; collateralReturn?: CardCollateralReturn } | undefined
    >()
    // The backend refused the cancel until the card balance can move: which
    // refusal, and when the provider releases it (null: the backend gave no time).
    const [wait, setWait] = useState<{ kind: 'blocked' | 'remains'; retryAtMs: number | null } | null>(null)
    const [waitOver, setWaitOver] = useState(false)
    const endWait = useCallback(() => setWaitOver(true), [])
    // After a failed attempt the balance on screen can predate it: a partial
    // return, or the provider's release, changed what there is to sign for.
    const balanceIsStale = useRef(false)
    const queryClient = useQueryClient()
    const { overview, refetch: refetchOverview } = useRainCardOverview()
    const { address: smartWalletAddress } = useWallet()
    const { signSpend } = useSignSpendBundle()
    const withdrawalProof = useCardWithdrawalProof(cardId, smartWalletAddress)
    const beginStopReport = useStopAttemptReporter(smartWalletAddress, onStopAttempt)

    useEffect(() => {
        if (!isOpen) {
            // Reset so reopening after dismiss starts fresh. A wait for the card
            // balance stays: it belongs to the card, not to this visit.
            setPhase('confirm')
            setError(null)
            setStop(undefined)
        }
    }, [isOpen])

    // Invalidating the overview query *during* the cancel flow would unmount
    // YourCardScreen (the state machine flips away from 'active'), taking
    // this modal with it — user would never see "Card canceled" or what the
    // cancel left in the card. Defer the invalidation until the modal is
    // actually closed.
    const handleClose = () => {
        if (phase === 'canceled') {
            void queryClient.invalidateQueries({ queryKey: [RAIN_CARD_OVERVIEW_QUERY_KEY] })
        }
        onClose()
    }

    const runCancel = async () => {
        setPhase('canceling')
        setError(null)
        setWait(null)
        setWaitOver(false)
        const report = beginStopReport()
        try {
            let current = overview
            if (balanceIsStale.current) {
                // A failed read keeps the old figure in the cache. Signing for it
                // would ask the provider for money that already moved, so the
                // retry stops here until a read succeeds.
                const fresh = await refetchOverview()
                if (fresh.isError || !fresh.data) {
                    throw new Error(t('yourCard.moveBalanceUnavailable'))
                }
                current = fresh.data
                balanceIsStale.current = false
            }
            // An unloaded overview reads as zero spending power below, which
            // would skip the withdrawal and get the cancel rejected by the
            // backend ("Withdrawal signature required"). Fail closed instead.
            if (!current) {
                throw new Error(t('errors.cardDetailsLoading'))
            }
            // Cancel can be terminal on Rain's side (collateral contract may
            // become unreachable), so we MUST drain it BEFORE the cancel.
            // Backend enforces order — this just delivers the signed body.
            const spendingPowerUnits = rainCentsToUsdcUnits(current.balance?.spendingPower)
            // Never more than the card holds: refund credit is not signed for.
            const returnUnits = cardReturnUnits(current.balance)
            // A retry reuses the proof: signing again could be a second withdrawal.
            let verifiedWithdrawal = withdrawalProof.get()
            if (!verifiedWithdrawal && returnUnits > 0n) {
                if (!smartWalletAddress) {
                    throw new Error(t('errors.walletNotReady'))
                }
                // Force collateral-only routing — same pattern as LockCardModal.
                const artifact = await signSpend({
                    requiredUsdcAmount: returnUnits,
                    recipient: smartWalletAddress as `0x${string}`,
                    rainSpendingPower: spendingPowerUnits,
                    kind: 'CRYPTO_WITHDRAW',
                    forceStrategy: 'collateral-only',
                })
                if (artifact.strategy !== 'collateral-only') {
                    throw new Error(t('errors.unexpectedStrategy'))
                }
                verifiedWithdrawal = artifact.rainWithdrawal
                withdrawalProof.save(verifiedWithdrawal)
            }
            // No draft back-out on a cancelCard throw: execution-ambiguous —
            // the probe-verified TTL sweep owns cleanup (TASK-21815 review).
            const result = await rainApi.cancelCard(cardId, { verifiedWithdrawal })
            posthog.capture(ANALYTICS_EVENTS.CARD_CANCEL_CONFIRMED)
            withdrawalProof.clear()
            const attemptId = newStopAttemptId()
            const fundingStop = result?.fundingStop
            // The card page keeps this once the card screen is gone.
            if (fundingStop && fundingStop.state !== 'not_applicable') report({ attemptId, stop: fundingStop })
            setStop({ attemptId, stop: fundingStop, collateralReturn: result?.collateralReturn })
            setPhase('canceled')
        } catch (e) {
            balanceIsStale.current = true
            // A signature the backend used or can never verify is signed again on the next try.
            withdrawalProof.dropIfSpent(e)
            const code = wireErrorCode(e)
            // The cancel waits for the card balance. The card is unchanged.
            if (code === API_ERROR_CODES.CARD_RETURN_BLOCKED || code === API_ERROR_CODES.CARD_BALANCE_REMAINS) {
                const retryAfterSec = (e as { retryAfterSec?: unknown }).retryAfterSec
                setWait({
                    kind: code === API_ERROR_CODES.CARD_RETURN_BLOCKED ? 'blocked' : 'remains',
                    retryAtMs:
                        typeof retryAfterSec === 'number' && retryAfterSec > 0
                            ? Date.now() + retryAfterSec * 1000
                            : null,
                })
                posthog.capture(ANALYTICS_EVENTS.CARD_CANCEL_FAILED, { error_message: code })
                setPhase('confirm')
                return
            }
            let message = e instanceof Error ? e.message : t('cancel.failed')
            if (e instanceof InsufficientSpendableError) {
                message = t('errors.balanceReturnFailed')
            } else if (e instanceof SessionKeyGrantRequiredError) {
                message = t('errors.authorizationFailed')
            } else if (code === API_ERROR_CODES.CARD_BALANCE_UNREADABLE) {
                message = t('yourCard.moveBalanceUnavailable')
            } else if (code === API_ERROR_CODES.WITHDRAWAL_SIGNATURE_REJECTED) {
                message = tErrors('withdrawalSignatureRejected')
            }
            setError(message)
            posthog.capture(ANALYTICS_EVENTS.CARD_CANCEL_FAILED, { error_message: message })
            setPhase('confirm')
        }
    }

    const isConfirm = phase === 'confirm' || phase === 'canceling'
    // A wait with a known end holds the slide until that end.
    const mustWait = !!wait && wait.retryAtMs !== null && !waitOver
    // After the cancel: what stays in the card, and how far stopping wallet payments got.
    const hasNotices =
        !!cardReturnFacts('cancel', stop?.collateralReturn) || (!!stop?.stop && stop.stop.state !== 'not_applicable')

    return (
        <ActionModal
            visible={isOpen}
            onClose={handleClose}
            preventClose={phase === 'canceling'}
            hideModalCloseButton={phase === 'canceling'}
            // One bubble for the question and its result: a cancel is destructive
            // (design.md, icon bubble colour).
            tone="error"
            icon="alert"
            title={t(isConfirm ? 'cancel.title' : 'cancel.canceledTitle')}
            description={t(isConfirm ? 'cancel.body' : 'cancel.canceledBody')}
            content={
                isConfirm ? (
                    // visual-qa verdict: cancel keeps the slide friction — a
                    // terminal money action commits only at full travel.
                    <>
                        {error && <Callout priority="error">{error}</Callout>}
                        {wait && (
                            <CardReturnWait
                                key={wait.retryAtMs}
                                kind={wait.kind}
                                retryAtMs={wait.retryAtMs}
                                onOver={endWait}
                            />
                        )}
                        <SlideToConfirm
                            label={phase === 'canceling' ? t('cancel.canceling') : t('cancel.slideToCancel')}
                            onConfirm={runCancel}
                            disabled={phase === 'canceling' || mustWait}
                        />
                    </>
                ) : hasNotices ? (
                    // the modal stacks its body with no gap, and two notices must not touch
                    <div className="flex w-full flex-col gap-2">
                        <CardReturnNotice action="cancel" collateralReturn={stop?.collateralReturn} />
                        {stop && (
                            <CardStopNotice
                                key={stop.attemptId}
                                stop={stop.stop}
                                attemptId={stop.attemptId}
                                wallet={smartWalletAddress}
                            />
                        )}
                    </div>
                ) : undefined
            }
            // The card is canceled: the modal stays until the user has read it.
            ctas={isConfirm ? undefined : [{ text: tCommon('close'), variant: 'primary', onClick: handleClose }]}
            tertiaryCta={
                isConfirm
                    ? { text: t('cancel.keepCard'), onClick: handleClose, disabled: phase === 'canceling' }
                    : undefined
            }
        />
    )
}

export default CancelCardModal
