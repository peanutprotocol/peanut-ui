#!/usr/bin/env -S npx tsx
// Render checks for the social preview cards, against a running `next start`.
// Plan: mono projects/social-previews/architecture.md, section 4.2 (DIFF, ROUTES).
//
// DIFF: compares the mock-parity fixtures with the approved mock references.
//   npx tsx scripts/social-preview-diff.ts --base http://localhost:3081 \
//     --ref <mono>/projects/social-previews/qa/reference --ids D-A.en,D-A.es-AR --out /tmp/sp-diff
// Takes each card from the QA gallery (/dev/social-previews, img[data-id]),
// diffs it with <ref>/<id>.png (pixelmatch, threshold 0.15, anti-aliasing not
// counted) and fails when more than --max-diff percent of pixels differ
// (default 3). Writes <out>/contact-sheet.png (reference, render, diff per row)
// and <out>/report.json.
//
// ROUTES: checks that real pages carry the expected card.
//   npx tsx scripts/social-preview-diff.ts --base http://localhost:3081 --routes /=default,/invite?code=x=invite --out /tmp/sp-routes
// Reads og:image from each page's head (as a crawler), opens the token with
// the development key, checks the template id, and adds the render to the
// contact sheet for a person to look at clipped or overflowing text.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import pixelmatch from 'pixelmatch'
import sharp from 'sharp'
import { openCard } from '../src/features/social-preview/seal'
import type { Audience } from '../src/features/social-preview/types'

const W = 1200
const H = 630
const TILE_W = 600
const TILE_H = 315
const LABEL_H = 40
const CRAWLER_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'

/** A box in card pixels that DIFF does not count: left, top, width, height. */
type Mask = { l: number; t: number; w: number; h: number }

// Boxes the renderer changes on purpose (plan 4.2 DIFF), one line per card id.
// Inside a box, reference and render are both filled with one flat colour, so
// no pixel there counts and the diff tile shows a flat block.
// D-A: the two lockup boxes (label + Knerd word, 8 px margin around the
// reference's ink). The renderer fits the Knerd words with measured widths
// (116 px on en) where the mock guessed 0.6 em (119 px).
const MASKS: Record<string, Mask[]> = {
    // B-A: the Knerd kicker (fitted by measured width) and the title that
    // moves with it; plan 4.2 allows this mask and no other.
    'B-A': [{ l: 20, t: 95, w: 800, h: 330 }],
    'D-A.en': [
        { l: 46, t: 53, w: 594, h: 166 },
        { l: 46, t: 230, w: 504, h: 162 },
    ],
    'D-A.es-419': [
        { l: 46, t: 57, w: 558, h: 159 },
        { l: 46, t: 230, w: 384, h: 159 },
    ],
    // H1, H7, H9: the Knerd kicker box only (reference ink + 8 px). The kicker
    // is fitted by measured width too; plan 4.2 allows this mask and no other.
    // (Placed mid-table so sibling PRs that add rows at the ends merge cleanly.)
    H1: [{ l: 46, t: 160, w: 731, h: 127 }],
    H7: [{ l: 47, t: 114, w: 527, h: 170 }],
    H9: [{ l: 46, t: 158, w: 750, h: 176 }],
    'D-A.es-AR': [
        { l: 46, t: 56, w: 558, h: 160 },
        { l: 46, t: 229, w: 384, h: 172 },
    ],
    // M3: the PARA VOS kicker box only. The square rule fits it to 600 px (135 px)
    // where the mock drew 150 px across x 272-923. The box is the reference's ink
    // + 8 px; the coin, sparkles, star, amount and pill are still compared.
    // (Placed mid-table so sibling PRs that add rows elsewhere merge cleanly.)
    M3: [{ l: 264, t: 38, w: 667, h: 135 }],
    // M1 and M2: the USD 25 and USD 84 amount boxes only, fitted to 600 px by the square
    // rule. The box is the reference's ink + 8 px, its top kept below the intro line's ink
    // so the intro is still compared; the logo, intro, note, bar, coin and band are compared.
    M1: [{ l: 255, t: 161, w: 685, h: 179 }],
    M2: [{ l: 310, t: 120, w: 576, h: 150 }],
    'D-A.pt-BR': [
        { l: 46, t: 57, w: 558, h: 159 },
        { l: 46, t: 230, w: 385, h: 159 },
    ],
    // I1: the PEANUT box. The square rule fits it to 600 px (153 px) where the
    // mock drew 170 px across x 276-918. The box is the reference's ink + 8 px,
    // so the star and the mascot beside it are still compared.
    I1: [{ l: 268, t: 160, w: 658, h: 152 }],
}
const MASK_FILL = [128, 128, 128, 255]

