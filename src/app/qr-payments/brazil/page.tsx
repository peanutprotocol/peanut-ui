import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { QrBrazilLanding } from '@/components/Marketing/StarLp/pages/QrBrazilLanding'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'

// Cached for five minutes, the rate snapshot's own clock (STAR_LP_FX_REVALIDATE_S; Next needs a literal here).
// After a quiet spell the first visitor can get older HTML, so every rate on the page goes through
// useFreshStarLpFx, which drops one that has aged out.
export const revalidate = 300

export const metadata = starLpMetadata({
    title: 'Pay Pix in Brazil Without a CPF | Peanut',
    description:
        'Pay Pix QR codes and Pix keys in Brazil without a CPF or Brazilian bank account. Verify once with your passport, add digital dollars, and scan at checkout.',
    card: {
        chip: 'QR payments',
        pre: 'No CPF?',
        kicker: 'NO PROBLEM',
        line: 'Pay shops and people with Pix in Brazil, from your dollars.',
        art: 'qr-brazil-pay',
    },
    path: STAR_LP_ROUTES.qrBrazil,
})

export default function Page() {
    return (
        <StarLpPage marketingPage="qr-brazil">
            <QrBrazilLanding />
        </StarLpPage>
    )
}
