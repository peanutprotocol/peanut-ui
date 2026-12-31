'use client'

import { useTranslations } from 'next-intl'
import { useLayoutEffect, useRef, useState } from 'react'
import { CHAIN_REGISTRY } from '@/constants/chainRegistry.consts'
import { getSupportedTokens } from '@/constants/rhino.consts'
import { isCapacitor, openExternalUrl } from '@/utils/capacitor'

function accepts(chainId: string, token: string) {
    const chain = CHAIN_REGISTRY.find((entry) => entry.family === 'evm' && entry.id === chainId)
    if (!chain?.deposit || !chain.rhinoName) return false
    const tokens = chain.deposit.tokens ?? getSupportedTokens('EVM').map(({ name }) => name)
    return tokens.some((symbol) => symbol === token)
}

const routes = [
    {
        message: 'swapPolygonPol',
        url: 'https://www.bitpont.com/swap/polygon/pol/usdc/',
        relevant: () => accepts('137', 'USDC') && !accepts('137', 'POL'),
    },
    {
        message: 'bridgeAvalancheUsdc',
        url: 'https://www.bitpont.com/bridge/avalanche/usdc/arbitrum/usdc/',
        relevant: () => accepts('42161', 'USDC') && !accepts('43114', 'USDC'),
    },
] as const

/** Keep preparation separate from the deposit. This component never receives an address or amount. */
export default function UsdcDepositHelp() {
    const t = useTranslations('addMoney.crypto')
    const common = useTranslations('common')
    const opening = useRef<AbortController | null>(null)
    const [launchFailed, setLaunchFailed] = useState(false)
    // Cancel a pending browser launch if we leave while the plugin loads.
    useLayoutEffect(() => () => opening.current?.abort(), [])
    const options = routes.filter((route) => route.relevant())
    if (!options.length) return null

    async function openNativeRoute(url: string) {
        if (opening.current) return
        const controller = new AbortController()
        opening.current = controller
        setLaunchFailed(false)
        try {
            await openExternalUrl(url, controller.signal)
        } catch {
            if (!controller.signal.aborted) setLaunchFailed(true)
        } finally {
            opening.current = null
        }
    }

    return (
        <details className="text-body-s text-foreground-secondary">
            <summary className="cursor-pointer py-2 text-foreground-primary">{t('unsupportedAssetHelp')}</summary>
            <p>{t('prepareUsdc')}</p>
            {options.map(({ message, url }) => (
                <a
                    key={message}
                    className="block py-2 text-foreground-primary underline"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => {
                        if (isCapacitor()) {
                            event.preventDefault()
                            void openNativeRoute(url)
                        }
                    }}
                >
                    {t(message)}
                </a>
            ))}
            {launchFailed && <p role="alert">{common('genericError')}</p>}
        </details>
    )
}
