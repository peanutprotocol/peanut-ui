'use client'

import { Suspense } from 'react'
import { parseAsStringEnum, useQueryState } from 'nuqs'
import { VerifiedPage } from '@/features/add-money/verified/VerifiedPage'
import { RETURN_TO_PARAM, VERIFIED_PAGE_VARIANTS } from '@/features/add-money/verified/verifiedRows'
import { safeReverificationReturnTo } from '@/utils/kyc-reverification'

function VerifiedRoute() {
    const [variant] = useQueryState('variant', parseAsStringEnum([...VERIFIED_PAGE_VARIANTS]).withDefault('verified'))
    const [returnTo] = useQueryState(RETURN_TO_PARAM)
    return <VerifiedPage variant={variant} returnTo={safeReverificationReturnTo(returnTo)} />
}

export default function Page() {
    return (
        <Suspense fallback={null}>
            <VerifiedRoute />
        </Suspense>
    )
}
