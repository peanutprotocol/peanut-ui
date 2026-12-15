'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import RhinoDepositView from '@/components/AddMoney/views/RhinoDeposit.view'
import { formatGateUsd, type KycGate } from '@/features/paperwork-verification/kycGate'
import { useWallet } from '@/hooks/wallet/useWallet'
import { rhinoApi } from '@/services/rhino'
import type { RhinoChainType } from '@/services/services.types'

/**
 * The payment arm's checkout (design only): "Pay $10 to Peanut", two ways on one screen. From another wallet or
 * an exchange it is the pay-a-request deposit view as it ships: network (EVM, Solana, Tron), a QR code and a
 * copyable address that belong to this one charge, so the money that arrives is booked as this payment. From the
 * Peanut balance it is one tap, offered only when the balance covers the amount.
 *
 * Not wired to money: the balance button only reports the tap. The real payment is the request flow's own
 * (charge payment from the balance, signed with the passkey); see the design note.
 */
export function KycGateCheckout({
    gate,
    chargeId,
    spendableUsd,
    onBack,
    onPaid,
}: {
    gate: KycGate
    /** the one charge the API made for this person, payable to Peanut's own account */
    chargeId: string
    /** the spendable balance in dollars; undefined while it loads */
    spendableUsd: number | undefined
    onBack: () => void
    /** the payment arrived, by either way */
    onPaid: () => void
}) {
    const t = useTranslations('setupRedesign.kycGate.checkout')
    const [chainType, setChainType] = useState<RhinoChainType>('EVM')
    const { address } = useWallet()
    const amount = formatGateUsd(gate.requiredUsd)
    // the address of this charge alone, per network family, as the request flow opens it
    const { data, isLoading } = useQuery({
        queryKey: ['rhino-deposit-address', chargeId, chainType],
        queryFn: () => rhinoApi.createRequestFulfilmentAddress(chainType, chargeId, address),
        staleTime: 1000 * 60 * 60 * 24,
    })
    const covered = spendableUsd !== undefined && spendableUsd >= gate.requiredUsd

    return (
        // with the balance bar on screen the content ends above it
        <div
            className={covered ? 'flex min-h-[inherit] flex-col pb-28' : 'flex min-h-[inherit] flex-col'}
            data-testid="kyc-gate-checkout"
        >
            <RhinoDepositView
                chargeId={chargeId}
                headerTitle={t('title', { amount })}
                chainType={chainType}
                setChainType={setChainType}
                depositAddressData={data}
                isDepositAddressDataLoading={isLoading}
                onSuccess={onPaid}
                onBack={onBack}
                showUserCard
                amount={gate.requiredUsd}
                identifier={t('payee')}
            />
            {covered && (
                // the one-tap way stays on screen while the deposit details scroll under it
                <div className="fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-xl flex-col gap-2 border-t border-border-default bg-background-page px-4 pt-4 pb-[calc(var(--safe-bottom)_+_0.75rem)]">
                    <Button variant="primary" className="w-full" onClick={onPaid} data-testid="kyc-gate-pay-balance">
                        {t('fromBalance', { amount })}
                    </Button>
                    <p className="text-center text-body-xs text-foreground-secondary">
                        {t('balance', { balance: formatGateUsd(Math.floor(spendableUsd * 100) / 100) })}
                    </p>
                </div>
            )}
        </div>
    )
}
