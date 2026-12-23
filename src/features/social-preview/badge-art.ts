import { safeBadgeIconUrl } from '@/components/Badges/badge.utils'
import { PEANUT_API_URL } from '@/constants/general.consts'
import type { BadgeArtKey } from './types'

/*
 * Badge art for the badge card (I4). The API serves it at /badges/art/<file>;
 * the card carries only the file name, so the image route can ask no other
 * host. Satori draws only SVG and PNG: a badge without such a file keeps the
 * plain invite card.
 */

const ART_ROUTE = `${PEANUT_API_URL}/badges/art/`
const DRAWABLE = /\.(?:svg|png)$/

/** The art key of a badge icon the API serves, or null when the card cannot draw it. */
export function badgeArtKey(iconUrl: string | null | undefined): BadgeArtKey | null {
    const url = safeBadgeIconUrl(iconUrl)
    return url && DRAWABLE.test(url) ? `badge:${url.slice(ART_ROUTE.length)}` : null
}

/** Where the API serves the art, checked again because the key arrives in an image address. */
export function badgeArtUrl(key: BadgeArtKey): string | null {
    const url = `${ART_ROUTE}${key.slice('badge:'.length)}`
    return badgeArtKey(url) === key ? url : null
}
