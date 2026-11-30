import RouteAlias from '@/components/Global/RouteAlias'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'

/** Retired with TASK-25133: Profile is the Personal details of Verification. `?open=residence` rides along. */
export default function SettingsDetailsAlias() {
    return <RouteAlias to={VERIFICATION_HREF} />
}
