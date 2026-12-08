import { useRouter } from 'next/navigation'
import { QRPaymentStatusView } from '@/components/QRPay/QRPaymentStatusView'
import { TransactionDetailsDrawer } from '@/components/TransactionDetails/TransactionDetailsDrawer'
import { useModalsContext } from '@/context/ModalsContext'
import { useTransactionDetailsDrawer } from '@/hooks/useTransactionDetailsDrawer'
import { formatBankAmount } from '@/utils/currency'
import { useQrPayFlow } from '../QrPayFlowContext'
import { useQrReceipt } from '../useQrReceipt'

export function QrPayStatusView() {
    const router = useRouter()
    const { paymentStatus, paymentNeedsSupport, refundReturning, paidTo, paidLocalAmount, currency } = useQrPayFlow()
    const { setIsSupportModalOpen } = useModalsContext()
    const receipt = useQrReceipt()
    const { isTransactionSelected, closeTransactionDetails } = useTransactionDetailsDrawer()
    if (!paymentStatus || paymentStatus === 'completed') return null
    // a Pix pay-route payment that did not settle has no receipt: the flow's own payment names it. Its
    // refund can be short of the debit (Avenia recovery), so no dollar figure is claimed for it
    const pendingPayment = receipt?.currency
        ? {
              merchantName: receipt.userName,
              amount: formatBankAmount(receipt.currency.amount, receipt.currency.code),
              usdAmount: formatBankAmount(Number(receipt.amount), 'USD'),
          }
        : paidTo && paidLocalAmount && currency
          ? { merchantName: paidTo, amount: formatBankAmount(paidLocalAmount, currency.code) }
          : null
    return (
        <>
            <QRPaymentStatusView
                status={paymentStatus}
                payment={pendingPayment}
                refundReturning={refundReturning}
                onViewActivity={() => router.push('/history')}
                onContactSupport={paymentNeedsSupport ? () => setIsSupportModalOpen(true) : undefined}
            />
            <TransactionDetailsDrawer
                isOpen={isTransactionSelected(receipt?.id)}
                onClose={closeTransactionDetails}
                transaction={receipt}
            />
        </>
    )
}
