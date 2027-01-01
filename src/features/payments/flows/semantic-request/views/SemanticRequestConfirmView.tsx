'use client'

/**
 * confirm view for semantic request flow (cross-chain payments only)
 *
 * displays:
 * - recipient and amount being sent
 * - min received after slippage
 * - source token (usdc on arb) → destination token
 * - network fees (usually sponsored by peanut)
 * - countdown timer for rfq routes (auto-refreshes before expiry)
 *
 * handles route expiry - auto-fetches new quote when current expires
 */

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import CooldownErrorText from '@/components/Global/RainCooldown/CooldownErrorText'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import Card from '@/components/Global/Card'
import NavHeader from '@/components/Global/NavHeader'
import NetworkFeeRow from '@/components/Global/NetworkFeeRow'
import Loading from '@/components/Global/Loading'
import { PaymentInfoRow } from '@/components/Payment/PaymentInfoRow'
import DisplayIcon from '@/components/Global/DisplayIcon'
import { useSemanticRequestFlow } from '../useSemanticRequestFlow'
import { formatAmount, isStableCoin } from '@/utils/general.utils'
import { formatAmountNumber } from '@/utils/currency'
import { useTokenChainIcons } from '@/hooks/useTokenChainIcons'
import { useMemo } from 'react'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN, PEANUT_WALLET_TOKEN_SYMBOL } from '@/constants/zerodev.consts'
import PeanutActionDetailsCard, {
    type PeanutActionDetailsCardRecipientType,
} from '@/components/Global/PeanutActionDetailsCard'
import { useTranslations } from 'next-intl'

export function SemanticRequestConfirmView() {
    const t = useTranslations('payment')
    const tCommon = useTranslations('common')
    const {
        amount,
        usdAmount,
        recipient,
        charge,
        attachment,
        error,
        calculatedReceiveAmount,
        calculatedGasCost,
        calculatedFeeUsd,
        isCalculatingRoute,
        isFeeEstimationError,
        routeError,
        isXChain,
        isDiffToken,
        isLoading,
        isFetchingCharge,
        selectedChainID,
        selectedTokenData,
        goBackToInitial,
        executePayment,
        prepareRoute,
    } = useSemanticRequestFlow()

    // icons for sending token (peanut wallet usdc)
    const {
        tokenIconUrl: sendingTokenIconUrl,
        chainIconUrl: sendingChainIconUrl,
        resolvedChainName: sendingResolvedChainName,
        resolvedTokenSymbol: sendingResolvedTokenSymbol,
    } = useTokenChainIcons({
        chainId: PEANUT_WALLET_CHAIN.id.toString(),
        tokenAddress: PEANUT_WALLET_TOKEN,
        tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
    })

    // icons for requested/destination token
    const {
        tokenIconUrl: requestedTokenIconUrl,
        chainIconUrl: requestedChainIconUrl,
        resolvedChainName: requestedResolvedChainName,
        resolvedTokenSymbol: requestedResolvedTokenSymbol,
    } = useTokenChainIcons({
        chainId: charge?.chainId,
        tokenAddress: charge?.tokenAddress,
        tokenSymbol: charge?.tokenSymbol,
    })

    // is cross-chain or different token
    const isCrossChainPayment = isXChain || isDiffToken

    // the requested amount is USD: a request is paid in USDC or USDT only (TASK-23850)
    const displayAmount = formatAmountNumber(usdAmount || amount)

    // Receive amount from Rhino preview. Same-token bridges are 1:1 minus flat
    // fee (no slippage) — the preview value is deterministic, not a "minimum".
    const minReceived = useMemo<string | null>(() => {
        if (!charge?.tokenDecimals || !requestedResolvedTokenSymbol) return null
        if (!calculatedReceiveAmount) {
            return `$ ${charge?.tokenAmount}`
        }
        return isStableCoin(requestedResolvedTokenSymbol)
            ? `$ ${formatAmountNumber(calculatedReceiveAmount)}`
            : `${formatAmount(calculatedReceiveAmount)} ${requestedResolvedTokenSymbol}`
    }, [calculatedReceiveAmount, charge?.tokenDecimals, charge?.tokenAmount, requestedResolvedTokenSymbol])

    // error message (route expiry auto-retries)
    const errorMessage = useMemo(() => {
        if (routeError) return routeError
        if (error.showError) return error.errorMessage
        return null
    }, [routeError, error])

    // handle confirm
    const handleConfirm = () => {
        if (!isLoading && !isCalculatingRoute) {
            executePayment()
        }
    }

    // A route that failed loads again. Any other error came from a payment attempt, so Retry pays:
    // executePayment clears the error only once its double-send guard lets the payment start.
    const handleRetry = async () => {
        if (routeError || isFeeEstimationError) {
            await prepareRoute()
        } else {
            await executePayment()
        }
    }

    // show loading if we don't have charge details yet or fetching
    if (!charge || isFetchingCharge) {
        return (
            <PageStack className="items-center justify-center">
                <Loading variant="mascot" />
            </PageStack>
        )
    }

    return (
        <PageStack>
            <NavHeader onPrev={goBackToInitial} title={t('headers.confirmPayment')} />

            <PageStack.Center className="gap-4 pb-4">
                {recipient && recipient.recipientType && (
                    <PeanutActionDetailsCard
                        transactionType={'REQUEST_PAYMENT'}
                        recipientType={recipient?.recipientType as PeanutActionDetailsCardRecipientType}
                        recipientName={recipient?.identifier || recipient?.resolvedAddress || ''}
                        person={recipient.person}
                        amount={displayAmount}
                        tokenSymbol="$"
                        message={attachment?.message ?? ''}
                        fileUrl={attachment?.fileUrl ?? ''}
                    />
                )}
                {/* payment details card */}
                <Card className="rounded-sm">
                    <PaymentInfoRow
                        label={t('confirm.minReceived')}
                        loading={!minReceived || isCalculatingRoute}
                        value={minReceived ?? '-'}
                        moreInfoText={t('confirm.slippageInfo')}
                    />

                    {isCrossChainPayment && (
                        <PaymentInfoRow
                            label={t('confirm.requested')}
                            value={
                                <TokenChainInfoDisplay
                                    tokenIconUrl={requestedTokenIconUrl}
                                    chainIconUrl={requestedChainIconUrl}
                                    resolvedTokenSymbol={requestedResolvedTokenSymbol}
                                    fallbackTokenSymbol={charge?.tokenSymbol || selectedTokenData?.symbol || ''}
                                    resolvedChainName={requestedResolvedChainName}
                                    fallbackChainName={selectedChainID || ''}
                                />
                            }
                        />
                    )}

                    <PaymentInfoRow
                        label={isCrossChainPayment ? t('confirm.sending') : t('confirm.tokenAndNetwork')}
                        value={
                            <TokenChainInfoDisplay
                                tokenIconUrl={sendingTokenIconUrl}
                                chainIconUrl={sendingChainIconUrl}
                                resolvedTokenSymbol={sendingResolvedTokenSymbol}
                                fallbackTokenSymbol={PEANUT_WALLET_TOKEN_SYMBOL}
                                resolvedChainName={sendingResolvedChainName}
                                fallbackChainName="Arbitrum"
                            />
                        }
                    />

                    <NetworkFeeRow
                        loading={isCalculatingRoute}
                        label={t('confirm.networkFee')}
                        feeUsd={calculatedFeeUsd}
                        isCrossChain={isCrossChainPayment}
                        sponsoredGasUsd={calculatedGasCost}
                        estimationFailed={isFeeEstimationError}
                        hideBottomBorder
                    />
                </Card>

                {/* buttons and error */}
                <div className="flex flex-col gap-4">
                    {errorMessage ? (
                        <Button
                            disabled={isLoading || isCalculatingRoute}
                            stationary={!routeError && !isFeeEstimationError}
                            onClick={handleRetry}
                            loading={isLoading || isCalculatingRoute}
                            shadowSize="4"
                            className="w-full"
                            icon="retry"
                        >
                            {tCommon('retry')}
                        </Button>
                    ) : (
                        <Button
                            disabled={isLoading || isCalculatingRoute || isFeeEstimationError}
                            stationary
                            onClick={handleConfirm}
                            loading={isLoading || isCalculatingRoute}
                            shadowSize="4"
                            className="w-full"
                            icon="arrow-up-right"
                        >
                            {t('actions.send')}
                        </Button>
                    )}
                    {errorMessage && (
                        <div className="flex flex-col gap-2">
                            <Callout priority="error">
                                <CooldownErrorText message={errorMessage} />
                            </Callout>
                        </div>
                    )}
                </div>
            </PageStack.Center>
        </PageStack>
    )
}

