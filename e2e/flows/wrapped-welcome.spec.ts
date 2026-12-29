import { expect, test, type Page } from '@playwright/test'
import { fixtureHref } from '../../src/dev/fixtures/active'
import { FIXTURES } from '../../src/dev/fixtures/registry'
import { blockExternal, HIDE_FIXTURE_BANNER_CSS, seenOnceModals } from '../shots/fixture-page'

async function open(page: Page, fixture: string) {
    await blockExternal(page, fixture)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(seenOnceModals, 'DE')
    await page.goto(fixtureHref(FIXTURES[fixture].route, fixture), { waitUntil: 'domcontentloaded' })
    await page.addStyleTag({ content: HIDE_FIXTURE_BANNER_CSS })
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function unwrap(page: Page) {
    const hold = button(page, 'Hold to shake').last()
    await expect(hold).toBeVisible({ timeout: 45_000 })
    await hold.focus()
    await page.keyboard.down('Space')
    try {
        await expect(page.locator('[data-scene=gift]')).toHaveCount(0)
    } finally {
        await page.keyboard.up('Space')
    }
}

/** Home offers the gift until the end of January. The clock runs: a frozen one holds a page change back for seconds. */
const inSeason = (page: Page) => page.clock.install({ time: new Date('2026-12-24T12:00:00Z') })

test('Activity and the gift have separate targets', async ({ page }) => {
    await inSeason(page)
    await open(page, 'home-no-drawer')
    const gift = page.getByRole('link', { name: 'Wrapped ’26' })
    await expect(gift).toBeVisible({ timeout: 45_000 })
    await expect(gift.locator('..').getByRole('link', { name: 'Activity' })).toHaveAttribute('href', '/history')
    await gift.tap()
    await expect(page.locator('[data-scene=gift]')).toBeVisible()
})

test('the launch link opens Wrapped through the gift on Home, and closing it brings the gift back', async ({
    page,
}) => {
    await inSeason(page)
    await blockExternal(page, 'home-no-drawer')
    await page.addInitScript(seenOnceModals, 'DE')
    await page.goto(fixtureHref('/home?wrapped=open&utm_medium=email', 'home-no-drawer'))
    await expect(page.locator('[data-scene=gift]')).toBeVisible({ timeout: 45_000 })
    await expect(page).toHaveURL(/\/home\/wrapped$/)
    await button(page, 'Close Wrapped').click()
    const gift = page.locator('[data-wrapped-gift=home]')
    await expect(gift).toBeVisible()
    await expect(page).not.toHaveURL(/wrapped=open/)
    // nothing of the flight stays over Home, and the link does not play twice
    await gift.click()
    await expect(page.locator('[data-scene=gift]')).toBeVisible()
})

test('a prompt on Home comes first, and the gift jumps once it is closed', async ({ page }) => {
    await inSeason(page)
    await blockExternal(page, 'download-prompt')
    await page.addInitScript(seenOnceModals, 'DE')
    await page.goto(fixtureHref('/home?wrapped=open', 'download-prompt'))
    await expect(page.getByText('The Peanut app is here!')).toBeVisible({ timeout: 45_000 })
    await expect(page).toHaveURL(/wrapped=open/)
    await button(page, 'Close').click()
    await expect(page.locator('[data-scene=gift]')).toBeVisible()
})

test('a new member can catch a wish, see the share preview and replay without the wish', async ({ page }) => {
    await open(page, 'wrapped-quiet')
    await unwrap(page)
    await expect(page.getByText('Welcome!', { exact: true })).toBeVisible()
    await button(page, 'Next').click()
    await button(page, 'More tacos').click()
    await button(page, 'Catch sticker 1').click()
    await button(page, 'Make my poster').click()
    await button(page, 'Share').click()
    const preview = page.getByRole('region', { name: 'Preview' })
    await expect(preview.getByText('More tacos. Fewer meetings.')).toBeVisible()
    await expect(preview.locator('[data-sticker="/residence-stickers/mx-taco.webp"]')).toBeVisible()
    await expect(preview.locator('[data-sticker="/wrapped/new.webp"]')).toBeVisible()
    await expect(button(page, 'Save image')).toBeEnabled({ timeout: 15_000 })
    await button(page, 'Back').click()
    await button(page, 'Replay').click()
    await unwrap(page)
    await button(page, 'Next').click()
    await button(page, 'Skip').click()
    await expect(page.getByText('Glad you’re here.')).toBeVisible()
    await expect(page.locator('[data-sticker="/residence-stickers/mx-taco.webp"]')).toHaveCount(0)
    await button(page, 'Back').click()
    await expect(button(page, 'More coffee')).toBeVisible()
})

test('the first payment sticker stays on the poster even if the game is skipped', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-24T12:00:00Z') })
    await open(page, 'wrapped-first-payment')
    await expect(page.getByRole('heading', { name: 'For you' })).toBeVisible({ timeout: 45_000 })
    await expect(page.getByText('Jan 1 – Dec 24')).toBeVisible()
    await unwrap(page)
    await expect(page.getByText('Argentina · December')).toBeVisible()
    await button(page, 'Next').click()
    await button(page, 'More trips').click()
    await button(page, 'Skip').click()
    await button(page, 'Share').click()
    await expect(page.getByText('More trips. Less jet lag.')).toBeVisible()
    await expect(page.locator('[data-sticker="/residence-stickers/ar-mate.webp"]')).toBeVisible()
    await expect(page.locator('[data-sticker="/wrapped/world.webp"]')).toBeVisible()
})
