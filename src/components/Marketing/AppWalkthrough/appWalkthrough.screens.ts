import type { StaticImageData } from 'next/image'
import qrArgentina1En from '@/assets/app-walkthrough/qr-argentina-1.en.webp'
import qrArgentina1Es419 from '@/assets/app-walkthrough/qr-argentina-1.es-419.webp'
import qrArgentina1EsAr from '@/assets/app-walkthrough/qr-argentina-1.es-AR.webp'
import qrArgentina1PtBr from '@/assets/app-walkthrough/qr-argentina-1.pt-BR.webp'
import qrArgentina2En from '@/assets/app-walkthrough/qr-argentina-2.en.webp'
import qrArgentina2Es419 from '@/assets/app-walkthrough/qr-argentina-2.es-419.webp'
import qrArgentina2EsAr from '@/assets/app-walkthrough/qr-argentina-2.es-AR.webp'
import qrArgentina2PtBr from '@/assets/app-walkthrough/qr-argentina-2.pt-BR.webp'
import qrArgentina3En from '@/assets/app-walkthrough/qr-argentina-3.en.webp'
import qrArgentina3Es419 from '@/assets/app-walkthrough/qr-argentina-3.es-419.webp'
import qrArgentina3EsAr from '@/assets/app-walkthrough/qr-argentina-3.es-AR.webp'
import qrArgentina3PtBr from '@/assets/app-walkthrough/qr-argentina-3.pt-BR.webp'
import pixBrazil1En from '@/assets/app-walkthrough/pix-brazil-1.en.webp'
import pixBrazil1Es419 from '@/assets/app-walkthrough/pix-brazil-1.es-419.webp'
import pixBrazil1EsAr from '@/assets/app-walkthrough/pix-brazil-1.es-AR.webp'
import pixBrazil1PtBr from '@/assets/app-walkthrough/pix-brazil-1.pt-BR.webp'
import pixBrazil2En from '@/assets/app-walkthrough/pix-brazil-2.en.webp'
import pixBrazil2Es419 from '@/assets/app-walkthrough/pix-brazil-2.es-419.webp'
import pixBrazil2EsAr from '@/assets/app-walkthrough/pix-brazil-2.es-AR.webp'
import pixBrazil2PtBr from '@/assets/app-walkthrough/pix-brazil-2.pt-BR.webp'
import pixBrazil3En from '@/assets/app-walkthrough/pix-brazil-3.en.webp'
import pixBrazil3Es419 from '@/assets/app-walkthrough/pix-brazil-3.es-419.webp'
import pixBrazil3EsAr from '@/assets/app-walkthrough/pix-brazil-3.es-AR.webp'
import pixBrazil3PtBr from '@/assets/app-walkthrough/pix-brazil-3.pt-BR.webp'
import bankAccounts1En from '@/assets/app-walkthrough/bank-accounts-1.en.webp'
import bankAccounts1Es419 from '@/assets/app-walkthrough/bank-accounts-1.es-419.webp'
import bankAccounts1EsAr from '@/assets/app-walkthrough/bank-accounts-1.es-AR.webp'
import bankAccounts1PtBr from '@/assets/app-walkthrough/bank-accounts-1.pt-BR.webp'
import bankAccounts2En from '@/assets/app-walkthrough/bank-accounts-2.en.webp'
import bankAccounts2Es419 from '@/assets/app-walkthrough/bank-accounts-2.es-419.webp'
import bankAccounts2EsAr from '@/assets/app-walkthrough/bank-accounts-2.es-AR.webp'
import bankAccounts2PtBr from '@/assets/app-walkthrough/bank-accounts-2.pt-BR.webp'
import bankAccounts3En from '@/assets/app-walkthrough/bank-accounts-3.en.webp'
import bankAccounts3Es419 from '@/assets/app-walkthrough/bank-accounts-3.es-419.webp'
import bankAccounts3EsAr from '@/assets/app-walkthrough/bank-accounts-3.es-AR.webp'
import bankAccounts3PtBr from '@/assets/app-walkthrough/bank-accounts-3.pt-BR.webp'
import type { Locale } from '@/i18n/types'
import type { AppWalkthroughFlow } from './appWalkthrough.types'

/**
 * Real app screens with sample data, one per step and locale, from
 * scripts/capture-walkthrough-screens.mjs. The exchange rates on them are the
 * real rates of CAPTURED_ON, and the page prints that date: change it with
 * every recapture. Simplified Chinese pages show the English screens.
 */
export const CAPTURED_ON = '2026-12-22'

export const WALKTHROUGH_SCREENS: Record<AppWalkthroughFlow, readonly Record<Locale, StaticImageData>[]> = {
    'qr-argentina': [
        {
            en: qrArgentina1En,
            'es-419': qrArgentina1Es419,
            'es-ar': qrArgentina1EsAr,
            'pt-br': qrArgentina1PtBr,
            'zh-hans': qrArgentina1En,
        },
        {
            en: qrArgentina2En,
            'es-419': qrArgentina2Es419,
            'es-ar': qrArgentina2EsAr,
            'pt-br': qrArgentina2PtBr,
            'zh-hans': qrArgentina2En,
        },
        {
            en: qrArgentina3En,
            'es-419': qrArgentina3Es419,
            'es-ar': qrArgentina3EsAr,
            'pt-br': qrArgentina3PtBr,
            'zh-hans': qrArgentina3En,
        },
    ],
    'pix-brazil': [
        {
            en: pixBrazil1En,
            'es-419': pixBrazil1Es419,
            'es-ar': pixBrazil1EsAr,
            'pt-br': pixBrazil1PtBr,
            'zh-hans': pixBrazil1En,
        },
        {
            en: pixBrazil2En,
            'es-419': pixBrazil2Es419,
            'es-ar': pixBrazil2EsAr,
            'pt-br': pixBrazil2PtBr,
            'zh-hans': pixBrazil2En,
        },
        {
            en: pixBrazil3En,
            'es-419': pixBrazil3Es419,
            'es-ar': pixBrazil3EsAr,
            'pt-br': pixBrazil3PtBr,
            'zh-hans': pixBrazil3En,
        },
    ],
    'bank-accounts': [
        {
            en: bankAccounts1En,
            'es-419': bankAccounts1Es419,
            'es-ar': bankAccounts1EsAr,
            'pt-br': bankAccounts1PtBr,
            'zh-hans': bankAccounts1En,
        },
        {
            en: bankAccounts2En,
            'es-419': bankAccounts2Es419,
            'es-ar': bankAccounts2EsAr,
            'pt-br': bankAccounts2PtBr,
            'zh-hans': bankAccounts2En,
        },
        {
            en: bankAccounts3En,
            'es-419': bankAccounts3Es419,
            'es-ar': bankAccounts3EsAr,
            'pt-br': bankAccounts3PtBr,
            'zh-hans': bankAccounts3En,
        },
    ],
}
