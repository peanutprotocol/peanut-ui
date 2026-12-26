import type { Metadata } from 'next'
import { generateMetadata as generateMeta } from '@/app/metadata'
import type { StarLpMetadataInput } from './starLp.types'

/**
 * Page metadata for a star LP: canonical path and the page's own headline
 * card (so a shared link shows the page's promise, not the generic site card).
 * Indexing follows the root layout's production/preview policy.
 */
export function starLpMetadata({ title, description, path, card }: StarLpMetadataInput): Metadata {
    return generateMeta({ title, description, canonical: path, dynamicOg: true, card })
}
