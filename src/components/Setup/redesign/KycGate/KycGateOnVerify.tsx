'use client'

import { useEffect, useRef, useState } from 'react'
import { formatUnits } from 'viem'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useAuth } from '@/context/authContext'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { gateUsdLeft, kycGateMode, type KycGate } from '@/features/paperwork-verification/kycGate'
import { useWallet } from '@/hooks/wallet/useWallet'
import { KycGateCheckout } from './KycGateCheckout'
import { KycGateIntro } from './KycGateIntro'
import { KycGateScreen } from './KycGateScreen'

/**
 * The gate where the ID check starts (/verify): every start lands here while the gate applies. The deposit arm
 * opens the app's Add money drawer on crypto, sized from lifetime deposits (never spendable balance), and reads
 * the account again whenever balance or drawer state advances so the API decides if the gate is passed (including
 * tolerance). The payment arm opens its checkout. Neither arm is skippable unless `allowSkip` is flipped on;
 * the top-bar close returns to Home without starting verification.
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
    const deposit = kycGateMode(gate) === 'deposit'
    // Size the deposit drawer from lifetime deposits, not spendable balance: spending deposited funds must not
    // make the drawer ask for $10 again, and a P2P balance must not mask a missing deposit.
    const addMoney = useAddMoneyAction({
        place: 'kyc_gate',
        method: 'crypto',
        targetUsd: deposit ? gateUsdLeft(gate) : gate.requiredUsd,
        spendableUsd: deposit ? 0 : spendableUsd,
        balanceSettled: deposit ? true : isSpendableBalanceSettled,
        step: 'kyc-gate',
        urlState: {},
    })
    const [checkout, setCheckout] = useState(initialCheckout)
    const reread = () => void Promise.resolve(fetchUser()).catch(() => null)

    // Re-read /users/me whenever live spendable balance increases (so deposits within tolerance like $9.75
    // unlock immediately once the API books them) or when returning from the Add money drawer.
    const prevSpendable = useRef<number | undefined>(spendableUsd)
    useEffect(() => {
        if (!deposit || spendableUsd === undefined) return
        if (prevSpendable.current !== undefined && spendableUsd > prevSpendable.current) {
            void Promise.resolve(fetchUser()).catch(() => null)
        }
        prevSpendable.current = spendableUsd
    }, [deposit, spendableUsd, fetchUser])

    if (checkout && gate.chargeId)
        return (
            <KycGateCheckout
                gate={gate}
                chargeId={gate.chargeId}
                spendableUsd={spendableUsd}
                onBack={() => setCheckout(false)}
                onPaid={reread}
            />
        )
    return (
        <>
            <KycGateIntro onClose={onExit}>
                <KycGateScreen
                    gate={gate}
                    allowSkip={allowSkip}
                    onLater={onExit}
                    onContinue={() => {
                        if (deposit) addMoney.openAddMoney()
                        else setCheckout(true)
                    }}
                />
            </KycGateIntro>
            {addMoney.drawer}
        </>
    )
}
