import RouteAlias from '@/components/Global/RouteAlias'
import { VERIFICATION_ACCOUNTS_HREF } from '@/features/verification/verificationRoutes'

/** Retired with TASK-25133: the accounts list is the Accounts drawer on Verification. */
export default function AccountsAlias() {
    return <RouteAlias to={VERIFICATION_ACCOUNTS_HREF} />
}
