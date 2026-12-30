'use client'

import { useMemo, type ReactNode } from 'react'
import { useAuth } from '@/context/authContext'
import { HomeMotion } from './motion'

// Web sends to a username leave the mobile layout. Keep Home's last visible
// values across both layouts, and discard them at sign-out or account change.
export function HomeMotionProvider({ children }: { children: ReactNode }) {
    const { user } = useAuth()
    const userId = user?.user.userId
    const memory = useMemo(() => (userId ? {} : null), [userId])
    return <HomeMotion.Provider value={memory}>{children}</HomeMotion.Provider>
}
