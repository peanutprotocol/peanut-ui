/**
 * Self-tests for the overflow detector (overflow-check.ts): synthetic pages
 * with known clipping shapes, asserting the detector catches every bug shape
 * and stays quiet on every deliberate one. If the detector logic breaks, this
 * fails — not a week of silently-green gate runs.
 */

import { expect, test } from '@playwright/test'
import { findOverflows, findTruncations, type Overflow } from './overflow-check'

async function detect(page: import('@playwright/test').Page, html: string): Promise<Overflow[]> {
    // the viewport meta matters: the base config emulates mobile, and without
    // it the layout viewport falls back to 980px — real app pages always ship
    // the meta, so the synthetic ones must too or document-level overflow
    // (anything under 980px wide) is invisible here
    await page.setContent(
        `<head><meta name="viewport" content="width=device-width, initial-scale=1"></head>` +
            `<body style="margin:0;font-family:sans-serif">${html}</body>`
    )
    return page.evaluate(findOverflows, ['.exempt-me'])
}

test('flags an element clipping its own nowrap text', async ({ page }) => {
    const found = await detect(
        page,
        `<div style="width:100px;overflow:hidden;white-space:nowrap">este texto traducido es demasiado largo</div>`
    )
    expect(found).toHaveLength(1)
    expect(found[0].kind).toBe('clip-x')
})

test('flags the nested shape: full-width nowrap child inside a clipping parent', async ({ page }) => {
    // the child box ends exactly at the parent edge; only its TEXT overflows
    const found = await detect(
        page,
        `<div style="width:100px;overflow:hidden">
            <div style="width:100%;white-space:nowrap">este texto traducido es demasiado largo</div>
        </div>`
    )
    expect(found).toHaveLength(1)
    expect(found[0].kind).toBe('clip-x')
})

test('flags a descendant box crossing the clip edge', async ({ page }) => {
    const found = await detect(
        page,
        `<div style="width:100px;overflow:hidden">
            <span style="display:inline-block;white-space:nowrap">este texto traducido es demasiado largo</span>
        </div>`
    )
    expect(found).toHaveLength(1)
    expect(found[0].kind).toBe('clip-x')
})

test('ignores offscreen Embla slides but catches clipped copy on the visible slide', async ({ page }) => {
    const found = await detect(
        page,
        `<div style="width:100px;overflow:hidden">
            <div style="display:flex;width:100px">
                <div class="embla__slide" style="flex:0 0 100px;min-width:0">
                    <span style="display:block;width:100px;white-space:nowrap">Visible translation that does not fit</span>
                </div>
                <div class="embla__slide" style="flex:0 0 100px;min-width:0">Next slide is intentionally offscreen</div>
            </div>
        </div>`
    )
    expect(found.some((item) => item.text.includes('Visible translation'))).toBe(true)
    expect(found.some((item) => item.text.includes('Next slide'))).toBe(false)
})

test('flags a placeholder wider than its input', async ({ page }) => {
    const found = await detect(page, `<input style="width:80px" placeholder="Nombre de usuario demasiado largo">`)
    expect(found).toHaveLength(1)
    expect(found[0].kind).toBe('placeholder')
})

test('flags a read-only or disabled value wider than its input, even with an ellipsis', async ({ page }) => {
    const found = await detect(
        page,
        `
        <input style="width:80px" readonly value="Wolfeschlegelsteinhausenberger">
        <input style="width:80px;text-overflow:ellipsis" disabled value="aaaaaaaaaaaaaaaa@example.com">
        `
    )
    expect(found.map((item) => [item.kind, item.text])).toEqual([
        ['placeholder', 'Wolfeschlegelsteinhausenberger'],
        ['placeholder', 'aaaaaaaaaaaaaaaa@example.com'],
    ])
})

test('flags vertically clipped text in a fixed-height box', async ({ page }) => {
    const found = await detect(
        page,
        `<div style="width:120px;height:20px;overflow:hidden;line-height:20px">línea uno línea dos línea tres línea cuatro</div>`
    )
    expect(found).toHaveLength(1)
    expect(found[0].kind).toBe('clip-y')
})

test('flags a document that scrolls horizontally with nothing clipped', async ({ page }) => {
    // no element clips, so the per-element scan is blind to this by design
    const found = await detect(page, `<div style="position:absolute;left:0;top:0;width:400px;height:10px"></div>`)
    expect(found).toHaveLength(1)
    expect(found[0].kind).toBe('document-horizontal-scroll')
})

test('stays quiet on deliberate truncation, scrollers, hidden text and exemptions', async ({ page }) => {
    const found = await detect(
        page,
        `
        <div style="width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">0xdec0debad1dec0debad1dec0debad1</div>
        <div style="width:100px;overflow-x:auto;white-space:nowrap">una tabla ancha que se desplaza dentro de su borde</div>
        <span style="position:absolute;width:1px;height:1px;overflow:hidden">solo para lectores de pantalla</span>
        <div class="exempt-me" style="width:100px;overflow:hidden;white-space:nowrap">texto de marquesina en movimiento</div>
        <input style="width:200px" placeholder="Tu usuario">
        <input style="width:80px" value="un valor que la persona escribe y que se desplaza">
        <input style="width:80px;text-overflow:ellipsis" placeholder="Buscar moneda o país">
        <div style="width:200px">texto corto que cabe</div>
        `
    )
    expect(found).toEqual([])
})

test('the truncation check flags cut copy and stays quiet on copy that fits', async ({ page }) => {
    await page.setContent(
        `<head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body style="margin:0;font-family:sans-serif">
            <div class="scope">
                <span style="display:block;width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Withdraw to your own accounts</span>
                <span style="display:block;width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Send</span>
                <p style="width:100px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1">una línea que no cabe en su caja</p>
            </div>
            <span style="display:block;width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">0xdec0debad1dec0debad1dec0debad1</span>
        </body>`
    )
    const found = await page.evaluate(findTruncations, '.scope')
    expect(found.map((item) => item.text)).toEqual([
        'Withdraw to your own accounts',
        'una línea que no cabe en su caja',
    ])
})

test('detects full-stage copy covered by the mascot and ignores hidden art', async ({ page }) => {
    const splash = (display: string) =>
        `<div data-setup-splash>
            <div data-mascot-lot style="position:absolute;inset:0;display:${display}"></div>
            <p>一次性支付</p>
        </div>`
    expect(await detect(page, splash('block'))).toEqual([expect.objectContaining({ kind: 'art-overlap' })])
    expect(await detect(page, splash('none'))).toEqual([])
})
