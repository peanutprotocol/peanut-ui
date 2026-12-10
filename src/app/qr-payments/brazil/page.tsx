import { StarLpPage } from '@/components/Marketing/StarLp/StarLpPage'
import { QrBrazilLanding } from '@/components/Marketing/StarLp/pages/QrBrazilLanding'
import { STAR_LP_ROUTES } from '@/components/Marketing/StarLp/starLp.consts'
import { starLpMetadata } from '@/components/Marketing/StarLp/starLpMetadata'

// Render per request so a cached page never shows an old rate as today's.
// The /fx/rate fetch keeps its own 300 s Data Cache, so API load is unchanged.
export const dynamic = 'force-dynamic'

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
