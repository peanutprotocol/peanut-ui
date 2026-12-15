'use client'

import { useCallback, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { isAddress, type Address } from 'viem'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import RhinoDepositView from '@/components/AddMoney/views/RhinoDeposit.view'
import { TRANSACTIONS } from '@/constants/query.consts'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN } from '@/constants/zerodev.consts'
import { formatGateUsd, gatePaymentLeft, type KycGate } from '@/features/paperwork-verification/kycGate'
import { usePaymentRecorder } from '@/features/payments/shared/hooks/usePaymentRecorder'
import { usePendingChargeSend } from '@/features/payments/shared/hooks/usePendingChargeSend'
import { chargeOrderState, type PendingChargeSend } from '@/features/payments/shared/utils/pending-charge-send'
import { useWallet } from '@/hooks/wallet/useWallet'
import { chargesApi } from '@/services/charges'
import { rhinoApi } from '@/services/rhino'
import type { RhinoChainType } from '@/services/services.types'
import { resolveSettledTxHash } from '@/utils/settled-tx-hash.utils'

const SETTLE_POLL_MS = 3_000
const holdKey = (chargeId: string) => `kyc-gate-paid:${chargeId}`
const readHold = (chargeId: string): boolean => {
    try {
        return typeof window !== 'undefined' && window.sessionStorage.getItem(holdKey(chargeId)) === '1'
    } catch {
        return false
    }
}
const writeHold = (chargeId: string, active: boolean) => {
    try {
        if (typeof window === 'undefined') return
        if (active) window.sessionStorage.setItem(holdKey(chargeId), '1')
        else window.sessionStorage.removeItem(holdKey(chargeId))
    } catch {
        // ignore storage quota / private mode
    }
}
const isConflictError = (err: unknown): boolean =>
    typeof err === 'object' && err !== null && 'status' in err && (err as { status?: unknown }).status === 409

