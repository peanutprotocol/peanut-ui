'use client'

import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import Badge from '@/components/Global/Badges/Badge'
import CopyToClipboard from '@/components/Global/CopyToClipboard'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import ProcessingScreen from '@/components/Global/ProcessingScreen'
import QRCodeWrapper from '@/components/Global/QRCodeWrapper'
import { SuccessHaptic } from '@/components/Global/SuccessHaptic'
import AvatarWithBadge from '@/components/Profile/AvatarWithBadge'
import { ProviderFinePrint } from '@/components/Provider/ProviderFinePrint'
import { useAuth } from '@/context/authContext'
import { PixRateAndFeeCard } from '@/features/pix/components/PixRateAndFeeCard'
import { pixRateAndFee, showsProviderRateAndFee } from '@/features/pix/pixRateAndFee'
import { pixReturnAdviceKey } from '@/features/pix/pixReturnReason'
import { usePixDeposit } from '@/features/pix/usePixDeposit'
import { useExpiryCountdown } from '@/hooks/useExpiryCountdown'
import { formatBankAmount } from '@/utils/currency'
import { pixProviderId } from '@/utils/provider.utils'

/**
 * The dynamic Pix code of one deposit (`?intentId=`), read from GET
 * /pix/deposit/:intentId: the amount in reais, what the balance gets, and,
 * where the provider sends them, the time the code has left (a pending badge
 * under the code, Aleks 2026-11-12) and who the payer must be (an account
 * under the user's own CPF: that provider returns any other Pix). A reload,
 * back navigation and a deep link draw the same code. A code that lapsed or a
 * Pix that came back says so, and the way on is a new deposit, never a dead
 * code.
 */
