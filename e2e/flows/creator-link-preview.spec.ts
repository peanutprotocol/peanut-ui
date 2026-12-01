import { expect, test } from '@playwright/test'
import { CREATOR_LINK_PREVIEWS } from '../../src/features/creator-pages/link-preview'

// next/og cannot run under Jest, so the rendered card is checked here, against `next start`, as a crawler fetches it.
for (const username of Object.keys(CREATOR_LINK_PREVIEWS)) {
    test(`/c/${username} link preview is a JPEG small enough for WhatsApp`, async ({ request }) => {
        const response = await request.get(`/c/${username}/link-preview`, {
            headers: { 'user-agent': 'WhatsApp/2.23.20.0' },
        })
        expect(response.status()).toBe(200)
        expect(response.headers()['content-type']).toBe('image/jpeg')
        const bytes = await response.body()
        // JPEG start-of-image marker.
        expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
        // WhatsApp drops preview images over about 300 kB.
        expect(bytes.byteLength).toBeLessThan(300_000)
    })
}
