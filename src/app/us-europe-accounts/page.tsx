import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { UsEuAccountsLanding } from '@/components/Marketing/StarLp/pages/UsEuAccountsLanding'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'

// Cached for five minutes, the rate snapshot's own clock (STAR_LP_FX_REVALIDATE_S; Next needs a literal here).
// After a quiet spell the first visitor can get older HTML, so every rate on the page goes through
// useFreshStarLpFx, which drops one that has aged out.
export const revalidate = 300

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
