import { shouldServeStreamingMetadata } from 'next/dist/server/lib/streaming-metadata'

let htmlLimitedBots: string

beforeAll(() => {
    const previous = process.env.LOCAL_BUILD
    const previousNodeEnv = process.env.NODE_ENV
    process.env.LOCAL_BUILD = 'true'
    Object.defineProperty(process.env, 'NODE_ENV', { configurable: true, value: 'development', writable: true })
    try {
        let config: { htmlLimitedBots: RegExp }
        jest.isolateModules(() => {
            config = require('../../next.config.js')
        })
        // Next serializes the RegExp to its source before the server reads it.
        htmlLimitedBots = config!.htmlLimitedBots.source
    } finally {
        if (previous === undefined) delete process.env.LOCAL_BUILD
        else process.env.LOCAL_BUILD = previous
        Object.defineProperty(process.env, 'NODE_ENV', { configurable: true, value: previousNodeEnv, writable: true })
    }
})

// Metadata in <head> (no streaming) is what a link-preview crawler needs.
const headOnly = (userAgent: string) => !shouldServeStreamingMetadata(userAgent, htmlLimitedBots)

it.each([
    'WhatsApp/2.23.20.0',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 (compatible; Signal)',
    'Mozilla/5.0 (compatible; Mastodon/4.3.0; +https://mastodon.social/)',
    'Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)',
    'Pinterestbot/1.0',
    'Viber',
    'Snapchat/12.0',
])('puts metadata in the head for %s', (userAgent) => {
    expect(headOnly(userAgent)).toBe(true)
})

it('keeps streaming metadata for a normal browser', () => {
    expect(
        headOnly(
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
        )
    ).toBe(false)
})
