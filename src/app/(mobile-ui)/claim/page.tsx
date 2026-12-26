import { Claim } from '@/components/Claim'
import { socialPreview } from '@/features/social-preview/social-preview'
import { loadClaimSubject } from '@/features/social-preview/subjects/claim'
import { type Metadata } from 'next'

// Claim previews are resolved per-request from the link's query params, so the
// page must render dynamically on the web. The native (Capacitor static-export)
// build strips this export — scripts/native-build.js replaces this file with a
// metadata-free stub at build time, so SSR-only concerns never reach native.
export const dynamic = 'force-dynamic'

// the send link's card (M3 open, M4 collected), in the sender's language
export async function generateMetadata({
    searchParams,
}: {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}): Promise<Metadata> {
    return socialPreview(await loadClaimSubject(await searchParams))
}

export default function ClaimPage() {
    return <Claim />
}
