import { generateMetadata } from '@/app/metadata'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import Loading from '@/components/Global/Loading'
import { WithdrawFlowProvider } from '@/features/withdraw/WithdrawFlowContext'
import { BankSendIdentityGate } from '@/features/withdraw/BankSendIdentityGate'
import React from 'react'

export const metadata = generateMetadata({
    title: 'Withdraw Funds | Peanut',
    description:
        'Easily withdraw your digital dollars with Peanut. Cash out to local bank accounts or other supported methods quickly and securely.',
})

export default function WithdrawLayout({ children }: { children: React.ReactNode }) {
    return (
        // the boundary wraps the flow provider too: it reads the query
        <React.Suspense
            fallback={
                <PageContainer>
                    <Loading variant="mascot" />
                </PageContainer>
            }
        >
            <WithdrawFlowProvider>
                <PageContainer>
                    <BankSendIdentityGate>{children}</BankSendIdentityGate>
                </PageContainer>
            </WithdrawFlowProvider>
        </React.Suspense>
    )
}
