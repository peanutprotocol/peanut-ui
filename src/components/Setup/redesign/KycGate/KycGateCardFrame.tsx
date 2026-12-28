'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import ProcessingScreen from '@/components/Global/ProcessingScreen'

/** After this long without the provider's page, the person gets a way on. */
const FRAME_SLOW_MS = 20_000

/** The provider's checkout page, under a loader until it has loaded. */
export function KycGateCardFrame({ src, onUseCrypto }: { src: string; onUseCrypto: () => void }) {
    const t = useTranslations('setupRedesign.kycGate.card')
    const [attempt, setAttempt] = useState(0)
    const [state, setState] = useState<'loading' | 'slow' | 'loaded'>('loading')
    useEffect(() => {
        setState('loading')
        const timer = setTimeout(() => setState((now) => (now === 'loading' ? 'slow' : now)), FRAME_SLOW_MS)
        return () => clearTimeout(timer)
    }, [src, attempt])

    return (
        <div className="relative flex min-h-0 flex-1 flex-col">
            <iframe
                key={`${attempt}-${src}`}
                src={src}
                title={t('cta')}
                onLoad={() => setState('loaded')}
                // camera: Crossmint can ask any buyer for an ID photo in this page, and its docs ask the host
                // to allow the camera; the browser still asks the person first
                allow="payment *; camera *"
                // no-capture: the address holds the link that pays this order, and replays record it
                className="ph-no-capture min-h-0 w-full flex-1 border-0"
                data-testid="kyc-gate-card-frame"
            />
            {state !== 'loaded' && (
                <div
                    className="absolute inset-0 flex flex-col gap-4 bg-background-page"
                    data-testid="kyc-gate-card-loading"
                >
                    <ProcessingScreen title={t('opening')} />
                    {state === 'slow' && (
                        <>
                            <Callout priority="attention">{t('frameSlow')}</Callout>
                            <Button variant="primary" className="w-full" onClick={() => setAttempt((n) => n + 1)}>
                                {t('retry')}
                            </Button>
                            <Button variant="secondary" className="w-full" onClick={onUseCrypto}>
                                {t('useCrypto')}
                            </Button>
                        </>
                    )}
                </div>
            )}
        </div>
    )
}
