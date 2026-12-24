// Home discovery ends after January. Keep old links usable for 2026 members.
const YEAR_END = Date.UTC(2027, 0, 1)

export function eligibleForWrapped(createdAt?: Date | string) {
    return !!createdAt && new Date(createdAt).getTime() < YEAR_END
}

export function showWrappedReplay(createdAt?: Date | string, now = Date.now()) {
    return eligibleForWrapped(createdAt) && now >= Date.UTC(2026, 11, 1)
}

export function showWrappedEntry(createdAt?: Date | string, now = Date.now()) {
    return showWrappedReplay(createdAt, now) && now < Date.UTC(2027, 1, 1)
}
