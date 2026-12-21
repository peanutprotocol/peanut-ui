'use client'

import { useHydrationSnapshot } from '@/utils/native-platform'
import { isChristmasThemeActive } from './christmas'

const getClientSnapshot = () => isChristmasThemeActive()
const getServerSnapshot = () => false

// reads the christmas window only on the client so ssr and hydration never diverge across clock skew or window edges
export function useChristmasThemeActive(): boolean {
    return useHydrationSnapshot(getClientSnapshot, getServerSnapshot)
}
