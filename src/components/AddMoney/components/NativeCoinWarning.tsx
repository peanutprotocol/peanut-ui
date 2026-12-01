'use client'

import { useTranslations } from 'next-intl'
import type { RhinoChainType } from '@/services/services.types'

/**
 * The Tron and Solana addresses take stablecoins only. Rhino holds a network's own coin (TRX, SOL) sent
 * there and sends no webhook, so the person sees nothing arrive (TASK-25234). EVM takes ETH, so it needs
 * no line. The screens already list the accepted tokens, so the line names only the coin.
 */
export function NativeCoinWarning({ network, className }: { network: RhinoChainType; className?: string }) {
    const t = useTranslations('addMoney.crypto')
    if (network === 'EVM') return null
    return (
        <p className={className} data-testid="native-coin-warning">
            {t('nativeCoin', { coin: network === 'TRON' ? 'TRX' : 'SOL' })}
        </p>
    )
}