// helper component for token/chain display
interface TokenChainInfoDisplayProps {
    tokenIconUrl?: string
    chainIconUrl?: string
    resolvedTokenSymbol?: string
    fallbackTokenSymbol: string
    resolvedChainName?: string
    fallbackChainName: string
}

function TokenChainInfoDisplay({
    tokenIconUrl,
    chainIconUrl,
    resolvedTokenSymbol,
    fallbackTokenSymbol,
    resolvedChainName,
    fallbackChainName,
}: TokenChainInfoDisplayProps) {
    const tGlobal = useTranslations('global')
    const tokenSymbol = resolvedTokenSymbol || fallbackTokenSymbol
    const chainName = resolvedChainName || fallbackChainName

    return (
        <div className="flex items-center gap-2">
            {(tokenIconUrl || chainIconUrl) && (
                <div className="relative flex h-6 w-6 min-w-6 items-center justify-center">
                    {tokenIconUrl && (
                        <DisplayIcon
                            iconUrl={tokenIconUrl}
                            altText={`${tokenSymbol} token`}
                            fallbackName={tokenSymbol.charAt(0) || 'T'}
                            sizeClass="h-6 w-6"
                        />
                    )}
                    {chainIconUrl && (
                        <div className="absolute -right-1 -bottom-1">
                            <DisplayIcon
                                iconUrl={chainIconUrl}
                                altText={`${chainName} chain`}
                                fallbackName={chainName.charAt(0) || 'C'}
                                sizeClass="h-3.5 w-3.5"
                                className="rounded-full border-2 border-background-default"
                            />
                        </div>
                    )}
                </div>
            )}
            <span>
                {tokenSymbol}{' '}
                {tGlobal.rich('tokenSelector.onChain', {
                    chainName,
                    c: (chunks) => <span className="capitalize">{chunks}</span>,
                })}
            </span>
        </div>
    )
}
