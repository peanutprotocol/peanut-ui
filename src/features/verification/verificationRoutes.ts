import type { DrawerSubject, VerificationDrawer } from './verificationDrawerParams'

/** The Verification screen (TASK-25133, spec 4.3). Plain constants, so a server page can link here too. */
export const VERIFICATION_HREF = '/settings/verification'

/** The href query that opens a drawer, for links built outside React (aliases, pushes, rows). */
export function verificationDrawerQuery(drawer: VerificationDrawer, subject?: DrawerSubject): string {
    return `verification=${drawer}${subject ? `&verificationFor=${subject}` : ''}`
}

/** Verification with one drawer open. */
export const verificationHref = (drawer: VerificationDrawer, subject?: DrawerSubject) =>
    `${VERIFICATION_HREF}?${verificationDrawerQuery(drawer, subject)}`

/** The card screen: it holds the card's own step, as Home's card task and the card drawer's step lead there. */
export const CARD_HREF = '/card'

/** Verification with the Accounts drawer open: where `/profile/accounts` leads now. */
export const VERIFICATION_ACCOUNTS_HREF = verificationHref('accounts')
