import fs from 'fs'
import path from 'path'
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { TierInfo } from '@/services/services.types'
import { PointsTierCard } from '../PointsTierCard'
import { TIER_THRESHOLDS, getNextTier, getTierProgressPercent } from '../tier.utils'

const tierInfo = (overrides: Partial<TierInfo>): TierInfo => ({
    userId: 'u1',
    directPoints: 0,
    transitivePoints: 0,
    totalPoints: 0,
    currentTier: 0,
    nextTierThreshold: 1_000,
    pointsToNextTier: 1_000,
    ...overrides,
})

const barFill = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[style*="width"]')?.style.width ?? null

describe('PointsTierCard', () => {
    it('tier 0: the tier 0 sticker, the total, the bar to tier 1 and the points to go', () => {
        const { container } = renderWithIntl(
            <PointsTierCard tierInfo={tierInfo({ totalPoints: 100, currentTier: 0, pointsToNextTier: 900 })} />
        )

        expect(screen.getByAltText('Tier 0')).toBeInTheDocument()
        expect(screen.getByText('100 points')).toBeInTheDocument()
        expect(screen.getByAltText('Tier 1')).toBeInTheDocument()
        expect(screen.getByText('900 points to next tier')).toBeInTheDocument()
        // eased: (100 / 1,000)^0.6 is about 25 %
        expect(parseFloat(barFill(container)!)).toBeCloseTo(25.1, 0)
    })

    it('tier 1: shortens the total and points the bar at tier 2', () => {
        renderWithIntl(
            <PointsTierCard
                tierInfo={tierInfo({
                    totalPoints: 9_200,
                    currentTier: 1,
                    nextTierThreshold: 10_000,
                    pointsToNextTier: 800,
                })}
            />
        )

        expect(screen.getByAltText('Tier 1')).toBeInTheDocument()
        expect(screen.getByText('9.2K points')).toBeInTheDocument()
        expect(screen.getByAltText('Tier 2')).toBeInTheDocument()
        expect(screen.getByText('800 points to next tier')).toBeInTheDocument()
    })

    it('tier 2 is the top: sticker and number only, no bar, no next tier', () => {
        const { container } = renderWithIntl(
            <PointsTierCard
                tierInfo={tierInfo({
                    totalPoints: 12_400,
                    currentTier: 2,
                    // what GET /points sends at the top tier; TierInfo still types these as numbers
                    nextTierThreshold: null as unknown as number,
                    pointsToNextTier: null as unknown as number,
                })}
            />
        )

        expect(screen.getByAltText('Tier 2')).toBeInTheDocument()
        expect(screen.getByText('12K points')).toBeInTheDocument()
        expect(screen.queryByAltText('Tier 3')).not.toBeInTheDocument()
        expect(screen.queryByText(/to next tier/)).not.toBeInTheDocument()
        expect(barFill(container)).toBeNull()
    })

    it('says "1 point" for one point', () => {
        renderWithIntl(<PointsTierCard tierInfo={tierInfo({ totalPoints: 1, pointsToNextTier: 999 })} />)

        expect(screen.getByText('1 point')).toBeInTheDocument()
    })
})

describe('tier.utils', () => {
    it('keeps three tiers at 0, 1,000 and 10,000 points', () => {
        expect(TIER_THRESHOLDS).toEqual([0, 1_000, 10_000])
    })

    it('ships no tier 3 sticker: no file, and no import in the tier module', () => {
        const badgesDir = path.join(__dirname, '../../../assets/badges')
        expect(fs.existsSync(path.join(badgesDir, 'tier-2.webp'))).toBe(true)
        expect(fs.existsSync(path.join(badgesDir, 'tier-3.webp'))).toBe(false)
        const source = fs.readFileSync(path.join(__dirname, '../tier.utils.ts'), 'utf8')
        expect(source).toMatch(/tier-2\.webp/)
        expect(source).not.toMatch(/tier-?3/)
    })

    it('has no next tier at the top, or when the api sends none', () => {
        expect(getNextTier({ currentTier: 2, nextTierThreshold: null, pointsToNextTier: null })).toBeNull()
        expect(getNextTier({ currentTier: 1, nextTierThreshold: null, pointsToNextTier: null })).toBeNull()
        expect(getNextTier({ currentTier: 1, nextTierThreshold: 10_000, pointsToNextTier: 800 })).toEqual({
            tier: 2,
            threshold: 10_000,
            pointsToGo: 800,
        })
    })

    it('fills the bar from 0 to 100', () => {
        expect(getTierProgressPercent(0, 1_000)).toBe(0)
        expect(getTierProgressPercent(1_000, 1_000)).toBe(100)
        expect(getTierProgressPercent(5, 0)).toBe(0)
    })
})
