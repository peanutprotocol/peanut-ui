import type { IUserProfile, ResidenceProfile } from '@/interfaces/interfaces'

/** Only the transport adapter knows the old fields, for API rollout and old fixtures. */
export interface LegacyResidence {
    verified?: string | null
    declared?: string | null
    declaredSecond?: string | null
    pending?: string | null
    pendingSecond?: string | null
    pendingStatus?: string | null
    pendingRequestedAt?: string | null
}
export type UserProfileWire = Omit<IUserProfile, 'residence'> & { residence?: ResidenceProfile | LegacyResidence }

export function normalizeResidence(
    value: ResidenceProfile | LegacyResidence | undefined
): ResidenceProfile | undefined {
    if (!value) return undefined
    if (
        'secondaryDeclaredCountry' in value ||
        (value.verified && typeof value.verified === 'object') ||
        (value.declared && typeof value.declared === 'object')
    )
        return value as ResidenceProfile
    const legacy = value as LegacyResidence
    const verified = legacy.verified?.trim() || null
    const declared = legacy.pending?.trim() || legacy.declared?.trim() || null
    const pendingStatus = legacy.pendingStatus
    const status =
        pendingStatus === 'COLLECTING' ||
        pendingStatus === 'REVIEW_PENDING' ||
        pendingStatus === 'REJECTED' ||
        pendingStatus === 'BLOCKED'
            ? pendingStatus
            : 'UNVERIFIED'
    return {
        verified: verified
            ? {
                  country: verified,
                  status: legacy.pending && !['REJECTED', 'BLOCKED'].includes(status) ? 'CHANGE_REQUESTED' : 'VERIFIED',
                  updatedAt: null,
              }
            : null,
        declared:
            declared && (declared !== verified || legacy.pending)
                ? {
                      country: declared,
                      status,
                      updatedAt: legacy.pendingRequestedAt ?? null,
                      secondCountry: legacy.pending ? (legacy.pendingSecond ?? null) : (legacy.declaredSecond ?? null),
                  }
                : null,
        ...(legacy.declaredSecond !== undefined && { secondaryDeclaredCountry: legacy.declaredSecond }),
    }
}

export function normalizeUserProfile(value: UserProfileWire): IUserProfile {
    return { ...value, residence: normalizeResidence(value.residence) }
}

/** The country the verification provider approved. Only support changes it. */
export function approvedResidenceCountry(residence: ResidenceProfile | null | undefined): string | null {
    return residence?.verified?.country ?? null
}

/**
 * Only support changes the residence: an approved one, or one the API marks support-only (an approval
 * that is missing, ended or only at the verification provider). The API refuses the editor's write then.
 */
export function residenceSupportOnly(residence: ResidenceProfile | null | undefined): boolean {
    return !!residence?.verified?.country || residence?.supportOnly === true
}

/**
 * A move support opened: waiting for the user's document, under review once the provider has it, or
 * refused after the provider said no.
 */
export interface ResidenceMove {
    country: string
    state: 'waiting' | 'in_review' | 'refused'
}

export function residenceMoveOf(residence: ResidenceProfile | null | undefined): ResidenceMove | null {
    const approved = residence?.verified?.country
    const target = residence?.declared?.country
    if (!approved || !target || target === approved) return null
    const status = residence.declared?.status
    if (residence.verified?.status === 'CHANGE_REQUESTED')
        return { country: target, state: status === 'REVIEW_PENDING' ? 'in_review' : 'waiting' }
    return status === 'REJECTED' || status === 'BLOCKED' ? { country: target, state: 'refused' } : null
}
