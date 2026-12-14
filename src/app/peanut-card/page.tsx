import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { PeanutCardLanding } from '@/components/Marketing/StarLp/pages/PeanutCardLanding'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'

export const metadata = starLpMetadata({
    title: 'Peanut Card in US dollars | Peanut',
    description:
        'Spend your digital dollar balance with a virtual Peanut Card accepted wherever Visa is accepted, with Apple Pay and Google Pay where available. Approval required.',
    card: {
        chip: 'Card',
        pre: 'Tap in pink.',
        kicker: 'PEANUT CARD',
        line: 'A Visa card in US dollars',
        art: 'peanut-card-hand',
    },
    path: STAR_LP_ROUTES.peanutCard,
})

export default function Page() {
    return (
        <StarLpPage siteDirectory={false} localeSwitcher={false}>
            <PeanutCardLanding />
        </StarLpPage>
    )
}
