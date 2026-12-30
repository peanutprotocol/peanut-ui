'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import CooldownErrorText from '@/components/Global/RainCooldown/CooldownErrorText'
import AddressLink from '@/components/Global/AddressLink'
import Card from '@/components/Global/Card'
import DisplayIcon from '@/components/Global/DisplayIcon'
import NavHeader from '@/components/Global/NavHeader'
import NetworkFeeRow from '@/components/Global/NetworkFeeRow'
import PeanutActionDetailsCard from '@/components/Global/PeanutActionDetailsCard'
import { PaymentInfoRow } from '@/components/Payment/PaymentInfoRow'
import { Tooltip } from '@/components/Tooltip'
import { useTokenChainIcons } from '@/hooks/useTokenChainIcons'
import { type IToken } from '@/interfaces/interfaces'
import { formatCurrency, isCryptoAddress, isStableCoin } from '@/utils/general.utils'
import type { ChainWithTokens } from '@/interfaces/chain-meta'
import { useMemo } from 'react'
import { ROUTE_NOT_FOUND_ERROR } from '@/constants/general.consts'
import { useTranslations } from 'next-intl'
import { savedAddressLabel } from '@/utils/saved-address.utils'
import { WithdrawShortfallActions, type WithdrawShortfall } from '../components/WithdrawShortfallActions'

interface WithdrawConfirmViewProps {
    amount: string
    token: IToken
    chain: ChainWithTokens
    toAddress: string
    /** Rhino's quoted total fee (USD), verbatim from `useCrossChainTransfer`. */
    networkFee?: number
    onConfirm: () => void
    onBack: () => void
    isProcessing?: boolean
    error?: string | null
    isCrossChain?: boolean
    /** True while the shared `useCrossChainTransfer` hook is provisioning the SDA / previewing fees. */
    isCalculating?: boolean
    /** The Rhino quote failed — the fee is unknown, not sponsored. */
    quoteFailed?: boolean
    /**
     * Decimal receive amount from Rhino's quote — e.g. "99.95". Nullable for
     * same-chain (no bridge) or while the preview call is in flight. Under SDA
     * there's no slippage on same-stablecoin bridges; this is the deterministic
     * "they'll receive X" number.
     */
    receiveAmount?: string | null
    /**
     * The exact USDC the kernel spends (decimal string) — the honest "Total".
     * SDA (receive mode) = principal + quoted fee; bridge (pay mode) = principal
     * (any fee comes out of what the recipient receives). Nullable while
     * calculating.
     */
    payAmount?: string | null
    /**
     * True when the bridge fee is a large share of the amount (e.g. a small
     * withdraw to Ethereum mainnet where the flat gas floor dominates). Shows a
     * non-blocking heads-up — the user can still proceed; the fee is honest.
     */
    showHighFeeWarning?: boolean
    /**
     * True when the balance can't cover amount + cross-chain fee. Blocks the CTA
     * with an honest "not enough balance" message instead of letting the user
     * sign into the misleading "balance still settling" send error.
     */
    insufficientBalance?: boolean
    /**
     * Set when the cross-chain deposit falls below Rhino's route minimum — the
     * bridge would accept the funds on-chain but never deliver them. Blocks the
     * CTA and shows the message.
     */
    belowMinimumMessage?: string | null
    /** Reached via Send → Exchange or Wallet, so the copy says send, not withdraw. */
    isFromSendFlow?: boolean
    /** Address-book nickname when the destination is already saved — "To" renders "Nickname · …abcd". */
    toNickname?: string | null
    /** "Save to favorites" prompt, rendered under the recipient card (only when not yet saved). */
    saveAddressPrompt?: React.ReactNode
    /** Extra gate for the CTA — e.g. "Save to favorites" ticked with no nickname yet. */
    confirmDisabled?: boolean
    /** Offered while `insufficientBalance` blocks: "Add $X" and "Withdraw $<balance>" (TASK-25467). */
    shortfall?: WithdrawShortfall
}

