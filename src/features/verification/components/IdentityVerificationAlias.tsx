'use client'

import RouteAlias from '@/components/Global/RouteAlias'
import { useCapabilities } from '@/hooks/useCapabilities'
import { openRequestHref } from '../openRequest'

/** `/profile/identity-verification`: the open request's drawer on Verification, else Home (spec 4.4, 9.8). */
export function IdentityVerificationAlias() {
    const { capabilities, isLoading } = useCapabilities()
    return <RouteAlias to={isLoading ? null : openRequestHref(capabilities.features)} />
}
