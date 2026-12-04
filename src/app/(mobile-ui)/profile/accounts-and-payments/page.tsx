import RouteAlias from '@/components/Global/RouteAlias'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'

/** Retired 2026-09-25; menu links, `?open=residence` links and native builds still carry it. */
export default function AccountsAndPaymentsAlias() {
    return <RouteAlias to={VERIFICATION_HREF} />
}
