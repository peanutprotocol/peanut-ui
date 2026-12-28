'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import NavHeader from '@/components/Global/NavHeader'
import ProcessingScreen from '@/components/Global/ProcessingScreen'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useModalsContext } from '@/context/ModalsContext'
import type { KycGate } from '@/features/paperwork-verification/kycGate'
import { isAndroidNativeBridge, openExternalUrl } from '@/utils/capacitor'
import { KycGateCardFrame } from './KycGateCardFrame'
import { useKycGateCardOrder } from './useKycGateCardOrder'

/** After this long in one wait, the screen offers support and Home. */
const WAIT_SLOW_MS = 60_000

/**
 * The gate's $10 by card: the provider's checkout page in a frame, and what became of the payment around it. Leaving
 * before paying charges nothing, and the same order opens on the next visit. Android's WebView cannot host another
 * site in a frame (see IframeWrapper), so there the page opens in the in-app browser.
 */
export function KycGateCardCheckout({
    gate,
    chosen,
    onBack,
    onUseCrypto,
    onArriving,
    onExit,
}: {
    gate: KycGate
    /** they tapped Pay by card; false on a direct link, which only resumes an order they already have */
    chosen: boolean
    /** back to the gate, also when a direct link finds no order */
    onBack: () => void
    /** back to the gate with the crypto drawer open */
    onUseCrypto: () => void
    /** refreshes /users/me, which opens "Account unlocked" once the money is booked */
    onArriving: () => Promise<unknown>
    /** Home, for a payment that needs time or support */
    onExit: () => void
}) {
    const t = useTranslations('setupRedesign.kycGate.card')
    const tCommon = useTranslations('common')
    const { openSupportWithMessage } = useModalsContext()
    const { view, retry } = useKycGateCardOrder({ chosen, onNoOrder: onBack, onArriving })
    const [inBrowser] = useState(isAndroidNativeBridge)
    const amount = `${gate.requiredUsd} USD`
    const [slow, setSlow] = useState(false)
    const waitingFor = view.phase === 'arriving' || view.phase === 'processing' ? view.phase : null
    useEffect(() => {
        setSlow(false)
        if (!waitingFor) return
        const timer = setTimeout(() => setSlow(true), WAIT_SLOW_MS)
        return () => clearTimeout(timer)
    }, [waitingFor])

    const leave = () => {
        if (view.phase === 'checkout') posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CARD_STATE, { state: 'abandoned' })
        onBack()
    }

    const cryptoInstead = (
        <Button variant="primary" className="w-full" onClick={onUseCrypto} data-testid="kyc-gate-card-use-crypto">
            {t('useCrypto')}
        </Button>
    )

    // a person who may have paid: support first, then Home. Never crypto, which would be a second payment
    const supportOrHome = (
        <>
            <Button
                variant="primary"
                className="w-full"
                onClick={() => openSupportWithMessage(t('supportMessage', { amount }))}
                data-testid="kyc-gate-card-support"
            >
                {tCommon('contactSupport')}
            </Button>
            <LinkButton onClick={onExit} className="self-center" data-testid="kyc-gate-card-home">
                {tCommon('goToHome')}
            </LinkButton>
        </>
    )

    return (
        <div
            className="flex min-h-dvh flex-col gap-3 bg-background-page px-4 pt-4 pb-4"
            data-testid="kyc-gate-card"
            data-state={view.phase}
        >
            <NavHeader title={t('cta')} onPrev={leave} />
            {view.phase === 'opening' && <ProcessingScreen title={t('opening')} />}
            {view.phase === 'processing' && (
                <ProcessingScreen title={t('processingTitle')} description={t('processingBody')} />
            )}
            {view.phase === 'arriving' && (
                <ProcessingScreen title={t('arrivingTitle')} description={t('arrivingBody', { amount })} />
            )}
            {waitingFor && slow && (
                <>
                    <Callout priority="info">{t('slow')}</Callout>
                    {supportOrHome}
                </>
            )}
            {view.phase === 'unknown' && (
                <>
                    <Callout priority="attention">{t('unknown')}</Callout>
                    {supportOrHome}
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
                    {view.declined ? (
                        <Callout priority="error">{t('declined')}</Callout>
                    ) : (
                        <p className="text-body-s text-foreground-secondary">
                            {t('terms', { amount, usdc: gate.requiredUsd, provider: view.provider })}
                        </p>
                    )}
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
                        <KycGateCardFrame
                            key={view.checkoutUrl}
                            src={view.checkoutUrl}
                            onUseCrypto={onUseCrypto}
                            support={view.charging ? supportOrHome : null}
                        />
                    )}
                </>
            )}
        </div>
    )
}
