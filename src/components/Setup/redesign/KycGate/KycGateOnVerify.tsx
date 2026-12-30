'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { parseAsString, useQueryState } from 'nuqs'
import { formatUnits } from 'viem'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useAuth } from '@/context/authContext'
import { useModalsContextOptional } from '@/context/ModalsContext'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { gateUsdLeft, kycGateMode, usdLeft, type KycGate } from '@/features/paperwork-verification/kycGate'
import { useWallet } from '@/hooks/wallet/useWallet'
import { openUnlockPayment } from '@/services/unlock-payment'
import { clearConfetti } from '@/utils/confetti'
import { KycGateCardCheckout } from './KycGateCardCheckout'
import { KycGateCheckout } from './KycGateCheckout'
import { KycGateChoiceScreen } from './KycGateChoiceScreen'
import { KycGateIntro } from './KycGateIntro'
import { KycGateScreen } from './KycGateScreen'
import { useCryptoFromGate } from './useCryptoFromGate'

const DEPOSIT_UNLOCK_POLL_MS = 3_000
const DEPOSIT_UNLOCK_POLL_WINDOW_MS = 30_000

/**
 * The gate where the ID check starts (/verify): every start lands here while the gate applies. The deposit arm
 * opens the app's Add money drawer on crypto, sized from lifetime deposits (never spendable balance), and reads
 * the account again whenever balance rises or the drawer closes so the API decides if the gate is passed (including
 * tolerance). The payment arm opens its checkout. A person who chooses gets both on one screen. Neither arm is
 * skippable unless `allowSkip` is flipped on; the top-bar close returns to Home without starting verification.
 */
