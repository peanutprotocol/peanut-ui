'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import NavHeader from '@/components/Global/NavHeader'
import ProcessingScreen from '@/components/Global/ProcessingScreen'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import type { KycGate } from '@/features/paperwork-verification/kycGate'
import { isAndroidNativeBridge, openExternalUrl } from '@/utils/capacitor'
import { useKycGateCardOrder } from './useKycGateCardOrder'

/** After this long without the money in the account, the arriving screen offers a way on. */
const ARRIVING_SLOW_MS = 60_000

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
    onExit,
}: {
    gate: KycGate
    onBack: () => void
    /** back to the gate with the crypto drawer open */
    onUseCrypto: () => void
    /** refreshes /users/me, which opens "Account unlocked" once the money is booked */
    onArriving: () => void
    /** Home, for a payment that needs time or support */
    onExit: () => void
}) {
    const t = useTranslations('setupRedesign.kycGate.card')
    const tCommon = useTranslations('common')
    const { view, retry } = useKycGateCardOrder(onArriving)
    const [inBrowser] = useState(isAndroidNativeBridge)
    const amount = `${gate.requiredUsd} USD`
    const [slow, setSlow] = useState(false)
    const arriving = view.phase === 'arriving'
    useEffect(() => {
        if (!arriving) return
        const timer = setTimeout(() => setSlow(true), ARRIVING_SLOW_MS)
        return () => clearTimeout(timer)
    }, [arriving])

    const leave = () => {
        if (view.phase === 'checkout') posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CARD_STATE, { state: 'abandoned' })
        onBack()
    }

    const cryptoInstead = (
        <Button variant="primary" className="w-full" onClick={onUseCrypto} data-testid="kyc-gate-card-use-crypto">
            {t('useCrypto')}
        </Button>
    )

    const goHome = (
        <Button variant="primary" className="w-full" onClick={onExit} data-testid="kyc-gate-card-home">
            {tCommon('goToHome')}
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
            {arriving && <ProcessingScreen title={t('arrivingTitle')} description={t('arrivingBody', { amount })} />}
            {arriving && slow && (
                <>
                    <Callout priority="info">{t('arrivingSlow')}</Callout>
                    {goHome}
                </>
            )}
            {view.phase === 'unknown' && (
                <>
                    <Callout priority="attention">{t('unknown')}</Callout>
                    {goHome}
                </>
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
                            // camera: Crossmint can ask any buyer for an ID photo in this page, and its docs ask the host
                            // to allow the camera; the browser still asks the person first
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
