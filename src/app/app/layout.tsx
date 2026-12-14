import { type Metadata } from 'next'
import { socialPreview } from '@/features/social-preview/social-preview'

// Every paid-ad go-link lands on /app, so it carries its own card (I5) instead
// of the site default. The page is a client component; its metadata lives here.
export const metadata: Metadata = {
    ...socialPreview({ kind: 'app' }),
    robots: { index: false, follow: false },
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
    return children
}
