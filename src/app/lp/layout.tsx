import { type Metadata } from 'next'
import { landingMetadata } from '@/lib/seo/landing'

// /lp is an alias for the English landing page: same title, description and
// card. Its canonical is / and it claims no hreflang set of its own.
export const metadata: Metadata = { ...landingMetadata('en'), alternates: { canonical: '/' } }

export default function LpLayout({ children }: { children: React.ReactNode }) {
    return children
}
