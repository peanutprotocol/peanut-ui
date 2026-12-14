import PaymentLayoutWrapper from '@/app/[...recipient]/payment-layout-wrapper'
import { socialPreview } from '@/features/social-preview/social-preview'
import { loadProfileSubject } from '@/features/social-preview/subjects/profile'
import { type Metadata } from 'next'

// the profile card (P) of the person this link requests money from, in their language
export async function generateMetadata({ params }: { params: Promise<{ username: string[] }> }): Promise<Metadata> {
    const { username } = await params
    return socialPreview(await loadProfileSubject(username?.[0] ?? ''))
}

export default function DirectRequestLayout({ children }: { children: React.ReactNode }) {
    return <PaymentLayoutWrapper>{children}</PaymentLayoutWrapper>
}
