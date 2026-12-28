import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { SelfCustodyLanding } from '@/components/Marketing/StarLp/pages/SelfCustodyLanding'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'

export const metadata = starLpMetadata({
    title: 'Your money, your key | Peanut',
    description: 'Your balance sits in your own account, and sending from it needs your passkey.',
    card: {
        chip: 'Self-custody',
        pre: 'Your money.',
        kicker: 'ONLY YOU',
        line: 'can send it. Sending needs your passkey.',
        art: 'self-custody-home',
    },
    path: STAR_LP_ROUTES.selfCustody,
})

export default function Page() {
    return (
        <StarLpPage marketingPage="self-custody">
            <SelfCustodyLanding />
        </StarLpPage>
    )
}