function applyMasks(pixels: Uint8Array, masks: readonly Mask[]): Uint8Array {
    for (const { l, t, w, h } of masks) {
        for (let y = Math.max(0, t); y < Math.min(H, t + h); y++) {
            for (let x = Math.max(0, l); x < Math.min(W, l + w); x++) pixels.set(MASK_FILL, (y * W + x) * 4)
        }
    }
    return pixels
}

const { values } = parseArgs({
    options: {
        base: { type: 'string', default: 'http://localhost:3081' },
        ref: { type: 'string' },
        ids: { type: 'string' },
        routes: { type: 'string' },
        out: { type: 'string', default: '/tmp/sp-diff' },
        'max-diff': { type: 'string', default: '3' },
    },
})

type Row = { label: string; tiles: Buffer[]; ok: boolean }

async function fetchBytes(url: string, init?: RequestInit): Promise<Buffer> {
    const response = await fetch(url, init)
    if (!response.ok) throw new Error(`${url} answered ${response.status}`)
    return Buffer.from(await response.arrayBuffer())
}

// Node's Buffer type does not satisfy pixelmatch's or fs's signatures under this repo's TypeScript lib setup
const u8 = (buffer: Buffer) => new Uint8Array(buffer)
const rgba = async (bytes: Buffer) =>
    u8(await sharp(bytes).resize(W, H, { fit: 'fill' }).ensureAlpha().raw().toBuffer())
const tile = (bytes: Buffer) => sharp(bytes).resize(TILE_W, TILE_H).png().toBuffer()
const rawToPng = (raw: Uint8Array) =>
    sharp(raw, { raw: { width: W, height: H, channels: 4 } })
        .png()
        .toBuffer()
const decodeEntities = (s: string) =>
    s
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#x27;/g, "'")

/** img[data-id] → src, from the gallery's server-rendered HTML */
async function galleryImages(base: string): Promise<Map<string, string>> {
    const html = (await fetchBytes(`${base}/dev/social-previews`)).toString('utf8')
    const images = new Map<string, string>()
    for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) {
        const id = tag.match(/data-id="([^"]+)"/)?.[1]
        const src = tag.match(/\ssrc="([^"]+)"/)?.[1]
        if (id && src) images.set(decodeEntities(id), decodeEntities(src))
    }
    return images
}

async function diffIds(ids: string[]): Promise<Row[]> {
    if (!values.ref) throw new Error('--ids needs --ref <reference folder>')
    const maxDiff = Number(values['max-diff'])
    const images = await galleryImages(values.base!)
    const rows: Row[] = []
    for (const id of ids) {
        const src = images.get(id)
        if (!src) throw new Error(`the gallery has no image with data-id="${id}"`)
        const render = await fetchBytes(new URL(src, values.base).href)
        const reference = readFileSync(path.join(values.ref, `${id}.png`))
        const masks = MASKS[id] ?? []
        const diff = new Uint8Array(W * H * 4)
        const changed = pixelmatch(
            applyMasks(await rgba(reference), masks),
            applyMasks(await rgba(render), masks),
            diff,
            W,
            H,
            { threshold: 0.15, includeAA: false }
        )
        // the share is of the whole card, masked pixels included, so a mask never raises the gate
        const percent = (changed / (W * H)) * 100
        const ok = percent <= maxDiff
        const masked = masks.length ? `, ${masks.length} box${masks.length > 1 ? 'es' : ''} masked` : ''
        writeFileSync(path.join(values.out!, `${id}.render.png`), u8(render))
        writeFileSync(path.join(values.out!, `${id}.diff.png`), u8(await rawToPng(diff)))
        console.log(
            `${ok ? 'pass' : 'FAIL'}  ${id}  ${percent.toFixed(2)} % of pixels differ (max ${maxDiff} %${masked})`
        )
        rows.push({
            label: `${id}: ${percent.toFixed(2)} % differ${masked} (reference | render | diff)`,
            tiles: await Promise.all([tile(reference), tile(render), rawToPng(diff).then(tile)]),
            ok,
        })
    }
    return rows
}

