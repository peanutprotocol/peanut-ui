'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import PeanutMascot from '@/components/Global/PeanutMascot'
import QRCodeWrapper from '@/components/Global/QRCodeWrapper'
import ShareButton from '@/components/Global/ShareButton'
import { RequestBankTransferCard } from '@/features/deposit-accounts/components/RequestBankTransferCard'
import { shootDoubleStarConfetti } from '@/utils/confetti'
import { decimalCommaLocale } from '@/utils/amount-notation'
import { formatAmountNumber } from '@/utils/currency'
import { RequestFulfillmentNotice } from './RequestFulfillmentNotice'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES, SHARE_CHANNELS } from '@/constants/analytics.consts'
import { captureShareEvent } from '@/utils/share-events.utils'

// a guest who pays through the link is credited to the requester
const REQUEST_LINK_PROPS = { source: REFERRAL_SOURCES.REQUEST_LINK, link_type: 'payment_link' } as const

interface RequestCreatedViewProps {
    requestId: string
    generatedLink: string
    requestAmount: string
    currency: string
    bankPayable: boolean
    onDone: () => void
    /** Done leads home (no other `returnTo`): the button then says so. */
    doneGoesHome: boolean
}

export function RequestCreatedView({
    requestId,
    generatedLink,
    requestAmount,
    currency,
    bankPayable,
    onDone,
    doneGoesHome,
}: RequestCreatedViewProps) {
    const t = useTranslations('request')
    const tCommon = useTranslations('common')
    const tNav = useTranslations('navigation')
    const celebrated = useRef(false)

    useEffect(() => {
        if (celebrated.current) return
        celebrated.current = true
        shootDoubleStarConfetti({ origin: { x: 0.5, y: 0.4 } })
        posthog.capture(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
            ...REQUEST_LINK_PROPS,
            channel: SHARE_CHANNELS.QR_SHOWN,
        })
    }, [])

    // the field's raw text, so ".99" is possible; written as the field writes this currency
    const amount =
        parseFloat(requestAmount) > 0 ? formatAmountNumber(requestAmount, 2, 2, decimalCommaLocale(currency)) : null
    const shareLabel = !amount
        ? t('shareOpenRequest')
        : currency === 'USD'
          ? t('shareAmountRequest', { amount })
          : t('shareCurrencyAmountRequest', { amount, currency })

    return (
        // no overflow-hidden here: it clipped the footer buttons' 4px offset shadow at the
        // right and bottom edge. the center already scrolls on its own (min-h-0).
        <PageStack className="max-h-dvh">
            <NavHeader hideBackBtn title={tNav('request')} />
            <PageStack.Center className="min-h-0 gap-4 overflow-y-auto text-center md:my-0">
                <div className="flex flex-col items-center gap-4">
                    <PeanutMascot pose="cheering" alt="" className="size-40" />
                    <TitleBlock size="s" title={<h1>{t('created.title')}</h1>} description={t('created.description')} />
                </div>

                <QRCodeWrapper url={generatedLink} />

                {/* what a payer is told to pay by bank transfer, before the link goes out */}
                {bankPayable && (
                    <div className="w-full text-left">
                        <RequestBankTransferCard requestId={requestId} title={t('paidByBank.rowLabel')} canShare />
                    </div>
                )}

                <RequestFulfillmentNotice requestId={requestId} />
            </PageStack.Center>

            {/* ds button rule: at most two buttons, primary first. "create another" was
                dropped; a new request starts from home like any other. */}
            {/* pb-1 = the 4px button shadow: the stack is pinned to the viewport
                height, so without it the last button's shadow is cut at the edge */}
            <PageStack.Footer className="gap-3 pb-1">
                {/* the link is ready to send, so sharing it leads */}
                <ShareButton
                    url={generatedLink}
                    variant="primary"
                    onSuccess={(channel) =>
                        captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, { ...REQUEST_LINK_PROPS, channel })
                    }
                >
                    {shareLabel}
                </ShareButton>
                <Button variant="secondary" className="w-full" onClick={onDone}>
                    {doneGoesHome ? t('validation.goToHome') : tCommon('done')}
                </Button>
            </PageStack.Footer>
        </PageStack>
    )
}
