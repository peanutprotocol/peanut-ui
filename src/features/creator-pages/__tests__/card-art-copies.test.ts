/** @jest-environment node */
import path from 'node:path'
import sharp from 'sharp'

/*
 * The link-preview creator card (I2, src/features/social-preview) draws PNG
 * copies of Nita's page art, because her page's public folder is web-only and
 * satori cannot read WebP. These copies must follow the page: when the page
 * art changes, rerun scripts/export-social-preview-art.mjs. Each row repeats
 * that script's I2 row.
 */
const COPIES: [target: string, source: string, box: [number, number]][] = [
    ['e1-paper.png', 'public/creator-pages/juanacervio/e1-paper.jpg', [1200, 630]],
    ['e1-nita-wordmark.png', 'public/creator-pages/juanacervio/e1-nita-wordmark.webp', [230, 97]],
    ['e1-nita-cutout.png', 'public/creator-pages/juanacervio/e1-nita-cutout.webp', [306, 600]],
]

const pixels = (image: sharp.Sharp) => image.ensureAlpha().raw().toBuffer({ resolveWithObject: true })

describe('creator card art copies', () => {
    it.each(COPIES)('%s matches %s, resized as the export script does', async (target, source, [width, height]) => {
        const expected = await pixels(
            sharp(path.join(process.cwd(), source)).resize({ width, height, fit: 'inside', withoutEnlargement: true })
        )
        const actual = await pixels(sharp(path.join(process.cwd(), 'src/features/social-preview/assets', target)))

        expect([actual.info.width, actual.info.height]).toEqual([expected.info.width, expected.info.height])
        // a sharp upgrade may move a channel by a step or two; changed art moves many by far more
        let off = 0
        for (let i = 0; i < actual.data.length; i++) if (Math.abs(actual.data[i] - expected.data[i]) > 8) off++
        expect(off / actual.data.length).toBeLessThan(0.005)
    })
})