async function checkRoutes(pairs: string[]): Promise<Row[]> {
    const rows: Row[] = []
    for (const pair of pairs) {
        // the template id follows the last "=", so a route may carry a query (/invite?code=x)
        const at = pair.lastIndexOf('=')
        const [route, template] = [pair.slice(0, at), pair.slice(at + 1)]
        const html = (
            await fetchBytes(new URL(route, values.base).href, { headers: { 'user-agent': CRAWLER_UA } })
        ).toString('utf8')
        const head = html.slice(0, html.indexOf('<body') === -1 ? undefined : html.indexOf('<body'))
        const image = head.match(/<meta property="og:image" content="([^"]+)"/)?.[1]
        let problem = image ? '' : 'no og:image in the head'
        let render: Buffer | null = null
        if (image) {
            const url = new URL(decodeEntities(image), values.base)
            const audience = url.pathname.split('/').pop() as Audience
            const spec = openCard(url.searchParams.get('t') ?? '', audience)
            if (!spec) problem = `the token in ${url.pathname} does not open`
            else if (spec.t !== template) problem = `template ${spec.t}, expected ${template}`
            // the page's address may name the production host; draw it from this server
            render = await fetchBytes(new URL(`${url.pathname}${url.search}`, values.base).href)
        }
        const ok = problem === ''
        console.log(`${ok ? 'pass' : 'FAIL'}  ${route}  ${ok ? template : problem}`)
        rows.push({ label: `${route}: ${ok ? template : problem}`, tiles: render ? [await tile(render)] : [], ok })
    }
    return rows
}

/** One row per card: a label line, then its tiles side by side. Type only, no drawing. */
async function contactSheet(rows: Row[]): Promise<Buffer> {
    const columns = Math.max(1, ...rows.map((row) => row.tiles.length))
    const rowH = LABEL_H + TILE_H
    const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    const layers = rows.flatMap((row, i) => [
        {
            input: Buffer.from(
                `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE_W * columns}" height="${LABEL_H}">` +
                    `<text x="8" y="28" font-family="sans-serif" font-size="22" fill="${row.ok ? '#000' : '#c00'}">` +
                    `${escape(row.label)}</text></svg>`
            ),
            left: 0,
            top: i * rowH,
        },
        ...row.tiles.map((input, j) => ({ input, left: j * TILE_W, top: i * rowH + LABEL_H })),
    ])
    return sharp({
        create: { width: TILE_W * columns, height: rowH * rows.length, channels: 3, background: '#ffffff' },
    })
        .composite(layers)
        .png()
        .toBuffer()
}

async function main() {
    mkdirSync(values.out!, { recursive: true })
    const rows = [
        ...(values.ids ? await diffIds(values.ids.split(',').filter(Boolean)) : []),
        ...(values.routes ? await checkRoutes(values.routes.split(',').filter(Boolean)) : []),
    ]
    if (rows.length === 0) throw new Error('pass --ids and/or --routes')
    writeFileSync(path.join(values.out!, 'contact-sheet.png'), u8(await contactSheet(rows)))
    writeFileSync(
        path.join(values.out!, 'report.json'),
        JSON.stringify(
            rows.map(({ label, ok }) => ({ label, ok })),
            null,
            2
        )
    )
    console.log(`contact sheet: ${path.join(values.out!, 'contact-sheet.png')}`)
    if (rows.some((row) => !row.ok)) process.exit(1)
}

main().catch((error) => {
    console.error(error)
    process.exit(2)
})
