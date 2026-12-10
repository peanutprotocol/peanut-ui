import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { UsEuAccountsLanding } from '@/components/Marketing/StarLp/pages/UsEuAccountsLanding'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'

// Render per request so a cached page never shows an old rate as today's.
// The /fx/rate fetch keeps its own 300 s Data Cache, so API load is unchanged.
export const dynamic = 'force-dynamic'

export const metadata = starLpMetadata({
    title: 'USD & EUR Virtual Accounts | Peanut',
    description:
        'Open US ACH account details and a European SEPA IBAN in your name so clients and platforms in the US and Europe can pay you directly into digital dollars.',
    card: {
        chip: 'Accounts',
        pre: 'Get paid from',
        kicker: 'US AND EUROPE',
        line: 'US account details and a euro IBAN.',
        art: 'us-eu-details-usd',
    },
    path: STAR_LP_ROUTES.usEuAccounts,
})

export default function Page() {
    return (
        <StarLpPage marketingPage="us-europe-accounts">
            <UsEuAccountsLanding />
        </StarLpPage>
    )
}
