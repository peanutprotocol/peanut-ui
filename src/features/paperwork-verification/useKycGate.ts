'use client'

import { useOptionalAuth } from '@/context/authContext'
import type { KycGate } from './kycGate'

/** The gate as GET /users/me reports it; null when it does not apply, on an API without the field, or outside the auth provider. */
export function useKycGate(): KycGate | null {
    const gate = useOptionalAuth()?.user?.kycDepositGate
    return gate?.required ? gate : null
}
