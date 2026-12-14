'use client'

import { useOptionalAuth } from '@/context/authContext'
import { findPixRoute, pixKeySend, pixPayBlock, pixSendOffered, type PixKeySend } from '@/features/pix/pixRoute.utils'

export interface PixSendState {
    isLoggedIn: boolean
    offered: boolean
    pixKeySend: PixKeySend
}

/**
 * Capability-backed Pix Send state for Send surfaces and payment-option filtering.
 * Uses `useOptionalAuth()` so guest pages and tests without `AuthProvider` stay safe.
 */
export function usePixSendState(): PixSendState {
    const user = useOptionalAuth()?.user
    const routes = user?.capabilities?.routes
    const depositRoute = findPixRoute(routes, 'deposit')
    const withdrawRoute = findPixRoute(routes, 'withdraw')
    const payRoute = findPixRoute(routes, 'pay')
    const mantecaRail = user?.capabilities?.rails?.find((rail) => rail.id === 'manteca.pix_br')
    const mantecaFullPixEnabled =
        !!mantecaRail &&
        (mantecaRail.operations?.deposit ?? mantecaRail.status) === 'enabled' &&
        (mantecaRail.operations?.withdraw ?? mantecaRail.status) === 'enabled'

    return {
        isLoggedIn: !!user?.user?.userId,
        offered: pixSendOffered({ depositRoute, withdrawRoute, mantecaFullPixEnabled }),
        pixKeySend: pixKeySend(pixPayBlock(payRoute), withdrawRoute),
    }
}
