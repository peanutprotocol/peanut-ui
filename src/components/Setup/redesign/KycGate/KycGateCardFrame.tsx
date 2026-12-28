'use client'

import { type ReactNode, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import ProcessingScreen from '@/components/Global/ProcessingScreen'
import type { FrameState } from './cardOrderDecision'
import type { CardTap } from './useKycGateCardOrder'

/** After this long without the provider's page, the person gets a way on. */
const FRAME_SLOW_MS = 20_000

/**
 * The provider's checkout page, under a loader until it has loaded. It reports how the loading goes; what is offered
 * when it takes long (`children`, and `canReload`) is decided in cardOrderDecision.ts. One `src` per mount.
 */
export function KycGateCardFrame({
    src,
    onState,
    canReload,
    onReload,
    waitingTap,
    children,
}: {
    src: string
    onState: (state: FrameState) => void
    canReload: boolean
    /** gets the reload to run, once it may */
    onReload: (reload: () => void) => void
    waitingTap: CardTap | null
    children?: ReactNode
}) {
    const t = useTranslations('setupRedesign.kycGate.card')
    const [attempt, setAttempt] = useState(0)
    const [state, setState] = useState<FrameState>('loading')
    useEffect(() => {
        const timer = setTimeout(() => setState((now) => (now === 'loading' ? 'slow' : now)), FRAME_SLOW_MS)
        return () => clearTimeout(timer)
    }, [attempt])
    useEffect(() => onState(state), [state, onState])
    useEffect(() => () => onState('none'), [onState])
    // set here and not in an effect: a page can load before the effect runs, and would then stay under the loader
    const reload = () => {
        setState('loading')
        setAttempt((n) => n + 1)
    }

    return (
        <div className="relative flex min-h-0 flex-1 flex-col">
            <iframe
                key={attempt}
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
                    {state === 'slow' && <Callout priority="attention">{t('frameSlow')}</Callout>}
                    {canReload && (
                        <Button
                            variant="primary"
                            className="w-full"
                            loading={waitingTap === 'reload'}
                            disabled={waitingTap !== null}
                            onClick={() => onReload(reload)}
                        >
                            {t('retry')}
                        </Button>
                    )}
                    {children}
                </div>
            )}
        </div>
    )
}
