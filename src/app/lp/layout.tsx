import { type Metadata } from 'next'
import { DEFAULT_LOCALE } from '@/i18n/types'
import { landingMetadata } from '@/lib/seo/landing'

// /lp is an alias for the root landing page: the same title, description and preview as /, with
// the canonical pointing to / and no hreflang set of its own.
export const metadata: Metadata = { ...landingMetadata(DEFAULT_LOCALE), alternates: { canonical: '/' } }

export default function LpLayout({ children }: { children: React.ReactNode }) {
    return children
}
