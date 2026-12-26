#!/usr/bin/env node
// Exports the WebP art the social preview cards draw to PNG, once, into
// src/features/social-preview/assets/. Satori (next/og) cannot read WebP or draw alpha masks. The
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

// [target file, source (repo path), largest box the cards draw it in, crop]
// crop 'cover': fill the box exactly, keeping the horizontal centre and the
// point 20 % from the top (the story panel's `background-position: center 20%`)
const ART = [
    // D-A draws it at 583 x 650; the only source is a 320 x 320 animation, so it stays 320
    ['peanut-waving-hello.png', 'public/press/assets/mascots/peanut-waving-hello.webp', [583, 650]],
    // an SVG, but its eyes are alpha masks, which next/og 16.5 stopped drawing; B-A draws it largest
    ['coin-usd-face.png', 'src/assets/onboarding/coin-usd-face.svg', [340, 340]],
    // headline family (sp3)
    ['peanut-walking.png', 'public/press/assets/mascots/peanut-walking.webp', [300, 380]],
    ['phone-buddy.png', 'src/assets/illustrations/phone-buddy.webp', [420, 440]],
    ['ar-mate.png', 'public/residence-stickers/ar-mate.webp', [320, 320]],
    ['br-tucano.png', 'public/residence-stickers/br-tucano.webp', [320, 320]],
    ['co-arepa.png', 'public/residence-stickers/co-arepa.webp', [320, 320]],
    ['mx-taco.png', 'public/residence-stickers/mx-taco.webp', [320, 320]],
    ['us-eu-details-usd.png', 'src/assets/star-lp/us-eu-details-usd.webp', [320, 380]],
    ['request-links-pay.png', 'src/assets/star-lp/request-links-pay.webp', [320, 380]],
    ['self-custody-home.png', 'src/assets/star-lp/self-custody-home.webp', [320, 380]],
    ['qr-brazil-pay.png', 'src/assets/star-lp/qr-brazil-pay.webp', [320, 380]],
    ['story-lynn.png', 'src/content/content/stories/lynn/lynn.png', [440, 538], 'cover'],
    ['story-mei.png', 'src/content/content/stories/mei/mei.png', [440, 538], 'cover'],
    // I2, Nita's creator card. Her page's public folder is web-only, so app code reads these copies
    ['e1-paper.png', 'public/creator-pages/juanacervio/e1-paper.jpg', [1200, 630]],
    ['e1-nita-wordmark.png', 'public/creator-pages/juanacervio/e1-nita-wordmark.webp', [230, 97]],
    ['e1-nita-cutout.png', 'public/creator-pages/juanacervio/e1-nita-cutout.webp', [306, 600]],
]

async function cover(file, width, height) {
    const { width: w, height: h } = await sharp(file).metadata()
    const scale = Math.max(width / w, height / h)
    const [sw, sh] = [Math.round(w * scale), Math.round(h * scale)]
    return sharp(file)
        .resize(sw, sh)
        .extract({
            left: Math.round((sw - width) / 2),
            top: Math.round((sh - height) * 0.2),
            width,
            height,
        })
}

for (const [target, source, [width, height], crop] of ART) {
    const file = path.join(ROOT, source)
    const image =
        crop === 'cover'
            ? await cover(file, width, height)
            : sharp(file).resize({ width, height, fit: 'inside', withoutEnlargement: true })
    const info = await image.png({ compressionLevel: 9 }).toFile(path.join(OUT, target))
    console.log(`${target}: ${info.width} x ${info.height}, ${Math.round(info.size / 1024)} KB`)
}
