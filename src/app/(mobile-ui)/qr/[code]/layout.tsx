import { type Metadata } from 'next'
import { socialPreview } from '@/features/social-preview/social-preview'

// A printed Peanut QR code shared as a link: the site default card, never indexed.
export const metadata: Metadata = {
    ...socialPreview({ kind: 'default' }),
    robots: { index: false, follow: false },
}

export default function QrCodeLayout({ children }: { children: React.ReactNode }) {
    return children
}
