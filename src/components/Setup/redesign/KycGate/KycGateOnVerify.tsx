'use client'

import { useEffect, useRef, useState } from 'react'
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
import { KycGateCheckout } from './KycGateCheckout'
import { KycGateChoiceScreen } from './KycGateChoiceScreen'
import { KycGateIntro } from './KycGateIntro'
import { KycGateScreen } from './KycGateScreen'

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
            reread()
        },
        // the offer may have changed: read it again
        onError: () => reread(),
    })
    const chargeId = choice ? (payment?.chargeId ?? openPayment.data?.chargeId) : gate.chargeId
    // a payment in review, or one no longer offered, has no checkout
    const showCheckout = choice ? confirming || (checkout && payment?.status === 'open') : checkout
    const [pollingUnlock, setPollingUnlock] = useState(false)
    const reread = () => void Promise.resolve(fetchUser()).catch(() => null)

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
            void Promise.resolve(fetchUser()).catch(() => null)
            setPollingUnlock(true)
        }
        prevSpendable.current = spendableUsd
    }, [deposit, spendableUsd, fetchUser])

    // Also re-read /users/me when the Add money drawer closes (true -> false).
    const wasOpen = useRef(addMoney.isOpen)
    useEffect(() => {
        if (deposit && wasOpen.current && !addMoney.isOpen) {
            void Promise.resolve(fetchUser()).catch(() => null)
        }
        wasOpen.current = addMoney.isOpen
    }, [deposit, addMoney.isOpen, fetchUser])

    useEffect(() => {
        if (!deposit || !pollingUnlock || !gate.required) return
        const interval = setInterval(() => {
            void Promise.resolve(fetchUser()).catch(() => null)
        }, DEPOSIT_UNLOCK_POLL_MS)
        const stop = setTimeout(() => setPollingUnlock(false), DEPOSIT_UNLOCK_POLL_WINDOW_MS)
        return () => {
            clearInterval(interval)
            clearTimeout(stop)
        }
    }, [deposit, pollingUnlock, gate.required, fetchUser])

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
                onPaid={reread}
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
                        onContinue={() => {
                            if (deposit) addMoney.openAddMoney()
                            else void setGateStep('checkout')
                        }}
                    />
                )}
            </KycGateIntro>
            {addMoney.drawer}
        </>
    )
}
