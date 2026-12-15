'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { isAddress, type Address } from 'viem'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import NavHeader from '@/components/Global/NavHeader'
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
type GatePaymentHold = { paidUsdAtSend: number; txHash?: string }

const holdKey = (chargeId: string) => `kyc-gate-paid:${chargeId}`
const readHold = (chargeId: string): GatePaymentHold | null => {
    try {
        if (typeof window === 'undefined') return null
        const raw = window.sessionStorage.getItem(holdKey(chargeId))
        if (!raw) return null
        if (raw === '1') return { paidUsdAtSend: 0 }
        const parsed = JSON.parse(raw) as Partial<GatePaymentHold>
        return typeof parsed.paidUsdAtSend === 'number'
            ? { paidUsdAtSend: parsed.paidUsdAtSend, txHash: parsed.txHash }
            : null
    } catch {
        return null
    }
}
const writeHold = (chargeId: string, hold: GatePaymentHold | null) => {
    try {
        if (typeof window === 'undefined') return
        if (hold) window.sessionStorage.setItem(holdKey(chargeId), JSON.stringify(hold))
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
 * (b) Peanut balance: one-tap bar when the spendable balance covers the remaining amount, guarded by a fresh
 *     charge fetch on every mount and `usePendingChargeSend` + durable per-charge hold so a recording timeout,
 *     cached reopen, or top-up in flight never invites a duplicate transfer.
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
    const mountStartedAt = useRef(Date.now())
    const [chainType, setChainType] = useState<RhinoChainType>('EVM')
    const [isPayingBalance, setIsPayingBalance] = useState(false)
    const [hold, setHold] = useState<GatePaymentHold | null>(() => readHold(chargeId))
    const [rhinoInFlight, setRhinoInFlight] = useState(false)
    const [payError, setPayError] = useState<string | null>(null)
    const { address, sendMoney } = useWallet()
    const { recordPayment } = usePaymentRecorder()

    const currentPaidUsd = gate.paidUsd ?? 0
    const isShortSettled = gate.required && gate.paymentStatus === 'COMPLETED' && currentPaidUsd > 0
    const isProcessingOnServer = gate.paymentStatus === 'PROCESSING'
    const remainingUsd = isShortSettled ? gatePaymentLeft(gate) : gate.requiredUsd
    const amount = formatGateUsd(remainingUsd)

    const persistHold = useCallback(
        (next: GatePaymentHold | null) => {
            writeHold(chargeId, next)
            setHold(next)
        },
        [chargeId]
    )

    // Always fetch fresh charge status on mount so reopen never acts on stale cached PENDING.
    const {
        data: charge,
        dataUpdatedAt: chargeUpdatedAt,
        isFetching: isChargeFetching,
        isError: isChargeError,
        refetch: refetchCharge,
    } = useQuery({
        queryKey: ['kyc-gate-charge', chargeId],
        queryFn: () => chargesApi.get(chargeId),
        staleTime: 0,
        refetchOnMount: 'always',
    })

    const hasFreshCharge = chargeUpdatedAt >= mountStartedAt.current && !isChargeFetching && !isChargeError && !!charge
    const isTerminalUnpayable =
        gate.paymentStatus === 'CANCELLED' ||
        gate.paymentStatus === 'FAILED' ||
        charge?.status === 'CANCELLED' ||
        charge?.status === 'FAILED'

    // Per-charge Rhino deposit address (skipped when charge is terminal unpayable).
    const {
        data: depositAddressData,
        isLoading: isDepositAddressLoading,
        isError: isAddressError,
        refetch: refetchAddress,
    } = useQuery({
        queryKey: ['rhino-deposit-address', chargeId, chainType],
        queryFn: () => rhinoApi.createRequestFulfilmentAddress(chainType, chargeId, address),
        enabled: !isTerminalUnpayable,
        staleTime: 1000 * 60 * 60 * 24,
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
                persistHold({ paidUsdAtSend: currentPaidUsd, txHash })
                onPaid()
            }
        },
        [recordPayment, address, currentPaidUsd, persistHold, onPaid]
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
        canResume: !isTerminalUnpayable,
        setIsSuccess: (ok) => {
            if (ok) {
                persistHold({ paidUsdAtSend: currentPaidUsd })
                onPaid()
            }
        },
        setIsPaymentStatusUnknown: (unknown) => {
            if (unknown) persistHold({ paidUsdAtSend: currentPaidUsd })
        },
        setCurrentView: noop,
        setError: handleRecoveryError,
    })

    // Release a hold on a short-settled charge ONLY after server paidUsd actually rises past paidUsdAtSend
    // (a top-up started at paidUsd=9.5 stays held and polling until paidUsd rises or the gate unlocks).
    const holdSupersededByNewShort = hold !== null && isShortSettled && currentPaidUsd > hold.paidUsdAtSend
    useEffect(() => {
        if (holdSupersededByNewShort) persistHold(null)
    }, [holdSupersededByNewShort, persistHold])

    const activeHold = hold !== null && !holdSupersededByNewShort
    const isSettling =
        !isTerminalUnpayable &&
        (isPayingBalance ||
            activeHold ||
            pendingSend.isPending ||
            isProcessingOnServer ||
            chargeIsProcessing ||
            rhinoInFlight)

    const covered = !isTerminalUnpayable && spendableUsd !== undefined && spendableUsd >= remainingUsd

    // Poll /users/me while waiting for backend settlement so we transition to "Account unlocked" (or updated paidUsd).
    useEffect(() => {
        if (!isSettling) return
        const timer = setInterval(() => {
            onPaid()
        }, SETTLE_POLL_MS)
        return () => clearInterval(timer)
    }, [isSettling, onPaid])

    const handlePayFromBalance = async () => {
        if (
            isSettling ||
            isTerminalUnpayable ||
            !hasFreshCharge ||
            !address ||
            !isAddress(address) ||
            !recipientAddress
        )
            return
        if (!pendingSend.claim()) return
        const paidAtStart = currentPaidUsd
        setIsPayingBalance(true)
        setPayError(null)
        try {
            pendingSend.begin(chargeId)
            const txResult = await sendMoney(recipientAddress, String(remainingUsd), {
                kind: 'REQUEST_PAY',
                chargeId,
                onBroadcast: pendingSend.onBroadcast,
            })
            const { hash, source } = resolveSettledTxHash(txResult, 'kyc-gate-payment')
            persistHold({ paidUsdAtSend: paidAtStart, txHash: hash })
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
            queryClient.invalidateQueries({ queryKey: ['kyc-gate-charge', chargeId] })
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            queryClient.invalidateQueries({ queryKey: ['balance'] })
            onPaid()
        } catch (err) {
            // 409 means the API already has a payment in flight or completed for this charge: hold & refresh.
            if (isConflictError(err)) {
                persistHold({ paidUsdAtSend: paidAtStart })
                pendingSend.clear()
                onPaid()
                return
            }
            // After sendMoney may have broadcast/mined, never re-enable Pay: reconcile the same charge instead.
            if (pendingSend.mayHaveSent(err)) {
                persistHold({ paidUsdAtSend: paidAtStart })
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
        persistHold({ paidUsdAtSend: currentPaidUsd })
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
            if (active) persistHold({ paidUsdAtSend: currentPaidUsd })
        },
        [currentPaidUsd, persistHold]
    )

    if (isTerminalUnpayable) {
        return (
            <div className="flex min-h-[inherit] flex-col gap-4" data-testid="kyc-gate-checkout">
                <NavHeader title={t('title', { amount })} onPrev={onBack} />
                <div className="px-4 pt-4" data-testid="kyc-gate-terminal-error">
                    <Callout priority="error">{t('terminalFailed')}</Callout>
                </div>
            </div>
        )
    }

    const shortDeposit = isShortSettled
        ? { received: String(currentPaidUsd), asked: String(gate.requiredUsd) }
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
                                loading={isPayingBalance || isChargeFetching}
                                disabled={isSettling || !hasFreshCharge || !recipientAddress}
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