export default function ConfirmWithdrawView({
    amount,
    token,
    chain,
    toAddress,
    networkFee = 0,
    onConfirm,
    onBack,
    isProcessing,
    error,
    isCrossChain = false,
    isCalculating = false,
    quoteFailed = false,
    receiveAmount,
    payAmount,
    showHighFeeWarning = false,
    insufficientBalance = false,
    belowMinimumMessage = null,
    isFromSendFlow = false,
    toNickname = null,
    saveAddressPrompt = null,
    confirmDisabled = false,
    shortfall: offeredShortfall,
}: WithdrawConfirmViewProps) {
    const t = useTranslations('withdraw')
    const tNav = useTranslations('navigation')
    const tCommon = useTranslations('common')
    const tLoading = useTranslations('loadingStates')
    const tErrors = useTranslations('errors')
    const { tokenIconUrl, chainIconUrl, resolvedChainName, resolvedTokenSymbol } = useTokenChainIcons({
        chainId: chain.chainId,
        tokenAddress: token.address,
        tokenSymbol: token.symbol,
    })

    // only while the balance is what blocks, the same moment the not-enough-balance note shows
    const shortfall = insufficientBalance && !isProcessing && !error ? offeredShortfall : undefined

    const displayReceived = useMemo<string | null>(() => {
        if (!isCrossChain || !receiveAmount || !resolvedTokenSymbol) return null
        return isStableCoin(resolvedTokenSymbol) ? `$${receiveAmount}` : `${receiveAmount} ${resolvedTokenSymbol}`
    }, [isCrossChain, receiveAmount, resolvedTokenSymbol])

    // What actually leaves the wallet on a cross-chain withdraw — the exact USDC
    // the kernel spends (`payAmount`). This is authoritative for BOTH paths and
    // avoids guessing: SDA (receive mode) = principal + quoted fee, bridge (pay
    // mode) = principal (any fee comes out of the recipient's amount, not on
    // top). Using amount + fee would over-state the bridge path.
    // USDC spending amounts retain all six decimals on confirmation.
    const totalPayDisplay = useMemo<string | null>(() => {
        if (!isCrossChain || !payAmount) return null
        const parsed = parseFloat(payAmount)
        return Number.isFinite(parsed) ? `$${formatCurrency(payAmount, 6)}` : null
    }, [isCrossChain, payAmount])

    return (
        <div className="space-y-8">
            <NavHeader title={isFromSendFlow ? tNav('send') : tNav('withdraw')} onPrev={onBack} />

            <div className="space-y-4 pb-4">
                <PeanutActionDetailsCard
                    transactionType={'WITHDRAW'}
                    recipientType="USERNAME"
                    recipientName={''}
                    amount={formatCurrency(amount, 6)}
                    tokenSymbol="USDC"
                    isFromSendFlow={isFromSendFlow}
                />

                {/* The recipient has its own card with the save prompt under it, so saving
                    reads as saving the address, not the amount or fee. */}
                <Card className="rounded-sm">
                    <PaymentInfoRow
                        hideBottomBorder
                        label={t('confirm.to')}
                        allowCopy
                        copyValue={toAddress}
                        value={(() => {
                            const recipientDisplay = toNickname ? (
                                <span className="font-mono text-foreground-primary">
                                    {savedAddressLabel(toNickname, toAddress)}
                                </span>
                            ) : (
                                <AddressLink
                                    isLink={false}
                                    address={toAddress}
                                    className="text-foreground-primary no-underline"
                                />
                            )
                            if (!isCryptoAddress(toAddress)) return recipientDisplay
                            return (
                                <Tooltip
                                    content={<span className="font-mono text-body-xs break-all">{toAddress}</span>}
                                    position="bottom"
                                    triggerTestId="confirm-to-address-tooltip"
                                >
                                    {recipientDisplay}
                                </Tooltip>
                            )
                        })()}
                    />
                </Card>

                {saveAddressPrompt}

                <Card className="rounded-sm">
                    {isCrossChain && (isCalculating || displayReceived) && (
                        <PaymentInfoRow
                            label={t('confirm.recipientReceives')}
                            value={displayReceived}
                            loading={isCalculating}
                            moreInfoText={t('confirm.recipientReceivesInfo')}
                        />
                    )}
                    <PaymentInfoRow
                        label={t('confirm.tokenAndNetwork')}
                        value={
                            <div className="flex items-center gap-2">
                                {token && (
                                    <div className="relative flex h-6 w-6 min-w-6 items-center justify-center">
                                        <DisplayIcon
                                            iconUrl={tokenIconUrl}
                                            altText={resolvedTokenSymbol || t('confirm.tokenAlt')}
                                            fallbackName={resolvedTokenSymbol || 'T'}
                                            sizeClass="h-6 w-6"
                                        />
                                        {chainIconUrl && (
                                            <div className="absolute -right-1 -bottom-1">
                                                <DisplayIcon
                                                    iconUrl={chainIconUrl}
                                                    altText={resolvedChainName || t('confirm.chainAlt')}
                                                    fallbackName={resolvedChainName || 'C'}
                                                    sizeClass="h-3.5 w-3.5"
                                                    className="rounded-full border-2 border-background-default"
                                                />
                                            </div>
                                        )}
                                    </div>
                                )}
                                <span>
                                    {t.rich('confirm.tokenOnChain', {
                                        token: resolvedTokenSymbol || token.symbol,
                                        chain: resolvedChainName || chain.networkName,
                                        c: (chunks) => <span className="capitalize">{chunks}</span>,
                                    })}
                                </span>
                            </div>
                        }
                    />
                    <NetworkFeeRow
                        label={t('confirm.networkFee')}
                        feeUsd={networkFee}
                        isCrossChain={isCrossChain}
                        loading={isCrossChain && isCalculating}
                        estimationFailed={isCrossChain && quoteFailed}
                        // Two different things to explain: nothing charged on
                        // top (the sponsored row), or a quoted fee. Withdraw
                        // quotes are pay-mode (useCrossChainTransfer), so the
                        // fee comes out of what the recipient receives — it is
                        // never added on top of Total.
                        // A failed quote shows a dash, and neither string is
                        // true then — one promises free delivery, the other
                        // describes a fee nobody quoted.
                        moreInfoText={
                            isCrossChain && quoteFailed
                                ? undefined
                                : isCrossChain && (networkFee ?? 0) > 0
                                  ? t('confirm.networkFeeChargedInfo')
                                  : t('confirm.networkFeeInfo')
                        }
                        hideBottomBorder={!(isCrossChain && (isCalculating || totalPayDisplay))}
                    />
                    {isCrossChain && (isCalculating || totalPayDisplay) && (
                        <PaymentInfoRow
                            hideBottomBorder
                            label={t('confirm.youPay')}
                            value={totalPayDisplay}
                            loading={isCalculating}
                        />
                    )}
                </Card>

                {showHighFeeWarning && <Callout priority="info">{t('confirm.highFeeWarning')}</Callout>}

                {error ? (
                    <Button
                        variant="primary"
                        shadowSize="4"
                        stationary={error !== ROUTE_NOT_FOUND_ERROR && !quoteFailed}
                        onClick={() => {
                            if (error === ROUTE_NOT_FOUND_ERROR) {
                                onBack()
                            } else {
                                onConfirm()
                            }
                        }}
                        // Retry replaces the confirm CTA, so it has to carry the
                        // same gates — otherwise a failed send is a way past
                        // them, and the money moves anyway. A send that may
                        // have moved money keeps isProcessing on until its
                        // recovery ends.
                        disabled={isProcessing || insufficientBalance || !!belowMinimumMessage || confirmDisabled}
                        loading={false}
                        className="w-full"
                        icon="retry"
                    >
                        {tCommon('retry')}
                    </Button>
                ) : (
                    <WithdrawShortfallActions shortfall={shortfall}>
                        <Button
                            variant="primary"
                            shadowSize="4"
                            stationary
                            onClick={onConfirm}
                            disabled={
                                isProcessing ||
                                isCalculating ||
                                insufficientBalance ||
                                !!belowMinimumMessage ||
                                confirmDisabled
                            }
                            loading={isProcessing}
                            className="w-full"
                        >
                            {isProcessing
                                ? tLoading(isFromSendFlow ? 'sending' : 'withdrawing')
                                : tNav(isFromSendFlow ? 'send' : 'withdraw')}
                        </Button>
                    </WithdrawShortfallActions>
                )}

                {/* a send in progress lowers the balance it is checked against */}
                {insufficientBalance && !isProcessing && !error && !shortfall?.bankSent && (
                    <Callout priority="error" data-testid="withdraw-insufficient-balance">
                        {tErrors('notEnoughBalanceAddFunds')}
                    </Callout>
                )}
                {belowMinimumMessage && !insufficientBalance && !error && (
                    <Callout priority="error">{belowMinimumMessage}</Callout>
                )}
                {error && (
                    <Callout priority="error">
                        <CooldownErrorText message={error} />
                    </Callout>
                )}
            </div>
        </div>
    )
}
