import RouteAlias from '@/components/Global/RouteAlias'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'

export default function LegacyProfileRoute() {
    return <RouteAlias to="/settings" queryRedirect={{ key: 'open', value: 'residence', to: VERIFICATION_HREF }} />
}
