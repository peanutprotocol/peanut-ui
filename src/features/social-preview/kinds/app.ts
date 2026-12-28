import { resolveCardStrings } from '../strings'
import type { CardResult } from '../types'

// /app is English only, so these strings are constants, not catalog keys: the
// catalog parity test wants every key in every locale (plan section 3.1).
const TITLE = 'Get the Peanut app'
const INTRO = 'Peanut for iPhone and Android'
const KICKER: [string, string] = ['GET THE', 'APP']

/** I5, the card of /app, where every paid-ad go-link lands (bug 4). */
export function appCard(): CardResult {
    const footer = resolveCardStrings('default', 'en').strings.common.footer
    return {
        spec: { v: 1, audience: 'page', locale: 'en', alt: TITLE, t: 'app', intro: INTRO, kicker: KICKER, footer },
        title: TITLE,
        description: footer,
        ogType: 'website',
    }
}
