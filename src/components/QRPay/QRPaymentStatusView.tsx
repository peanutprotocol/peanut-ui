import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import NavHeader from '@/components/Global/NavHeader'

/** The payment the status screen names, so the payer and the cashier can tell which one it is. */
export interface PendingQrPayment {
    merchantName: string
    /** In the merchant's currency, e.g. "ARS 4,500". */
    amount: string
    /** What came back to the wallet, e.g. "$2.59"; unset when the screen does not know the refunded figure. */
    usdAmount?: string
}

type QrPaymentEndStatus = 'cancelled' | 'refunded' | 'failed' | 'processing'

// cancelled reuses the failed body under its own title; gray like a cancelled entry in history (design.md)
const STATUS_CARD = {
    processing: { tone: 'pending', title: 'processing', body: 'processing' },
    refunded: { tone: 'neutral', title: 'refunded', body: 'refunded' },
    failed: { tone: 'error', title: 'failed', body: 'failed' },
    cancelled: { tone: 'neutral', title: 'cancelled', body: 'failed' },
} as const satisfies Record<QrPaymentEndStatus, { tone: string; title: string; body: string }>

export function QRPaymentStatusView({
    status,
    payment,
    refundReturning = false,
    onViewActivity,
    onContactSupport,
}: {
    status: QrPaymentEndStatus
    /** Names the payment in the body; without it the body says "this payment". */
    payment?: PendingQrPayment | null
    /** refunded, but the money is still on its way back (Avenia's refunding): the body claims no arrival yet */
    refundReturning?: boolean
    onViewActivity: () => void
    /** A person at Peanut is looking at the payment: support is the way on, in place of Activity. */
    onContactSupport?: () => void
}) {
    const t = useTranslations('qrPay')
    const tNav = useTranslations('navigation')
    const tCommon = useTranslations('common')
    const card = STATUS_CARD[status]
    const returning = status === 'refunded' && refundReturning
    const description = returning
        ? payment
            ? t('result.refunded.returning', { amount: payment.amount, merchant: payment.merchantName })
            : t('result.refunded.returningUnnamed')
        : !payment
          ? t(`result.${card.body}.descriptionUnnamed`)
          : status === 'refunded' && !payment.usdAmount
            ? t('result.refunded.descriptionNoAmount', { amount: payment.amount, merchant: payment.merchantName })
            : t(`result.${card.body}.description`, {
                  amount: payment.amount,
                  merchant: payment.merchantName,
                  usdAmount: payment.usdAmount ?? '',
              })

    return (
        <PageStack>
            <NavHeader title={tNav('pay')} hideBackBtn />
            <PageStack.Center>
                <CenteredStatusCard
                    tone={card.tone}
                    mascot={false}
                    title={t(`result.${card.title}.title`)}
                    description={description}
                >
                    {onContactSupport ? (
                        <Button variant="primary" className="w-full" onClick={onContactSupport}>
                            {tCommon('contactSupport')}
                        </Button>
                    ) : (
                        <Button variant="primary" className="w-full" onClick={onViewActivity}>
                            {t('result.viewActivity')}
                        </Button>
                    )}
                </CenteredStatusCard>
            </PageStack.Center>
        </PageStack>
    )
}
