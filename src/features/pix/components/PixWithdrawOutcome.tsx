'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import PaymentProcessingScreen from '@/components/Global/PaymentProcessingScreen'
import { ProviderFinePrint } from '@/components/Provider/ProviderFinePrint'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import PaymentSuccessView from '@/features/payments/shared/components/PaymentSuccessView'
import { pixWithdrawOutcome, type PixWithdrawOutcomeKind } from '@/features/pix/pixFlow.utils'
import { usePixSendReward } from '@/features/pix/usePixSendReward'
import { usePointsCalculation } from '@/hooks/usePointsCalculation'
import { PointsAction } from '@/services/services.types'
import { depositMaybeSent } from '@/features/pix/pixWithdrawSent'
import { useModalsContext } from '@/context/ModalsContext'
import { useHistoryEntry } from '@/hooks/useHistoryEntry'
import { useReturnTo } from '@/hooks/useSafeBack'
import { pixApi, type PixWithdrawDisplay } from '@/services/pix'
import type { ProviderId } from '@/types/provider.types'
import { formatBankAmount } from '@/utils/currency'
import { formatPixKey } from '@/utils/pix-key-format.utils'
import { pixProviderId } from '@/utils/provider.utils'

/** How long the payout may stay open before the loader gives way, when no quote states an arrival time (a reload). */
const FALLBACK_ARRIVAL_SECONDS = 90
/** How often the screen reads a payout the provider has not paid, refunded or ended yet, within its arrival time. */
const OPEN_PAYOUT_POLL_MS = 3_000
const PAYOUT_OPEN: ReadonlySet<PixWithdrawOutcomeKind> = new Set(['on-its-way', 'unconfirmed'])

/**
 * The last step of a Pix withdrawal (`?intentId=`). The withdrawal's history
 * entry says whether the provider paid the Pix. `sent` is what this session signed;
 * after a reload it is null and the screen reads the amount from the entry.
 * A deposit this device may have sent counts as unconfirmed until the entry
 * says otherwise; one it never sent reads as not sent, with a way to start again.
 *
 * It ends like every other withdrawal (ruling 2026-11-12): the shared payment
 * loader while the provider pays, the shared success view once the Pix landed.
 * The loader lasts at most the quoted arrival time ("About 1 minute" on the
 * review); a payout still open after it reads as on its way, with Done. A
 * payout to another person's key (the quote's `ownAccount` false) reads as a
 * send to them, by the name the provider looked up (TASK-24947).
 */
