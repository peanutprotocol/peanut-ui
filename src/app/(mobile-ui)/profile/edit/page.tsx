import RouteAlias from '@/components/Global/RouteAlias'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'

export default function LegacyProfileRoute() {
    return <RouteAlias to={VERIFICATION_HREF} />
}
