'use client'
import type { FC, ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { useModalsContext } from '@/context/ModalsContext'
import type { RainCardWalletRefusal } from '@/services/rain'

interface Props {
    refusal: RainCardWalletRefusal
    /** The usual wallet row. Left out where trying again now cannot help. */
    walletRow: ReactNode
}

/** What Apple or Google answered when the card was refused, and the one thing to do. */
const WalletRefusal: FC<Props> = ({ refusal: { state, retryAt }, walletRow }) => {
    const t = useTranslations('card.walletRefusal')
    const tCommon = useTranslations('common')
    const format = useFormatter()
    const { openSupportWithMessage } = useModalsContext()

    if (state === 'wrong_code' || state === 'retry_now')
        return (
            <div className="flex flex-col gap-2" data-testid="wallet-refusal">
                {walletRow}
                <p className="text-body-s text-foreground-secondary">
                    {t(state === 'wrong_code' ? 'wrongCode' : 'googleRetry')}
                </p>
            </div>
        )

    const note = {
        waiting: {
            title: t('waitingTitle'),
            body: t('waitingBody', {
                day: retryAt ? format.dateTime(new Date(retryAt), { month: 'long', day: 'numeric' }) : '',
            }),
        },
        support: { title: t('supportTitle'), body: t('supportBody') },
        country: { title: t('countryTitle'), body: t('countryBody') },
    }[state]
    // an installed app can meet a state a newer API added, or a wait without its day
    if (!note || (state === 'waiting' && !retryAt)) return walletRow
    return (
        <div className="flex flex-col gap-4" data-testid="wallet-refusal">
            <Card className="gap-4 p-6">
                <div className="flex flex-col gap-1">
                    <h2 className="text-heading-card">{note.title}</h2>
                    <p className="text-body-s text-foreground-secondary">{note.body}</p>
                </div>
                {state === 'support' && (
                    <Button
                        variant="primary"
                        className="w-full"
                        onClick={() => openSupportWithMessage(t('supportMessage'))}
                    >
                        {tCommon('contactSupport')}
                    </Button>
                )}
            </Card>
            {state === 'support' && walletRow}
        </div>
    )
}

export default WalletRefusal