export function PixQrDeposit({
    intentId,
    onBack,
    onDone,
    onNewDeposit,
    onOtherMethod,
    onComplete,
}: {
    intentId: string
    /** Leaves the flow. */
    onBack: () => void
    /** Leaves the flow once the deposit is received. */
    onDone: () => void
    /** The amount step for another deposit: offered once this code cannot be paid. */
    onNewDeposit: () => void
    /** The Add money picker: offered when no Pix from this user can arrive. */
    onOtherMethod: () => void
    onComplete: () => void
}) {
    const t = useTranslations('addMoney')
    const locale = useLocale()
    const tDeposit = useTranslations('pix.deposit')
    const tShared = useTranslations('pix')
    const tCommon = useTranslations('common')
    const { user } = useAuth()
    const { deposit, phase, isError } = usePixDeposit(intentId, onComplete)
    // the provider the deposit answer names, for its row and sheet
    const providerId = pixProviderId(deposit?.provider)
    // Avenia's own rate and every fee, as the deposit answer states them; neither row without both
    const rateAndFee = showsProviderRateAndFee(providerId) ? pixRateAndFee(deposit) : null

    const expiresAtMs = useMemo(() => (deposit?.expiresAt ? Date.parse(deposit.expiresAt) : null), [deposit?.expiresAt])
    const countdown = useExpiryCountdown(expiresAtMs, phase === 'pending')
    const isExpired = phase === 'expired' || countdown.isExpired

    if (!deposit) {
        if (!isError) return <Loading variant="mascot" />
        // the read keeps polling, so the screen recovers on its own once the API answers
        return (
            <PageStack>
                <NavHeader title={t('title')} onPrev={onBack} />
                <PageStack.Center className="items-center text-center">
                    <IconBubble icon="alert" size="l" color="red" />
                    <TitleBlock align="center" title={t('title')} description={tShared('unavailable')} />
                </PageStack.Center>
            </PageStack>
        )
    }

    if (phase === 'completed') {
        return (
            <PageStack>
                <SuccessHaptic />
                <NavHeader title={t('title')} onPrev={onDone} />
                <PageStack.Center className="items-center text-center">
                    <IconBubble icon="check" size="l" color="green" />
                    <TitleBlock align="center" title={t('depositReceived')} description={t('balanceUpdated')} />
                    <Button variant="primary" className="w-full" onClick={onDone}>
                        {tCommon('done')}
                    </Button>
                </PageStack.Center>
            </PageStack>
        )
    }

    // The Pix has left the user's bank: back would offer the amount again, one tap from paying twice.
    if (phase === 'processing') {
        return (
            <PageStack>
                <NavHeader title={t('title')} onPrev={onDone} />
                <ProcessingScreen title={t('processingDepositTitle')} description={t('processingDepositBody')} />
            </PageStack>
        )
    }

    if (phase === 'returned') {
        // the provider takes no Pix from this user: another code would only come back too
        const canPayAgain = deposit.returnReason !== 'payer_not_accepted'
        // no reason sent: the provider gives none, so the money is not said to be back
        const advice = deposit.returnReason
            ? (pixReturnAdviceKey(deposit.returnReason) ?? 'returnedOther')
            : 'returnedBody'
        return (
            <PageStack>
                <NavHeader title={t('title')} onPrev={onBack} />
                <PageStack.Center className="items-center text-center">
                    <IconBubble icon="alert" size="l" color="red" />
                    <TitleBlock align="center" title={tDeposit('returnedTitle')} description={tDeposit(advice)} />
                    <Button variant="primary" className="w-full" onClick={canPayAgain ? onNewDeposit : onOtherMethod}>
                        {canPayAgain ? tDeposit('startNew') : t('anotherWay')}
                    </Button>
                </PageStack.Center>
            </PageStack>
        )
    }

    if (isExpired || !deposit.brCode) {
        return (
            <PageStack>
                <NavHeader title={t('title')} onPrev={onBack} />
                <PageStack.Center className="items-center text-center">
                    <IconBubble icon="clock" size="l" color="yellow" />
                    <TitleBlock
                        align="center"
                        title={deposit.amountBrl ? formatBankAmount(deposit.amountBrl, 'BRL', locale) : t('title')}
                        description={t('pix.qrExpired')}
                    />
                    <Button variant="primary" className="w-full" onClick={onNewDeposit}>
                        {tDeposit('startNew')}
                    </Button>
                </PageStack.Center>
            </PageStack>
        )
    }

    return (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onBack} />
            <PageStack.Center>
                <div className="text-center">
                    {deposit.amountBrl && (
                        <p className="text-heading-s text-foreground-primary">
                            {formatBankAmount(deposit.amountBrl, 'BRL', locale)}
                        </p>
                    )}
                    {/* the provider's fees are already out of the quote: this is what the balance receives */}
                    {deposit.usdcAmount && (
                        <p className="text-body-s text-foreground-secondary">
                            {tDeposit('youGet', { amount: formatBankAmount(deposit.usdcAmount, 'USD', locale) })}
                        </p>
                    )}
                </div>

                <QRCodeWrapper url={deposit.brCode} className="mx-auto max-w-[280px]" />

                <div className="flex flex-col gap-3">
                    {/* something waits on the user: the pending status, its own size and tone */}
                    {countdown.timeLeft && (
                        <div className="flex justify-center">
                            <Badge
                                status="pending"
                                customText={tDeposit('codeValidFor', { time: countdown.timeLeft })}
                            />
                        </div>
                    )}
                    <p className="text-center text-body-s text-foreground-secondary">{t('pix.scanWithBankApp')}</p>
                    <CopyToClipboard textToCopy={deposit.brCode} type="button" className="w-full" />
                </div>

                {rateAndFee && (
                    <PixRateAndFeeCard rate={rateAndFee.exchangeRate} providerFeeBrl={rateAndFee.providerFeeBrl} />
                )}

                {deposit.payerCpfMasked && (
                    <div className="flex items-center gap-2">
                        {user?.user?.fullName && <AvatarWithBadge name={user.user.fullName} size="s" />}
                        <p className="text-body-s text-foreground-secondary">
                            {tDeposit('ownCpf', { cpf: deposit.payerCpfMasked })}
                        </p>
                    </div>
                )}

                {providerId && <ProviderFinePrint providerId={providerId} />}
            </PageStack.Center>
        </PageStack>
    )
}
