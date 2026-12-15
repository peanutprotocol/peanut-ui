// Copy for the page behind the Palermo poster QR codes (peanut.me/go/palermo/<n>), in every
// landing-page locale. es-AR is the approved wording; each es-AR line carries its English meaning.
// Copy rules: mono engineering/ui/creator-pages.md.
import type { Locale } from '@/i18n/types'

const ES_AR = {
    // "Peanut is not a bank." What a screen reader hears for the headline below.
    notABank: 'Peanut no es un banco.',
    headline: {
        // "It is not a" (small caps line on the black strip)
        lead: 'No es un',
        // "bank" (the one Knerd word)
        word: 'banco',
    },
    // "Peanut" (alt text of the logo)
    logoAlt: 'Peanut',
    // "It's your money, in dollars."
    line: 'Es tu plata, en dólares.',
    cta: {
        // "Open in the App Store"
        ios: 'Abrir en el App Store',
        // "Open in Google Play"
        android: 'Abrir en Google Play',
        // "Download Peanut"
        other: 'Bajar Peanut',
    },
}

export type PalermoBankCopy = typeof ES_AR

export const PALERMO_BANK_COPY: Record<Locale, PalermoBankCopy> = {
    'es-ar': ES_AR,
    'es-419': {
        notABank: 'Peanut no es un banco.',
        headline: { lead: 'No es un', word: 'banco' },
        logoAlt: 'Peanut',
        line: 'Es tu dinero, en dólares.',
        cta: { ios: 'Abrir en la App Store', android: 'Abrir en Google Play', other: 'Descargar Peanut' },
    },
    en: {
        notABank: 'Peanut is not a bank.',
        headline: { lead: 'Not a', word: 'bank' },
        logoAlt: 'Peanut',
        line: 'It’s your money, in dollars.',
        cta: { ios: 'Open in the App Store', android: 'Open in Google Play', other: 'Download Peanut' },
    },
    'zh-hans': {
        notABank: 'Peanut 不是银行。',
        headline: { lead: '不是', word: '银行' },
        logoAlt: 'Peanut',
        line: '这是你的钱，以美元计价。',
        cta: { ios: '在 App Store 中打开', android: '在 Google Play 中打开', other: '下载 Peanut' },
    },
    'pt-br': {
        notABank: 'O Peanut não é um banco.',
        headline: { lead: 'Não é um', word: 'banco' },
        logoAlt: 'Peanut',
        line: 'É o seu dinheiro, em dólares.',
        cta: { ios: 'Abrir na App Store', android: 'Abrir no Google Play', other: 'Baixar o Peanut' },
    },
}
