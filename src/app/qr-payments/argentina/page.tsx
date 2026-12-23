import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { QrArgentinaLanding } from '@/components/Marketing/StarLp/pages/QrArgentinaLanding'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'

// Cached for five minutes, the rate snapshot's own clock (STAR_LP_FX_REVALIDATE_S; Next needs a literal here).
// After a quiet spell the first visitor can get older HTML, so every rate on the page goes through
// useFreshStarLpFx, which drops one that has aged out.
export const revalidate = 300

export const metadata = starLpMetadata({
    title: 'Pay Mercado Pago QRs Without a DNI | Peanut',
    description:
        'Pay Mercado Pago QR codes in Argentina with your passport — no DNI or local bank account required. Add digital dollars, see the live peso rate, and scan.',
    card: {
        chip: 'QR payments',
        pre: 'No DNI?',
        kicker: 'NO PROBLEM',
        line: 'Pay Mercado Pago QRs in Argentina with your passport.',
        art: 'mercado-pago',
    },
    path: STAR_LP_ROUTES.qrArgentina,
})

export default function Page() {
    return (
        <StarLpPage marketingPage="qr-argentina">
            <QrArgentinaLanding />
        </StarLpPage>
    )
}
