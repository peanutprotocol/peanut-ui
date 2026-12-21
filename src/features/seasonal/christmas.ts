// christmas seasonal theme window (UTC-3, matching REFERRAL_V3_SIGNUP_BEFORE)
export const CHRISTMAS_THEME_FROM = '2026-12-15T00:00:00-03:00'
export const CHRISTMAS_THEME_BEFORE = '2027-01-08T00:00:00-03:00'

const CHRISTMAS_THEME_FROM_MS = Date.parse(CHRISTMAS_THEME_FROM)
const CHRISTMAS_THEME_BEFORE_MS = Date.parse(CHRISTMAS_THEME_BEFORE)

export function isChristmasThemeActive(now: number = Date.now()): boolean {
    return now >= CHRISTMAS_THEME_FROM_MS && now < CHRISTMAS_THEME_BEFORE_MS
}

// returns the next window boundary timestamp so open pages can flip at start or sunset without a reload
export function nextChristmasThemeBoundaryMs(now: number = Date.now()): number | null {
    if (now < CHRISTMAS_THEME_FROM_MS) return CHRISTMAS_THEME_FROM_MS
    if (now < CHRISTMAS_THEME_BEFORE_MS) return CHRISTMAS_THEME_BEFORE_MS
    return null
}
