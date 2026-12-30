// The year ends at midnight in Argentina and Brazil, so a New Year's Eve dinner still counts.
export const YEAR_END = Date.UTC(2027, 0, 1, 3)
// Home discovery ends after January. Keep old links usable for 2026 members.
export const ENTRY_END = Date.UTC(2027, 1, 1, 3)

export function eligibleForWrapped(createdAt?: Date | string) {
    return !!createdAt && new Date(createdAt).getTime() < YEAR_END
}

export function showWrappedReplay(createdAt?: Date | string, now = Date.now()) {
    return eligibleForWrapped(createdAt) && now >= Date.UTC(2026, 11, 1)
}

export function showWrappedEntry(createdAt?: Date | string, now = Date.now()) {
    return showWrappedReplay(createdAt, now) && now < ENTRY_END
}