export function KycGateOnVerify({
    gate,
    onExit,
    allowSkip = false,
    initialCheckout = false,
}: {
    gate: KycGate
    onExit: () => void
    /** Not skippable by default; flip to true later to show "Not now". */
    allowSkip?: boolean
    /** open on the payment arm's checkout (the dev preview) */
    initialCheckout?: boolean
}) {
    const { fetchUser } = useAuth()
    const { availableSpendableBalance, isSpendableBalanceReady, isSpendableBalanceSettled } = useWallet()
    const spendableUsd =
        isSpendableBalanceReady && availableSpendableBalance !== undefined
            ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
            : undefined
    const { choice } = gate
    // a person who chooses can always still deposit
    const deposit = !!choice || kycGateMode(gate) === 'deposit'
    // Size the deposit drawer from lifetime deposits, not spendable balance: spending deposited funds must not
    // make the drawer ask for $10 again, and a P2P balance must not mask a missing deposit.
    const addMoney = useAddMoneyAction({
        place: 'kyc_gate',
        method: 'crypto',
        targetUsd: choice
            ? usdLeft(choice.deposit.requiredUsd, choice.deposit.depositedUsd)
            : deposit
              ? gateUsdLeft(gate)
              : gate.requiredUsd,
        spendableUsd: deposit ? 0 : spendableUsd,
        balanceSettled: deposit ? true : isSpendableBalanceSettled,
        step: 'kyc-gate',
        urlState: {},
    })
    // eslint-disable-next-line no-restricted-syntax -- checkout is a distinct step; push lets browser/Android back return to the splash instead of Home
    const [gateStep, setGateStep] = useQueryState('gate', parseAsString.withOptions({ history: 'push' }))
    const checkout = initialCheckout || gateStep === 'checkout'
    const payment = choice?.payment
    // money on its way holds the person on the checkout, which reads until it settles
    const confirming = payment?.status === 'confirming'
    const modals = useModalsContextOptional()
    const openPayment = useMutation({
        mutationFn: openUnlockPayment,
        onSuccess: () => {
            void setGateStep('checkout')
            // the account then names the charge, so leaving and coming back finds it
            void reread()
        },
        // the offer may have changed: read it again
        onError: () => void reread(),
    })
    const chargeId = choice ? (payment?.chargeId ?? openPayment.data?.chargeId) : gate.chargeId
    // a payment in review, or one no longer offered, has no checkout
    const showCheckout = choice ? confirming || (checkout && payment?.status === 'open') : checkout
    const [pollingUnlock, setPollingUnlock] = useState(false)
    // They tapped Pay by card on this visit. A direct link to ?gate=card must not open an order or share their details.
    const [cardChosen, setCardChosen] = useState(false)
    // One read at a time: fetchUser cancels the read before it, so on a slow line overlapping polls never finish.
    const reading = useRef<Promise<unknown> | null>(null)
    const reread = useCallback((): Promise<unknown> => {
        reading.current ??= Promise.resolve(fetchUser())
            .catch(() => null)
            .finally(() => {
                reading.current = null
            })
        return reading.current
    }, [fetchUser])
    // The API can stop offering the card while an order is open, so an offer or an order seen on this visit counts too.
    // Everyone else never had the card, and their crypto button asks nothing.
    const [cardSeen, setCardSeen] = useState(false)
    if (!cardSeen && (gate.cardOffered || gateStep === 'card')) setCardSeen(true)
    const [orderFailed, setOrderFailed] = useState(false)
    const crypto = useCryptoFromGate({
        step: gateStep,
        onGoOn: () => addMoney.openAddMoney(),
        // not `chosen`: the card screen looks the order up and opens none
        onShowOrder: () => void setGateStep('card'),
    })
    const leaveCard = (failed: boolean) => {
        setCardChosen(false)
        if (failed) setOrderFailed(true)
        // replaced, or the browser's back button would open the card again
        void setGateStep(null, { history: 'replace' })
    }

    // Clear any lingering onboarding celebration confetti when the gate opens so it never floats over checkout.
    useEffect(() => {
        clearConfetti()
    }, [])

    // Re-read /users/me and briefly poll (3s for 30s) when live spendable balance increases so Rhino webhook /
    // indexer booking lag unlocks the deposit arm without requiring a manual reload.
    const prevSpendable = useRef<number | undefined>(spendableUsd)
    useEffect(() => {
        if (!deposit || spendableUsd === undefined) return
        if (prevSpendable.current !== undefined && spendableUsd > prevSpendable.current) {
            void reread()
            setPollingUnlock(true)
        }
        prevSpendable.current = spendableUsd
    }, [deposit, spendableUsd, reread])

    // Also re-read /users/me when the Add money drawer closes (true -> false).
    const wasOpen = useRef(addMoney.isOpen)
    useEffect(() => {
        if (deposit && wasOpen.current && !addMoney.isOpen) {
            void reread()
        }
        wasOpen.current = addMoney.isOpen
    }, [deposit, addMoney.isOpen, reread])

    useEffect(() => {
        if (!deposit || !pollingUnlock || !gate.required) return
        const interval = setInterval(() => {
            void reread()
        }, DEPOSIT_UNLOCK_POLL_MS)
        const stop = setTimeout(() => setPollingUnlock(false), DEPOSIT_UNLOCK_POLL_WINDOW_MS)
        return () => {
            clearInterval(interval)
            clearTimeout(stop)
        }
    }, [deposit, pollingUnlock, gate.required, reread])

    if (showCheckout && chargeId)
        return (
            <KycGateCheckout
                gate={
                    payment
                        ? {
                              ...gate,
                              mode: 'payment',
                              requiredUsd: payment.requiredUsd,
                              paidUsd: payment.paidUsd,
                              paymentStatus: confirming ? 'PROCESSING' : undefined,
                          }
                        : gate
                }
                chargeId={chargeId}
                spendableUsd={spendableUsd}
                onBack={() => (confirming ? onExit() : void setGateStep(null))}
                onPaid={() => void reread()}
            />
        )
    // the card stays open while the API stops offering it: a payment under way still shows its result
    if (deposit && gateStep === 'card')
        return (
            <KycGateCardCheckout
                gate={gate}
                chosen={cardChosen}
                onBack={leaveCard}
                onUseCrypto={(failed) => {
                    leaveCard(failed)
                    addMoney.openAddMoney()
                }}
                onArriving={reread}
                onExit={onExit}
            />
        )
    return (
        <>
            <KycGateIntro onClose={onExit}>
                {choice ? (
                    <KycGateChoiceScreen
                        choice={choice}
                        opening={openPayment.isPending}
                        failed={openPayment.isError && payment?.status === 'open'}
                        onPay={() => openPayment.mutate()}
                        onDeposit={() => {
                            openPayment.reset()
                            addMoney.openAddMoney()
                        }}
                        onSupport={() => modals?.setIsSupportModalOpen(true)}
                    />
                ) : (
                    <KycGateScreen
                        gate={gate}
                        allowSkip={allowSkip}
                        onLater={onExit}
                        onPayByCard={() => {
                            setCardChosen(true)
                            void setGateStep('card')
                        }}
                        onContinue={() => {
                            if (!deposit) void setGateStep('checkout')
                            else if (cardSeen && !orderFailed) crypto.tap()
                            else addMoney.openAddMoney()
                        }}
                        continueWaits={crypto.waiting}
                        onSupport={crypto.unanswered ? () => modals?.setIsSupportModalOpen(true) : undefined}
                    />
                )}
            </KycGateIntro>
            {addMoney.drawer}
        </>
    )
}
