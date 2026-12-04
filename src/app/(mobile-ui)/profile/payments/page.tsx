import RouteAlias from '@/components/Global/RouteAlias'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'

/** Retired with TASK-25133: the payment methods are a section of Verification. `?open=residence` rides along. */
export default function PaymentsAlias() {
    return <RouteAlias to={VERIFICATION_HREF} />
}
