import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { generateMetadata as generateMeta } from '@/app/metadata'
import { LandingPageShell } from '@/components/LandingPage/LandingPageShell'
import Footer from '@/components/LandingPage/Footer'
import MerchantLandingPage from './MerchantLandingPage'
import { MERCHANTS, MERCHANT_SLUGS } from '@/data/merchants'
import { socialPreview } from '@/features/social-preview/social-preview'

export function generateStaticParams() {
    return MERCHANT_SLUGS.map((slug) => ({ slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params
    if (!Object.hasOwn(MERCHANTS, slug)) return {}
    // I3 and its title "{merchant} × Peanut"; the helper keeps canonical, og:url and the app banner
    const preview = socialPreview({ kind: 'merchant', slug })
    const meta = generateMeta({
        title: preview.title as string,
        description: preview.description as string,
        canonical: `/m/${slug}`,
    })
    return { ...meta, openGraph: { ...meta.openGraph, ...preview.openGraph }, twitter: preview.twitter }
}

export default async function MerchantPage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    const merchant = MERCHANTS[slug]
    if (!merchant) notFound()

    return (
        <LandingPageShell>
            <MerchantLandingPage merchant={merchant} />
            <Footer />
        </LandingPageShell>
    )
}