export function PixWithdrawOutcome({
    title,
    intentId,
    providerId,
    sent,
    onStartAgain,
    onDone,
}: {
    title: string
    /** Null when the submit could not name the withdrawal: the screen then shows what was signed. */
    intentId: string | null
    /** The provider the route names now: only for a withdrawal this session signed, until its entry names its own. */
    providerId: ProviderId | null
    sent: { phase: 'funded' | 'unconfirmed'; display: PixWithdrawDisplay } | null
    /** Nothing left the wallet: a new withdrawal. */
    onStartAgain: () => void
    /** The user leaves the flow through this screen: the flow forgets its form. */
    onDone: () => void
}) {
    const t = useTranslations('pix.withdraw')
    const tCommon = useTranslations('common')
    const returnHome = useReturnTo('/home')
    const leaveToHome = () => {
        onDone()
        returnHome()
    }
    const { openSupportWithMessage } = useModalsContext()
    const phase = sent?.phase ?? (intentId && depositMaybeSent(intentId) ? 'unconfirmed' : 'unsigned')
    const arrivalMs = (sent?.display.arrivalEstimateSeconds ?? FALLBACK_ARRIVAL_SECONDS) * 1000
    // The open outcome whose arrival time has passed on this screen: one window for the loader and the reads
    const [arrivalPassedFor, setArrivalPassedFor] = useState<PixWithdrawOutcomeKind | null>(null)
    // Within the arrival time a payout still open is read every 3 s, not every 15 s, so the result shows soon
    // after the provider pays. After it the read is back at 15 s; a history push for the withdrawal still
    // refetches it at once (SocketQueryRefresh).
    const entry = useHistoryEntry(intentId, 'OFFRAMP', {
        pollMs: (read) => {
            const open = pixWithdrawOutcome(phase, read)
            return PAYOUT_OPEN.has(open) && arrivalPassedFor !== open ? OPEN_PAYOUT_POLL_MS : undefined
        },
    })
    // The provider that opened this withdrawal, from its entry: the route can name another one by now
    // (a gate or route change), and it decides only a new withdrawal. Null shows no provider row.
    const openedBy = pixProviderId(entry.data?.extraData?.provider) ?? (sent ? providerId : null)
    const outcome = pixWithdrawOutcome(phase, entry.data)
    const cancelledRef = useRef<string | null>(null)
    // Only cancel on explicit abandonment (Try again / Done) of an Avenia withdrawal still awaiting
    // signature: Manteca has no cancel route (409), already-ended rows need no cancel, and passive
    // unmount must not cancel a withdrawal being signed on another device or blocked-storage browser.
    const cancelIfUnsigned = useCallback(() => {
        if (
            outcome !== 'not-sent' ||
            openedBy !== 'avenia-br' ||
            entry.data?.extraData?.intentStatus !== 'AWAITING_USER_ACTION' ||
            !intentId ||
            depositMaybeSent(intentId) ||
            cancelledRef.current === intentId
        )
            return
        cancelledRef.current = intentId
        void pixApi.cancelWithdrawal(intentId, { keepalive: true }).catch(() => undefined)
    }, [entry.data?.extraData?.intentStatus, intentId, openedBy, outcome])
    const handleStartAgain = () => {
        cancelIfUnsigned()
        onStartAgain()
    }
    const handleLeaveToHome = () => {
        cancelIfUnsigned()
        leaveToHome()
    }

    const pastArrival = arrivalPassedFor === outcome
    useEffect(() => {
        if (!PAYOUT_OPEN.has(outcome)) return
        const timer = setTimeout(() => setArrivalPassedFor(outcome), arrivalMs)
        return () => clearTimeout(timer)
    }, [outcome, arrivalMs])

    // another person's key: a send to them, from the quote this session signed, else the entry
    const payout = entry.data?.extraData?.pixPayout
    const toOtherPerson = sent ? sent.display.ownAccount === false : payout?.ownAccount === false

    // A paid send to another person earns what Manteca's key send earned (ruling of 15 Nov): the QR
    // lane's points and, where a campaign grants it, the QR reward, shown as the QR success shows them.
    const paidSend = outcome === 'arrived' && toOtherPerson
    const { reward: sendReward, markClaimed: markSendRewardClaimed, selfPay } = usePixSendReward(intentId, paidSend)
    // points only once the read says the send was not to the user's own account (selfPay earns none)
    const showsSendPoints = paidSend && selfPay === false
    const sentUsd = sent?.display.withdrawUsd ?? entry.data?.amount
    const { pointsData } = usePointsCalculation(
        PointsAction.MANTECA_QR_PAYMENT,
        sentUsd,
        showsSendPoints,
        intentId ?? undefined
    )

    // the receipt behind "See receipt": the landed withdrawal's entry, mapped the way Activity maps it
    const receipt = useMemo(
        () => (outcome === 'arrived' && entry.data ? mapTransactionDataForDrawer(entry.data).transactionDetails : null),
        [outcome, entry.data]
    )

    if (!sent && entry.isLoading) return <Loading variant="mascot" />

    const amountBrl =
        sent?.display.amountBrl ?? (entry.data?.currency?.code === 'BRL' ? entry.data.currency.amount : undefined)

    if (outcome === 'on-its-way' && !pastArrival) {
        return (
            <PageStack>
                <NavHeader title={title} hideBackBtn />
                <PaymentProcessingScreen title={t('processingTitle')} />
            </PageStack>
        )
    }

    if (outcome === 'arrived') {
        const rawKey = sent?.display.pixKey ?? payout?.pixKey ?? entry.data?.recipientAccount?.identifier
        const pixKey = rawKey && formatPixKey(rawKey)
        const holder = sent?.display.holderName ?? payout?.holderName ?? entry.data?.recipientAccount?.fullName
        // after a reload the entry's payout names the bank; one opened before M3 names none, and the line carries the key alone
        const bank = sent?.display.bankName ?? payout?.bankName
        const amountUsd = sentUsd
        // The view is the page shell: it renders the header with its cancel (as the crypto withdrawal
        // mounts it), and both the cancel and Back to home leave to home, then `onDone`. A shell around
        // it would stack two min-h-inherit regions and push the card down (Chip, 37aafd073).
        return (
            <PaymentSuccessView
                type="SEND"
                headerTitle={title}
                isWithdrawFlow
                // a send to another person reads "Sent", to them by name
                isFromSendFlow={toOtherPerson}
                currencyAmount={amountBrl ? formatBankAmount(amountBrl, 'BRL') : undefined}
                secondaryAmount={amountUsd ? formatBankAmount(amountUsd, 'USD') : undefined}
                // the view prefixes it with "to" (payment.success.toPrefix), as for every withdrawal
                message={
                    toOtherPerson
                        ? (holder ?? pixKey)
                        : pixKey
                          ? bank
                              ? t('withdrawnTo', { key: pixKey, bank })
                              : t('withdrawnToKey', { key: pixKey })
                          : undefined
                }
                transactionDetails={receipt}
                providerId={openedBy ?? undefined}
                onComplete={onDone}
                points={showsSendPoints ? pointsData?.estimatedPoints : undefined}
                paidReward={paidSend ? sendReward : null}
                onRewardClaimed={markSendRewardClaimed}
            />
        )
    }

    const paid = sent?.display ?? payout
    const to = paid ? [paid.bankName, paid.holderName].filter(Boolean).join(' · ') : ''
    const failed = outcome === 'not-sent' || outcome === 'refunded' || outcome === 'stuck'
    const description = {
        'on-its-way': to ? t('sentTo', { destination: to }) : t('sent'),
        unconfirmed: t('unconfirmed'),
        refunded: t('refunded'),
        'not-sent': t('notSent'),
        stuck: t('stuck'),
    }[outcome]

    return (
        <PageStack>
            <NavHeader title={title} hideBackBtn />
            <PageStack.Center className="items-center text-center">
                {/* a funded withdrawal is a wait, not a success, until the provider's payout completes the entry */}
                <IconBubble icon={failed ? 'alert' : 'clock'} size="l" color={failed ? 'red' : 'yellow'} />
                <TitleBlock
                    align="center"
                    title={amountBrl ? formatBankAmount(amountBrl, 'BRL') : title}
                    description={description}
                />
                {/* "Done" is also the word for a completed transaction (pt "Concluído", zh "完成"): never on one that is not */}
                {outcome === 'stuck' ? (
                    <>
                        <Button
                            variant="primary"
                            className="w-full"
                            // names the withdrawal, so support finds it without asking
                            onClick={() =>
                                openSupportWithMessage(
                                    amountBrl
                                        ? t('stuckSupportMessage', {
                                              amount: formatBankAmount(amountBrl, 'BRL'),
                                              id: intentId ?? '',
                                          })
                                        : t('stuckSupportMessageNoAmount', { id: intentId ?? '' })
                                )
                            }
                        >
                            {tCommon('contactSupport')}
                        </Button>
                        <LinkButton onClick={leaveToHome}>{tCommon('gotIt')}</LinkButton>
                    </>
                ) : outcome === 'not-sent' ? (
                    <>
                        <Button variant="primary" className="w-full" onClick={handleStartAgain}>
                            {tCommon('tryAgain')}
                        </Button>
                        <LinkButton onClick={handleLeaveToHome}>{tCommon('gotIt')}</LinkButton>
                    </>
                ) : (
                    <Button variant="primary" className="w-full" onClick={leaveToHome}>
                        {tCommon(outcome === 'unconfirmed' ? 'gotIt' : 'done')}
                    </Button>
                )}
                {openedBy && <ProviderFinePrint providerId={openedBy} />}
            </PageStack.Center>
        </PageStack>
    )
}
