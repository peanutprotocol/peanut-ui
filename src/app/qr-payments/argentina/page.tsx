import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { QrArgentinaLanding } from '@/components/Marketing/StarLp/pages/QrArgentinaLanding'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'

// Render per request so a cached page never shows an old rate as today's.
// The /fx/rate fetch keeps its own 300 s Data Cache, so API load is unchanged.
export const dynamic = 'force-dynamic'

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
