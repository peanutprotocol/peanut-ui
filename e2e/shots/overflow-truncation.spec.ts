/**
 * Cut-copy gate: the home drawers and the Send picker at 375px, in every app
 * locale, fail when any text in them is cut short — clipped, or ellipsized.
 *
 * The i18n overflow gate (overflow.spec.ts) skips deliberate truncation, since
 * addresses and usernames truncate by design, and the word-count lint never
 * renders anything. Neither could see "Withdraw to your own accou…" in the
 * home Send drawer (QA 2026-09-24). On these screens every row is a choice the
 * user reads before tapping, so nothing may be cut.
 *
 * The other side of the rule: a title that is data (an address, a bank name,
 * a person's name) truncates to ONE line instead of stacking three. The
 * DATA_TITLES fixtures pin that.
 *
 *   npm run test:i18n-overflow:run -- --project='truncation*'
 */

import { expect, test } from '@playwright/test'
import { fixtureHref } from '../../src/dev/fixtures/active'
import en from '../../src/i18n/app/messages/en.json'
import es419 from '../../src/i18n/app/messages/es-419.json'
import ptBR from '../../src/i18n/app/messages/pt-BR.json'
import zhHans from '../../src/i18n/app/messages/zh-Hans.json'
import { blockExternal, openFixture, seenOnceModals, settle } from './fixture-page'
import { findOverflows, findTruncations } from './overflow-check'

/** fixture → the part of the page whose copy must never be cut */
const SCREENS: Record<string, string> = {
    'home-add-drawer': '[role="dialog"]',
    'home-send-drawer': '[role="dialog"]',
    'home-request-drawer': '[role="dialog"]',
    send: 'body',
    'paperwork-verification-add-bank-money': '[data-testid="verify-pick-actingAsIntermediary"]',
}

test.describe.configure({ mode: 'parallel' })

for (const [name, scope] of Object.entries(SCREENS)) {
    test(`fixture:${name}`, async ({ page }, testInfo) => {
        await openFixture(page, name, testInfo.project.use.locale)
        await expect(page.locator(scope).first()).toBeVisible()

        const cut = [...(await page.evaluate(findTruncations, scope)), ...(await page.evaluate(findOverflows, []))]
        const report = cut.map((o) => `[${o.kind}] ${o.selector} — “${o.text}” (${o.detail})`).join('\n')
        expect(cut, `cut ${testInfo.project.name} copy on ${name}:\n${report}`).toEqual([])
    })
}

/** fixture → data titles that must render cut, on one line */
const DATA_TITLES: Record<string, string[]> = {
    'withdraw-long-destination-names': [
        'Sistema de Transferencias y Pagos STP, S.A. de C.V., SOFOM E.N.R. · 2890',
        '0x28c6c06298d514db089934071355e5743bf21d60',
    ],
    'send-contacts-long-names': ['Maximiliano Alejandro Fernández de la Vega y Santibáñez'],
}

for (const [name, titles] of Object.entries(DATA_TITLES)) {
    test(`data titles stay on one line: ${name}`, async ({ page }, testInfo) => {
        await openFixture(page, name, testInfo.project.use.locale)
        for (const text of titles) {
            const title = page.getByText(text, { exact: true }).first()
            await expect(title).toBeVisible()
            const box = await title.evaluate((el) => ({
                lines: el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
                cut: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 3,
            }))
            expect(box.cut, `"${text}" should be long enough to cut at 375px`).toBe(true)
            expect(box.lines, `"${text}" should stay on one line`).toBeLessThan(1.5)
        }
    })
}

/** es-AR has no scanner copy of its own: it renders es-419's */
const PASTE_PIX_LABEL: Record<string, string> = {
    en: en.global.qrScanner.pastePixCode,
    'es-419': es419.global.qrScanner.pastePixCode,
    'es-AR': es419.global.qrScanner.pastePixCode,
    'pt-BR': ptBR.global.qrScanner.pastePixCode,
    'zh-Hans': zhHans.global.qrScanner.pastePixCode,
}

/*
 * The scanner's Paste + Photos row, with the longest Paste label: Android
 * names a copied Pix code ("Pegar código Pix"). That label needs the native
 * clipboard, which a browser cannot fake, so the test writes the locale's
 * label into the button before it measures. Both buttons keep their icon.
 */
test('qr scanner: Paste and Photos stay on one row with the Android Pix label', async ({ page }, testInfo) => {
    const locale = testInfo.project.use.locale ?? 'en'
    await blockExternal(page, 'profile-edit')
    await page.addInitScript(seenOnceModals, 'DE')
    await page.addInitScript(() => {
        // a still synthetic frame: the scanner UI renders, no real camera opens
        navigator.mediaDevices.getUserMedia = async () => {
            const canvas = document.createElement('canvas')
            canvas.width = 640
            canvas.height = 480
            canvas.getContext('2d')!.fillRect(0, 0, 640, 480)
            return canvas.captureStream(1)
        }
    })
    await page.goto(fixtureHref('/dev/surfaces?s=54-d-qrbottomdrawer', 'profile-edit'), {
        waitUntil: 'domcontentloaded',
    })
    await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe(locale)
    await settle(page)

    const row = page.locator('[data-testid="qr-scanner-actions"]')
    await expect(row).toBeVisible()
    await row
        .locator('button')
        .first()
        .evaluate((button, label) => {
            const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
            const text = walker.nextNode()
            if (text) text.textContent = label
        }, PASTE_PIX_LABEL[locale])
    await expect(row).toContainText(PASTE_PIX_LABEL[locale])

    const buttons = row.locator('button')
    await expect(buttons).toHaveCount(2)
    for (const button of await buttons.all()) {
        await expect(button.locator('svg'), 'both buttons keep their icon').toHaveCount(1)
        const box = (await button.boundingBox())!
        expect(box.height, `${await button.innerText()} wraps to a second line`).toBeLessThanOrEqual(44)
        expect(box.x + box.width, `${await button.innerText()} runs off the screen`).toBeLessThanOrEqual(375)
        expect(box.x).toBeGreaterThanOrEqual(0)
    }
    const cut = await page.evaluate(findOverflows, [])
    expect(cut.filter((o) => o.text.includes(PASTE_PIX_LABEL[locale]))).toEqual([])
})
