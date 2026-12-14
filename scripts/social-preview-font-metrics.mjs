/*
 * Writes src/features/social-preview/font-metrics.generated.json: the advance
 * width of every character the social preview cards measure, read from the
 * same TTFs the card renderer draws with.
 *
 * Satori has no measure API and does not clip `nowrap` text, so the cards fit
 * Knerd words, amounts and names from these widths (plan: mono
 * projects/social-previews/architecture.md, section 1.6). A JSON file, not font
 * reads at runtime, so generateMetadata can measure without the font files.
 *
 *   node scripts/social-preview-font-metrics.mjs           write the file
 *   node scripts/social-preview-font-metrics.mjs --check   exit 1 when it drifts from the TTFs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const FONTS_DIR = path.join(ROOT, 'src', 'assets', 'fonts')
const OUT = path.join(ROOT, 'src', 'features', 'social-preview', 'font-metrics.generated.json')

// Montserrat maps about 1,700 characters (Cyrillic, Vietnamese). The cards
// strip user text to these blocks (format.ts), so only they are measured.
const MONTSERRAT_RANGES = [
    [0x20, 0x7e], // Basic Latin
    [0xa0, 0x17f], // Latin-1 Supplement, Latin Extended-A
    [0x2000, 0x206f], // General Punctuation
    [0x20a0, 0x20bf], // Currency Symbols
]
const ALL = [[0, 0xffff]]

const FONTS = {
    // every Knerd character is kept: its key set is the Knerd charset
    knerd: { file: 'knerd-filled.ttf', ranges: ALL },
    'montserrat-600': { file: 'montserrat-semibold.ttf', ranges: MONTSERRAT_RANGES },
    'montserrat-700': { file: 'montserrat-bold.ttf', ranges: MONTSERRAT_RANGES },
    'montserrat-800': { file: 'montserrat-extrabold.ttf', ranges: MONTSERRAT_RANGES },
}

// cmap format 4 + hmtx, the same reader the Satori spike measured with
// (mono local/social-previews-review-2026-12-10/spike/render.mjs)
function readFont(buf, ranges) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    const tables = {}
    for (let i = 0; i < dv.getUint16(4); i++) {
        tables[buf.toString('latin1', 12 + 16 * i, 16 + 16 * i)] = dv.getUint32(20 + 16 * i)
    }
    const unitsPerEm = dv.getUint16(tables.head + 18)
    const hMetrics = dv.getUint16(tables.hhea + 34)
    const advance = (glyph) => dv.getUint16(tables.hmtx + 4 * Math.min(glyph, hMetrics - 1))
    const inRange = (code) => ranges.some(([from, to]) => code >= from && code <= to)

    const advances = {}
    const cmap = tables.cmap
    for (let i = 0; i < dv.getUint16(cmap + 2); i++) {
        const sub = cmap + dv.getUint32(cmap + 8 + 8 * i)
        if (dv.getUint16(sub) !== 4) continue
        const segments = dv.getUint16(sub + 6) / 2
        const ends = sub + 14
        const starts = ends + 2 * segments + 2
        const deltas = starts + 2 * segments
        const offsets = deltas + 2 * segments
        for (let k = 0; k < segments; k++) {
            const end = dv.getUint16(ends + 2 * k)
            const start = dv.getUint16(starts + 2 * k)
            const delta = dv.getInt16(deltas + 2 * k)
            const offset = dv.getUint16(offsets + 2 * k)
            for (let code = start; code <= end && code !== 0xffff; code++) {
                if (!inRange(code)) continue
                let glyph =
                    offset === 0 ? (code + delta) & 0xffff : dv.getUint16(offsets + 2 * k + offset + 2 * (code - start))
                if (offset !== 0 && glyph !== 0) glyph = (glyph + delta) & 0xffff
                if (glyph === 0) continue
                advances[String.fromCodePoint(code)] = advance(glyph)
            }
        }
    }
    return { unitsPerEm, missing: advance(0), advances }
}

function buildFontMetrics() {
    return Object.fromEntries(
        Object.entries(FONTS).map(([name, { file, ranges }]) => [
            name,
            readFont(fs.readFileSync(path.join(FONTS_DIR, file)), ranges),
        ])
    )
}

const metrics = buildFontMetrics()
if (process.argv.includes('--check')) {
    const committed = JSON.parse(fs.readFileSync(OUT, 'utf8'))
    if (!isDeepStrictEqual(committed, metrics)) {
        console.error(`${path.relative(ROOT, OUT)} is stale: run node scripts/social-preview-font-metrics.mjs`)
        process.exit(1)
    }
    console.log(`${path.relative(ROOT, OUT)} matches the fonts`)
} else {
    fs.writeFileSync(OUT, JSON.stringify(metrics, null, 4) + '\n')
    console.log(`wrote ${path.relative(ROOT, OUT)}`)
}
