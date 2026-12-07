'use client'

import { useQuery } from '@tanstack/react-query'
import { AVATAR_ART } from '@/constants/query.consts'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'
import type { AvatarArtUrls } from './avatar.utils'

const NO_ART: AvatarArtUrls = {}

const avatarArtDecoder = customDecoder<AvatarArtUrls>('GET /avatars/art', (body) =>
    isRecord(body) ? (body as AvatarArtUrls) : null
)

/**
 * The API's avatar art map (GET /avatars/art), fetched once per session. Every
 * failure reads as an empty map, so the bundled art renders: an API without
 * the route answers 404, one without an art bucket answers `{}`. Urls are
 * checked where they are used (`servedAvatarArt`), not here.
 */
async function getAvatarArt(): Promise<AvatarArtUrls> {
    try {
        const response = await apiFetch('/avatars/art', {
            method: 'GET',
            includeAuth: false,
            // a 404 from an older API is expected: no Sentry issue for it
            callerReportsFailures: true,
        })
        if (!response.ok) return NO_ART
        const decoded = await decodeApiResponse(response, avatarArtDecoder, {
            route: 'GET /avatars/art',
            fallbackMessage: 'Failed to load avatar art',
        })
        return decoded.ok ? decoded.data : NO_ART
    } catch {
        return NO_ART
    }
}

/**
 * The map once the request has settled, null before. getAvatarArt never
 * throws, so a failed request settles as {} too. For a one-shot decision that
 * must not be made on the empty map of a cold load.
 */
export function useSettledAvatarArt(): AvatarArtUrls | null {
    const { data } = useQuery({
        queryKey: [AVATAR_ART],
        queryFn: getAvatarArt,
        // new art lands with an API deploy; an hour-old map only means bundled art meanwhile
        staleTime: 60 * 60 * 1000,
        gcTime: Infinity,
    })
    return data ?? null
}

export function useAvatarArt(): AvatarArtUrls {
    return useSettledAvatarArt() ?? NO_ART
}