/**
 * The payment arm's checkout: "Pay $10 to Peanut", two ways on one screen.
 * (a) External wallet/exchange: RhinoDepositView with EVM / Solana / Tron tabs, QR and copyable address for this
 *     user's charge.
 * (b) Peanut balance: one-tap bar when the spendable balance covers the amount, guarded by `usePendingChargeSend`
 *     so a recording timeout or delayed settlement NEVER invites a second $10 transfer. Both payment methods lock
 *     while a transfer or Rhino settlement is in flight, and short settlements show the partial-payment card
 *     instead of re-asking for the full $10.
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
    /** refreshes /users/me so the API confirms settlement and opens "Account unlocked" */
    onPaid: () => void
}) {
    const t = useTranslations('setupRedesign.kycGate.checkout')
    const queryClient = useQueryClient()
    const [chainType, setChainType] = useState<RhinoChainType>('EVM')
    const [isPayingBalance, setIsPayingBalance] = useState(false)
    const [isConfirming, setIsConfirming] = useState(() => readHold(chargeId))
    const [rhinoInFlight, setRhinoInFlight] = useState(false)
    const [payError, setPayError] = useState<string | null>(null)
    const { address, sendMoney } = useWallet()
    const { recordPayment } = usePaymentRecorder()
    const isShortSettled = gate.required && gate.paymentStatus === 'COMPLETED' && (gate.paidUsd ?? 0) > 0
    const isProcessingOnServer = gate.paymentStatus === 'PROCESSING'
    const remainingUsd = isShortSettled ? gatePaymentLeft(gate) : gate.requiredUsd
    const amount = formatGateUsd(remainingUsd)

    // Per-charge Rhino deposit address
    const {
        data: depositAddressData,
        isLoading: isDepositAddressLoading,
        isError: isAddressError,
        refetch: refetchAddress,
    } = useQuery({
        queryKey: ['rhino-deposit-address', chargeId, chainType],
        queryFn: () => rhinoApi.createRequestFulfilmentAddress(chainType, chargeId, address),
        staleTime: 1000 * 60 * 60 * 24,
    })

    const covered = !isShortSettled && spendableUsd !== undefined && spendableUsd >= remainingUsd

    // Always fetch fresh charge status on mount so reopen never acts on stale cached PENDING.
    const {
        data: charge,
        isLoading: isChargeLoading,
        isError: isChargeError,
        refetch: refetchCharge,
    } = useQuery({
        queryKey: ['kyc-gate-charge', chargeId],
        queryFn: () => chargesApi.get(chargeId),
        staleTime: 0,
        refetchOnMount: 'always',
    })

    const chargeIsProcessing = charge?.status === 'PROCESSING' || (charge?.status === 'COMPLETED' && !isShortSettled)

    const rawRecipient = charge?.requestLink?.recipientAddress
    const recipientAddress: Address | undefined = rawRecipient && isAddress(rawRecipient) ? rawRecipient : undefined

    const readOrder = useCallback(async ({ chargeId: id }: PendingChargeSend) => {
        const found = await chargesApi.get(id)
        return { state: chargeOrderState(found.status), show: () => {} }
    }, [])

    const recordFoundPayment = useCallback(
        async ({ chargeId: id }: PendingChargeSend, txHash: string) => {
            await recordPayment({
                chargeId: id,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: address as Address,
            })
            return () => {
                setIsConfirming(true)
                onPaid()
            }
        },
        [recordPayment, address, onPaid]
    )

    const noop = useCallback(() => {}, [])
    const handleRecoveryError = useCallback((err: { showError: boolean; errorMessage: string }) => {
        if (err.showError && err.errorMessage) setPayError(err.errorMessage)
    }, [])

    const pendingSend = usePendingChargeSend({
        intent: `kyc-gate:${chargeId}`,
        walletAddress: address && isAddress(address) ? address : undefined,
        readOrder,
        recordPayment: recordFoundPayment,
        canResume: true,
        setIsSuccess: (ok) => {
            if (ok) {
                setIsConfirming(true)
                onPaid()
            }
        },
        setIsPaymentStatusUnknown: (unknown) => {
            if (unknown) setIsConfirming(true)
        },
        setCurrentView: noop,
        setError: handleRecoveryError,
    })

    const isSettling =
        !isShortSettled &&
        (isPayingBalance ||
            isConfirming ||
            pendingSend.isPending ||
            isProcessingOnServer ||
            chargeIsProcessing ||
            rhinoInFlight)

    // Release confirming hold if /me returns a confirmed partial settlement so the short-deposit card shows.
    useEffect(() => {
        if (isShortSettled) {
            writeHold(chargeId, false)
            if (isConfirming) setIsConfirming(false)
        }
    }, [chargeId, isShortSettled, isConfirming])

    // Poll /users/me while waiting for backend charge settlement so we transition to "Account unlocked".
    useEffect(() => {
        if (!isSettling) return
        const timer = setInterval(() => {
            onPaid()
        }, SETTLE_POLL_MS)
        return () => clearInterval(timer)
    }, [isSettling, onPaid])

    const handlePayFromBalance = async () => {
        if (isSettling || isChargeLoading || !address || !isAddress(address) || !recipientAddress) return
        if (!pendingSend.claim()) return
        setIsPayingBalance(true)
        setPayError(null)
        try {
            pendingSend.begin(chargeId)
            const txResult = await sendMoney(recipientAddress, String(remainingUsd), {
                kind: 'REQUEST_PAY',
                chargeId,
                onBroadcast: pendingSend.onBroadcast,
            })
            writeHold(chargeId, true)
            const { hash, source } = resolveSettledTxHash(txResult, 'kyc-gate-payment')
            if (source !== 'userOpHash') pendingSend.markSent(hash)
            else pendingSend.markPostSend()

            await recordPayment({
                chargeId,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash: hash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: address,
            })
            pendingSend.clear()
            setIsConfirming(true)
            queryClient.invalidateQueries({ queryKey: ['kyc-gate-charge', chargeId] })
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            queryClient.invalidateQueries({ queryKey: ['balance'] })
            onPaid()
        } catch (err) {
            // 409 means the API already has a payment in flight or completed for this charge: hold & refresh.
            if (isConflictError(err)) {
                writeHold(chargeId, true)
                pendingSend.clear()
                setIsConfirming(true)
                onPaid()
                return
            }
            // After sendMoney may have broadcast/mined, never re-enable Pay: reconcile the same charge instead.
            if (pendingSend.mayHaveSent(err)) {
                writeHold(chargeId, true)
                setIsConfirming(true)
                await pendingSend.recover()
                return
            }
            pendingSend.clear()
            setPayError(t('payFailed'))
        } finally {
            pendingSend.release()
            setIsPayingBalance(false)
        }
    }

    const handleExternalPaid = () => {
        writeHold(chargeId, true)
        setIsConfirming(true)
        onPaid()
    }

    const handleRhinoStatusChange = useCallback(
        (status: string) => {
            // useCryptoDepositPolling maps Rhino `accepted` / `pending` to `loading` before settlement.
            const active =
                status === 'loading' ||
                status === 'accepted' ||
                status === 'pending' ||
                status === 'processing' ||
                status === 'completed'
            setRhinoInFlight(active)
            if (active) writeHold(chargeId, true)
        },
        [chargeId]
    )

    const shortDeposit = isShortSettled
        ? { received: String(gate.paidUsd ?? 0), asked: String(gate.requiredUsd) }
        : undefined

    return (
        // with the balance bar on screen the content ends above it
        <div
            className={covered && !isSettling ? 'flex min-h-[inherit] flex-col pb-24' : 'flex min-h-[inherit] flex-col'}
            data-testid="kyc-gate-checkout"
        >
            {isAddressError && !isSettling && (
                <div className="px-4 pt-4">
                    <Callout priority="error">
                        <div className="flex items-center justify-between gap-2">
                            <span>{t('loadFailed')}</span>
                            <Button variant="secondary" size="small" onClick={() => void refetchAddress()}>
                                {t('retry')}
                            </Button>
                        </div>
                    </Callout>
                </div>
            )}
            <RhinoDepositView
                chargeId={chargeId}
                headerTitle={t('title', { amount })}
                chainType={chainType}
                setChainType={setChainType}
                depositAddressData={depositAddressData}
                isDepositAddressDataLoading={isDepositAddressLoading}
                isConfirming={isSettling}
                shortDeposit={shortDeposit}
                onDone={isShortSettled ? onBack : undefined}
                onSuccess={handleExternalPaid}
                onStatusChange={handleRhinoStatusChange}
                onBack={onBack}
                showUserCard
                amount={remainingUsd}
                identifier={t('payee')}
                payeeTitle={t('payee')}
            />
            {(covered || isSettling) && (
                // the one-tap way (or confirming hold) stays on screen while the deposit details scroll under it
                <div
                    className="fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-xl flex-col gap-2 border-t border-border-default bg-background-page px-4 pt-4 pb-4"
                    style={{ paddingBottom: 'calc(var(--safe-bottom) + 1rem)' }}
                    data-testid={isSettling ? 'kyc-gate-confirming' : undefined}
                >
                    {isSettling ? (
                        <Button
                            variant="primary"
                            className="w-full"
                            loading
                            disabled
                            data-testid="kyc-gate-pay-balance"
                        >
                            {t('confirming')}
                        </Button>
                    ) : (
                        <>
                            {isChargeError && (
                                <div
                                    className="text-foreground-danger flex items-center justify-between gap-2 text-body-xs"
                                    role="alert"
                                >
                                    <span>{t('loadFailed')}</span>
                                    <button type="button" className="underline" onClick={() => void refetchCharge()}>
                                        {t('retry')}
                                    </button>
                                </div>
                            )}
                            {payError && (
                                <p className="text-foreground-danger text-center text-body-xs" role="alert">
                                    {payError}
                                </p>
                            )}
                            <Button
                                variant="primary"
                                className="w-full"
                                loading={isPayingBalance}
                                disabled={isSettling || !recipientAddress}
                                onClick={handlePayFromBalance}
                                data-testid="kyc-gate-pay-balance"
                            >
                                {t('fromBalance', { amount })}
                            </Button>
                            {spendableUsd !== undefined && (
                                <p className="text-center text-body-xs text-foreground-secondary">
                                    {t('balance', { balance: formatGateUsd(Math.floor(spendableUsd * 100) / 100) })}
                                </p>
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    )
}
