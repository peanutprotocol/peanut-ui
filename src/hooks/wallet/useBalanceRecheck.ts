import { useSyncExternalStore } from 'react'

// SocketQueryRefresh is the single owner. A notice can land during a wallet or
// card read. Both queries then look idle before the corrective read starts.
let pendingOwner: string | undefined
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

export function setBalanceRecheck(userId: string, pending: boolean) {
    if (!pending && pendingOwner !== userId) return
    const next = pending ? userId : undefined
    if (pendingOwner === next) return
    pendingOwner = next
    listeners.forEach((listener) => listener())
}

export function useBalanceRecheck(userId: string | undefined) {
    return useSyncExternalStore(
        subscribe,
        () => !!userId && pendingOwner === userId,
        () => false
    )
}
