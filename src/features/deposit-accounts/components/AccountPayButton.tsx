'use client'

import { useTranslations } from 'next-intl'
import { formatUnits } from 'viem'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { PayFromBalance } from '@/features/payments/shared/components/PayFromBalance'
import { useWallet } from '@/hooks/wallet/useWallet'
import { formatBankAmount } from '@/utils/currency'
import type { DepositCorridor } from '../types'

/** Pays for an account from the balance, or adds the money that is missing first. */
export function AccountPayButton({
    corridor,
    amountUsd,
    busy = false,
    blocked = false,
    error = null,
    onPay,
}: {
    corridor: DepositCorridor
    amountUsd: number
    busy?: boolean
    blocked?: boolean
    error?: string | null
    onPay: () => void
}) {
    const tCheckout = useTranslations('setupRedesign.kycGate.checkout')
    const tAdd = useTranslations('addMoney')
    const tCard = useTranslations('card.addMoney')
    const { availableSpendableBalance, isSpendableBalanceReady, isSpendableBalanceSettled } = useWallet()
    const spendableUsd =
        isSpendableBalanceReady && availableSpendableBalance !== undefined
            ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
            : undefined
    const short = spendableUsd !== undefined && spendableUsd < amountUsd
    const { bankSent, gapUsd, openAddMoney, drawer } = useAddMoneyAction({
        place: 'bank_account',
        targetUsd: amountUsd,
        spendableUsd,
        balanceSettled: isSpendableBalanceSettled,
        step: `bank-account:${corridor}`,
        urlState: {},
    })

    return (
        <>
            {short && bankSent && (
                <Callout priority="info">
                    {bankSent.usd
                        ? tCard('bankSentPending', { amount: formatBankAmount(bankSent.usd, 'USD') })
                        : tCard('bankSentPendingNoAmount')}
                </Callout>
            )}
            {short && !bankSent ? (
                <Button
                    variant="primary"
                    className="w-full"
                    icon="arrow-down"
                    onClick={openAddMoney}
                    data-testid="account-payment-add-money"
                >
                    {gapUsd ? tAdd('addAmount', { amount: formatBankAmount(gapUsd, 'USD') }) : tAdd('title')}
                </Button>
            ) : (
                <PayFromBalance
                    label={tCheckout('fromBalance', { amount: formatBankAmount(amountUsd, 'USD') })}
                    spendableUsd={spendableUsd}
                    error={error}
                    loading={busy || spendableUsd === undefined}
                    disabled={busy || blocked || short || spendableUsd === undefined}
                    onPay={onPay}
                    testId="account-payment-pay"
                />
            )}
            {short && bankSent && (
                <div className="mt-2 flex justify-center">
                    <LinkButton onClick={openAddMoney}>{tAdd('anotherWay')}</LinkButton>
                </div>
            )}
            {drawer}
        </>
    )
}
