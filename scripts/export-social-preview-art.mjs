#!/usr/bin/env node
// Exports the WebP art the social preview cards draw to PNG, once, into
// src/features/social-preview/assets/. Satori (next/og) cannot read WebP. The
// PNGs are committed; nothing is converted per request.
//
//   node scripts/export-social-preview-art.mjs
//
// Each file is resized to fit the largest box a card draws it in, never
// enlarged. An animated WebP gives its first frame (sharp reads page 0), and
// the mock references use the same frame. Plan: mono
// projects/social-previews/architecture.md, section 8.2. Each card PR adds its
// rows here.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'src/features/social-preview/assets')

// [target file, source (repo path), largest box the cards draw it in]
const ART = [
    // D-A draws it at 583 x 650; the only source is a 320 x 320 animation, so it stays 320
    ['peanut-waving-hello.png', 'public/press/assets/mascots/peanut-waving-hello.webp', [583, 650]],
    // I2, Nita's creator card. Her page's public folder is web-only, so app code reads these copies
    ['e1-paper.png', 'public/creator-pages/juanacervio/e1-paper.jpg', [1200, 630]],
    ['e1-nita-wordmark.png', 'public/creator-pages/juanacervio/e1-nita-wordmark.webp', [230, 97]],
    ['e1-nita-cutout.png', 'public/creator-pages/juanacervio/e1-nita-cutout.webp', [306, 600]],
]

for (const [target, source, [width, height]] of ART) {
    const info = await sharp(path.join(ROOT, source))
        .resize({ width, height, fit: 'inside', withoutEnlargement: true })
        .png({ compressionLevel: 9 })
        .toFile(path.join(OUT, target))
    console.log(`${target}: ${info.width} x ${info.height}, ${Math.round(info.size / 1024)} KB`)
}
