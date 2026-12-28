'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import NavHeader from '@/components/Global/NavHeader'
import ProcessingScreen from '@/components/Global/ProcessingScreen'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { formatGateUsd, type KycGate } from '@/features/paperwork-verification/kycGate'
import { isAndroidNativeBridge, openExternalUrl } from '@/utils/capacitor'
import { useKycGateCardOrder } from './useKycGateCardOrder'

/**
 * The gate's $10 by card: the provider's checkout page in a frame, and what became of the payment around it. Leaving
 * before paying charges nothing, and the same order opens on the next visit. Android's WebView cannot host another
 * site in a frame (see IframeWrapper), so there the page opens in the in-app browser.
 */
export function KycGateCardCheckout({
    gate,
    onBack,
    onUseCrypto,
    onArriving,
}: {
    gate: KycGate
    onBack: () => void
    /** back to the gate with the crypto drawer open */
    onUseCrypto: () => void
    /** refreshes /users/me, which opens "Account unlocked" once the money is booked */
    onArriving: () => void
}) {
    const t = useTranslations('setupRedesign.kycGate.card')
    const { view, retry } = useKycGateCardOrder(onArriving)
    const [inBrowser] = useState(isAndroidNativeBridge)
    const amount = formatGateUsd(gate.requiredUsd)

    const leave = () => {
        if (view.phase === 'checkout') posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CARD_STATE, { state: 'abandoned' })
        onBack()
    }

    const cryptoInstead = (
        <Button variant="primary" className="w-full" onClick={onUseCrypto} data-testid="kyc-gate-card-use-crypto">
            {t('useCrypto')}
        </Button>
    )

    return (
        <div
            className="flex min-h-dvh flex-col gap-4 bg-background-page px-4 pt-4 pb-6"
            data-testid="kyc-gate-card"
            data-state={view.phase}
        >
            <NavHeader title={t('title', { amount })} onPrev={leave} />
            {view.phase === 'opening' && <ProcessingScreen title={t('opening')} />}
            {view.phase === 'processing' && (
                <ProcessingScreen title={t('processingTitle')} description={t('processingBody')} />
            )}
            {view.phase === 'arriving' && (
                <ProcessingScreen title={t('arrivingTitle')} description={t('arrivingBody', { amount })} />
            )}
            {view.phase === 'loadFailed' && (
                <>
                    <Callout priority="error">{t('loadFailed')}</Callout>
                    <Button variant="primary" className="w-full" onClick={retry}>
                        {t('retry')}
                    </Button>
                </>
            )}
            {view.phase === 'unavailable' && (
                <>
                    <Callout priority="attention">{t('unavailable')}</Callout>
                    {cryptoInstead}
                </>
            )}
            {view.phase === 'failed' && (
                <>
                    <Callout priority="error">{t('failed')}</Callout>
                    {cryptoInstead}
                </>
            )}
            {view.phase === 'checkout' && (
                <>
                    {view.declined && <Callout priority="error">{t('declined')}</Callout>}
                    <p className="text-body-s text-foreground-secondary">
                        {t('terms', { amount, usdc: gate.requiredUsd, provider: view.provider })}
                    </p>
                    {inBrowser ? (
                        <Button
                            variant="primary"
                            className="w-full"
                            onClick={() => void openExternalUrl(view.checkoutUrl)}
                            data-testid="kyc-gate-card-open"
                        >
                            {t('open')}
                        </Button>
                    ) : (
                        <iframe
                            key={view.checkoutUrl}
                            src={view.checkoutUrl}
                            title={t('title', { amount })}
                            // the provider asks for these itself when its card or ID step needs them
                            allow="payment *; camera *"
                            // no-capture: the address holds the link that pays this order, and replays record it
                            className="ph-no-capture min-h-0 w-full flex-1 border-0"
                            data-testid="kyc-gate-card-frame"
                        />
                    )}
                </>
            )}
        </div>
    )
}
