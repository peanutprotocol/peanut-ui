'use client'

import { useEffect, useState } from 'react'
import { formatUnits } from 'viem'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useAuth } from '@/context/authContext'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { kycGateMode, type KycGate } from '@/features/paperwork-verification/kycGate'
import { useWallet } from '@/hooks/wallet/useWallet'
import { KycGateCheckout } from './KycGateCheckout'
import { KycGateIntro } from './KycGateIntro'
import { KycGateScreen } from './KycGateScreen'

/**
 * The gate where the ID check starts (/verify): every start lands here while the gate applies. The deposit arm
 * opens the app's Add money drawer on crypto, in place (network, QR, address), and reads the account again once
 * the balance covers the amount. The payment arm opens its checkout. "Not now" goes back to where the person
 * came from. The API decides when the gate is passed: this only reads the account again.
 */
export function KycGateOnVerify({
    gate,
    onExit,
    initialCheckout = false,
}: {
    gate: KycGate
    onExit: () => void
    /** open on the payment arm's checkout (the dev preview) */
    initialCheckout?: boolean
}) {
    const { fetchUser } = useAuth()
    const { availableSpendableBalance, isSpendableBalanceReady, isSpendableBalanceSettled } = useWallet()
    const spendableUsd =
        isSpendableBalanceReady && availableSpendableBalance !== undefined
            ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
            : undefined
    const addMoney = useAddMoneyAction({
        place: 'kyc_gate',
        method: 'crypto',
        targetUsd: gate.requiredUsd,
        spendableUsd,
        balanceSettled: isSpendableBalanceSettled,
        step: 'kyc-gate',
        urlState: {},
    })
    const deposit = kycGateMode(gate) === 'deposit'
    const [checkout, setCheckout] = useState(initialCheckout)
    const reread = () => void Promise.resolve(fetchUser()).catch(() => null)
    // the deposit landed: the API decides if the gate is passed, so read the account again
    const covered = deposit && addMoney.gapUsd === 0 && isSpendableBalanceSettled
    useEffect(() => {
        if (covered) void Promise.resolve(fetchUser()).catch(() => null)
    }, [covered, fetchUser])

    if (checkout && gate.paymentChargeId)
        return (
            <KycGateCheckout
                gate={gate}
                chargeId={gate.paymentChargeId}
                spendableUsd={spendableUsd}
                onBack={() => setCheckout(false)}
                onPaid={reread}
            />
        )
    return (
        <>
            <KycGateIntro>
                <KycGateScreen
                    gate={gate}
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
