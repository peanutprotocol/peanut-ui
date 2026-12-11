/** @jest-environment node */
import sharp from 'sharp'
import { cardFor } from '../../card-for'
import { CARD_FORMAT, encodeCard, renderCard } from '../render-card'

// next/og does not run under Jest. The stand-in returns a plain RGBA PNG the
// size of a card, so the re-encode step runs on real image bytes.
jest.mock('next/og', () => ({
    ImageResponse: class {
        async arrayBuffer() {
            const sharpLib = jest.requireActual<typeof sharp>('sharp')
            const png = await sharpLib({
                create: { width: 1200, height: 630, channels: 4, background: '#ff90e8' },
            })
                .png()
                .toBuffer()
            return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength)
        }
    },
}))

const rawCard = () =>
    sharp({ create: { width: 1200, height: 630, channels: 4, background: '#ffc900' } })
        .png()
        .toBuffer()
        .then((buffer) => new Uint8Array(buffer))

describe('card re-encoding', () => {
    it('writes flat cards as palette PNGs', async () => {
        const encoded = await encodeCard(await rawCard(), 'png')
        const meta = await sharp(encoded).metadata()

        expect(meta).toMatchObject({ format: 'png', width: 1200, height: 630, isPalette: true })
    })

    it('writes photo cards as JPEGs', async () => {
        const encoded = await encodeCard(await rawCard(), 'jpeg')

        expect(await sharp(encoded).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 })
    })

    it('serves the site default as a palette PNG with a matching content type', async () => {
        const { spec } = cardFor({ kind: 'default', locale: 'en' }, 'en')
        const response = await renderCard(spec)
        const body = new Uint8Array(await response.arrayBuffer())

        expect(CARD_FORMAT.default).toBe('png')
        expect(response.headers.get('content-type')).toBe('image/png')
        expect(await sharp(body).metadata()).toMatchObject({ format: 'png', isPalette: true })
    })

    it('serves the story card, a photo card, as a JPEG and every other headline template as a PNG', async () => {
        const { spec } = cardFor(
            {
                kind: 'page',
                locale: 'en',
                title: 'Lynn: QR payments',
                description: 'D',
                canonical: '/en/stories/lynn',
                headline: 'Lynn: QR payments',
                card: { entity: 'Lynn' },
            },
            'en'
        )
        const response = await renderCard(spec)

        expect(spec.t).toBe('story')
        expect(response.headers.get('content-type')).toBe('image/jpeg')
        expect(await sharp(new Uint8Array(await response.arrayBuffer())).metadata()).toMatchObject({ format: 'jpeg' })
        expect(CARD_FORMAT).toMatchObject({ headline: 'png', compare: 'png', number: 'png', help: 'png', plain: 'png' })
    })
})
