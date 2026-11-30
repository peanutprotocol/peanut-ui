import TIER_0_STICKER from '@/assets/badges/tier-0.webp'
import TIER_1_STICKER from '@/assets/badges/tier-1.webp'
import TIER_2_STICKER from '@/assets/badges/tier-2.webp'

// mirrors TIERS in peanut-api-ts src/points/constants.ts: calculateTier caps at 2,
// and tier 3 has been off since oct 2025, so its sticker does not ship
const TOP_TIER = 2
export const TIER_THRESHOLDS = [0, 1_000, 10_000] as const

const TIER_STICKERS = [TIER_0_STICKER, TIER_1_STICKER, TIER_2_STICKER]

export const getTierSticker = (tier: number) => TIER_STICKERS[Math.min(Math.max(tier, 0), TOP_TIER)]

export const isTopTier = (tier: number) => tier >= TOP_TIER

/**
 * fill percent of the bar to the next tier. the ratio is eased with pow 0.6 so
 * early points show on the bar.
 */
export const getTierProgressPercent = (totalPoints: number, nextTierThreshold: number): number =>
    Math.pow(Math.min(1, nextTierThreshold > 0 ? totalPoints / nextTierThreshold : 0), 0.6) * 100
