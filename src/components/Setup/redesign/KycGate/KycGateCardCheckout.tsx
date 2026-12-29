'use client'

import { useState } from 'react'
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
    onBack: (orderFailed: boolean) => void
    /** back to the gate with the crypto drawer open */
    onUseCrypto: (orderFailed: boolean) => void
    /** refreshes /users/me, which opens "Account unlocked" once the money is booked */
    onArriving: () => Promise<unknown>
    /** Home, for a payment that needs time or support */
    onExit: () => void
}) {
    const t = useTranslations('setupRedesign.kycGate.card')
    const tCommon = useTranslations('common')
    const { openSupportWithMessage } = useModalsContext()
    const { decision, page, retry, setFrame, goOnAfterRead, waitingTap } = useKycGateCardOrder({
        chosen,
        onNoOrder: () => onBack(false),
        onArriving,
    })
    const { screen, declined } = decision
    const [inBrowser] = useState(isAndroidNativeBridge)
    const amount = `${gate.requiredUsd} USD`

    const leave = () => {
        if (screen === 'checkout') posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CARD_STATE, { state: 'abandoned' })
        onBack(screen === 'failed')
    }

    // beside a reload of the page, crypto is the second choice; elsewhere it is the only one
    const crypto = decision.offerCrypto && (
        <Button
            variant={decision.offerReload ? 'secondary' : 'primary'}
            className="w-full"
            loading={waitingTap === 'crypto'}
            disabled={waitingTap !== null}
            onClick={() => goOnAfterRead('crypto', () => onUseCrypto(screen === 'failed'))}
            data-testid="kyc-gate-card-use-crypto"
        >
            {t('useCrypto')}
        </Button>
    )
    const again = decision.offerRetry && (
        <Button
            variant="primary"
            className="w-full"
            loading={waitingTap !== null}
            disabled={waitingTap !== null}
            onClick={retry}
            data-testid="kyc-gate-card-retry"
        >
            {t('retry')}
        </Button>
    )
    const support = decision.offerSupport && (
        <>
            <Button
                variant={again ? 'secondary' : 'primary'}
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
    const inFrame = screen === 'checkout' && !inBrowser

    return (
        <div
            className="flex min-h-dvh w-full flex-col gap-3 bg-background-page px-4 pt-4 pb-4"
            data-testid="kyc-gate-card"
            data-state={screen}
        >
            <NavHeader title={t('cta')} onPrev={leave} />
            {screen === 'opening' && <ProcessingScreen title={t('opening')} />}
            {screen === 'processing' && (
                <ProcessingScreen title={t('processingTitle')} description={t('processingBody')} />
            )}
            {screen === 'arriving' && (
                <ProcessingScreen title={t('arrivingTitle')} description={t('arrivingBody', { amount })} />
            )}
            {(screen === 'processing' || screen === 'arriving') && support && (
                <Callout priority="info">{t('slow')}</Callout>
            )}
            {screen === 'unknown' && <Callout priority="attention">{t('unknown')}</Callout>}
            {screen === 'loadFailed' && <Callout priority="error">{t('loadFailed')}</Callout>}
            {screen === 'unavailable' && <Callout priority="attention">{t('unavailable')}</Callout>}
            {screen === 'failed' && <Callout priority="error">{t('failed')}</Callout>}
            {screen === 'checkout' && page && (
                <>
                    {declined ? (
                        <Callout priority="error">{t('declined')}</Callout>
                    ) : (
                        <p className="text-body-s text-foreground-secondary">
                            {t('terms', { amount, usdc: gate.requiredUsd, provider: page.provider })}
                        </p>
                    )}
                    {inBrowser ? (
                        <Button
                            variant="primary"
                            className="w-full"
                            onClick={() => void openExternalUrl(page.checkoutUrl)}
                            data-testid="kyc-gate-card-open"
                        >
                            {t('open')}
                        </Button>
                    ) : (
                        <KycGateCardFrame
                            key={page.checkoutUrl}
                            src={page.checkoutUrl}
                            onState={setFrame}
                            canReload={decision.offerReload}
                            onReload={(reload) => goOnAfterRead('reload', reload)}
                            waitingTap={waitingTap}
                        >
                            {again}
                            {crypto}
                            {support}
                        </KycGateCardFrame>
                    )}
                </>
            )}
            {!inFrame && again}
            {!inFrame && crypto}
            {!inFrame && support}
        </div>
    )
}
