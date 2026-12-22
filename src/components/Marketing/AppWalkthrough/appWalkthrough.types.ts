import type { Locale } from '@/i18n/types'

export type AppWalkthroughFlow = 'qr-argentina' | 'pix-brazil' | 'bank-accounts'

export interface AppWalkthroughProps {
    /** Authored in MDX, so an unknown value can arrive here. */
    flow: AppWalkthroughFlow
    /** Section heading. Defaults to "See it in the app" in the page's language. */
    title?: string
    /** Injected by createMdxComponents — never authored in MDX. */
    locale?: Locale
}
