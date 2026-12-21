import {
    AD_CLICK_ID_PARAMS,
    maskAdClickIdsInReplayRequest,
    redactAdClickIds,
    stripAdClickIds,
} from '../ad-click-id-privacy'
import { beforeSendHandler, beforeSendRouteAwareTransaction } from '../../../sentry.utils'
import { maskReplayAttribute, maskReplayNetworkRequest } from '../replay-privacy'

describe('stripAdClickIds', () => {
    it.each([
        [
            'https://peanut.me/invite?utm_source=twitter&utm_medium=cpc&utm_campaign=payday&twclid=23opevjt88psuo13',
            'https://peanut.me/invite?utm_source=twitter&utm_medium=cpc&utm_campaign=payday',
        ],
        [
            'https://peanut.me/?fbclid=IwAR0abc123&utm_source=instagram&utm_campaign=nita',
            'https://peanut.me/?utm_source=instagram&utm_campaign=nita',
        ],
        ['https://peanut.me/app?fbclid=IwAR0abc123', 'https://peanut.me/app'],
        [
            'https://peanut.me/claim/abc?gclid=G123&FBCLID=F456&TWCLID=T789#p=secret',
            'https://peanut.me/claim/abc#p=secret',
        ],
        [
            'https://peanut.me/home?a=1&ttclid=TT1&msclkid=MS2&igshid=IG3&rdt_cid=RDT4&b=2',
            'https://peanut.me/home?a=1&b=2',
        ],
        [
            `/setup?redirect_uri=${encodeURIComponent('/invite?utm_source=reddit&rdt_cid=420987654321')}&step=1`,
            `/setup?redirect_uri=${encodeURIComponent('/invite?utm_source=reddit')}&step=1`,
        ],
        [
            `/setup?redirect_uri=${encodeURIComponent('/invite?fbclid=FB123&utm_source=ig')}&step=1`,
            `/setup?redirect_uri=${encodeURIComponent('/invite?utm_source=ig')}&step=1`,
        ],
        [
            `/setup?redirect_uri=${encodeURIComponent('/invite?utm_source=ig&twclid=TW999')}&step=1`,
            `/setup?redirect_uri=${encodeURIComponent('/invite?utm_source=ig')}&step=1`,
        ],
        [
            `/setup?redirect_uri=${encodeURIComponent('/invite?twclid=TW999')}&step=1`,
            `/setup?redirect_uri=${encodeURIComponent('/invite')}&step=1`,
        ],
        [
            `/invite?redirect_uri=${encodeURIComponent(`/setup?redirect_uri=${encodeURIComponent('/home?gclid=G999&utm_campaign=test')}`)}`,
            `/invite?redirect_uri=${encodeURIComponent(`/setup?redirect_uri=${encodeURIComponent('/home?utm_campaign=test')}`)}`,
        ],
        [
            'Request failed at https://peanut.me/pay?fbclid=FB123&utm_source=meta (500)',
            'Request failed at https://peanut.me/pay?utm_source=meta (500)',
        ],
        // Sentry's server request.query_string has no leading `?`
        ['fbclid=FB123&twclid=TW999&utm_source=meta', 'utm_source=meta'],
        ['fbclid=FB123', ''],
    ])('strips ad click IDs while keeping campaign tags and paths: %s', (input, expected) => {
        expect(stripAdClickIds(input)).toBe(expected)
    })

    it.each(AD_CLICK_ID_PARAMS)('strips every declared parameter (%s)', (param) => {
        expect(stripAdClickIds(`https://peanut.me/?${param}=VALUE_123&utm_source=x`)).toBe(
            'https://peanut.me/?utm_source=x'
        )
    })

    it.each([
        'https://peanut.me/home?utm_source=twitter&utm_medium=cpc&utm_campaign=payday',
        'https://peanut.me/invite?not_fbclid=keep&my_twclid=keep',
        'stripped fbclid from URL in prose',
        'not_fbclid=keep&utm_source=x',
        '/claim?c=42161&v=v4.4&i=552',
    ])('leaves unrelated URLs and prose untouched: %s', (input) => {
        expect(stripAdClickIds(input)).toBe(input)
    })
})

describe('redactAdClickIds', () => {
    it('strips click IDs from URLs and deletes top-level and nested PostHog click-ID properties', () => {
        const event = {
            event: '$pageview',
            fbclid: 'TOP_FB_0',
            $initial_twclid: 'TOP_TW_0',
            properties: {
                $current_url: 'https://peanut.me/invite?utm_source=twitter&twclid=TW_SECRET_1',
                $referrer: 'https://peanut.me/?fbclid=FB_SECRET_2&utm_medium=cpc',
                $initial_current_url: 'https://peanut.me/?fbclid=FB_SECRET_2',
                $session_entry_url: 'https://peanut.me/?twclid=TW_SECRET_1&utm_campaign=ar',
                utm_source: 'twitter',
                utm_campaign: 'ar',
                twclid: 'TW_SECRET_1',
                fbclid: 'FB_SECRET_2',
                rdt_cid: 'RDT_SECRET_4',
                $set: { twclid: 'TW_SECRET_1', rdt_cid: 'RDT_SECRET_4', utm_source: 'twitter' },
                $set_once: {
                    $initial_twclid: 'TW_SECRET_1',
                    $initial_fbclid: 'FB_SECRET_2',
                    $initial_rdt_cid: 'RDT_SECRET_4',
                    $initial_utm_source: 'twitter',
                },
            },
            $set: { gclid: 'G_SECRET_3', utm_source: 'twitter' },
            $set_once: { $initial_gclid: 'G_SECRET_3', $initial_current_url: 'https://peanut.me/?gclid=G_SECRET_3' },
        }

        expect(redactAdClickIds(event)).toBe(event)
        const serialized = JSON.stringify(event)
        expect(serialized).not.toContain('TOP_FB_0')
        expect(serialized).not.toContain('TOP_TW_0')
        expect(serialized).not.toContain('TW_SECRET_1')
        expect(serialized).not.toContain('FB_SECRET_2')
        expect(serialized).not.toContain('G_SECRET_3')
        expect(serialized).not.toContain('RDT_SECRET_4')
        expect(event).not.toHaveProperty('fbclid')
        expect(event).not.toHaveProperty('$initial_twclid')
        expect(event.properties).not.toHaveProperty('twclid')
        expect(event.properties).not.toHaveProperty('fbclid')
        expect(event.properties).not.toHaveProperty('rdt_cid')
        expect(event.properties.$set).not.toHaveProperty('twclid')
        expect(event.properties.$set).not.toHaveProperty('rdt_cid')
        expect(event.properties.$set_once).not.toHaveProperty('$initial_twclid')
        expect(event.properties.$set_once).not.toHaveProperty('$initial_fbclid')
        expect(event.properties.$set_once).not.toHaveProperty('$initial_rdt_cid')
        expect(event.$set).not.toHaveProperty('gclid')
        expect(event.$set_once).not.toHaveProperty('$initial_gclid')
        expect(event.properties.$current_url).toBe('https://peanut.me/invite?utm_source=twitter')
        expect(event.properties.$session_entry_url).toBe('https://peanut.me/?utm_campaign=ar')
        expect(event.properties.utm_source).toBe('twitter')
        expect(event.properties.utm_campaign).toBe('ar')
        expect(event.properties.$set_once.$initial_utm_source).toBe('twitter')
    })

    it('leaves replay gzip payloads untouched', () => {
        const replay = { cv: 'fbclid=gzipbytes', properties: { $current_url: 'https://peanut.me/?fbclid=RAW' } }
        redactAdClickIds(replay)
        expect(replay.cv).toBe('fbclid=gzipbytes')
    })

    it('scrubs ad click IDs in Sentry errors, transactions, replay attributes, and replay requests', () => {
        const err = beforeSendHandler({
            type: undefined,
            message: 'boom at https://peanut.me/?fbclid=FB_ERR&utm_source=meta',
            request: { url: 'https://peanut.me/app?twclid=TW_ERR&utm_source=twitter' },
        })
        expect(JSON.stringify(err)).not.toContain('FB_ERR')
        expect(JSON.stringify(err)).not.toContain('TW_ERR')
        expect(err?.request?.url).toBe('https://peanut.me/app?utm_source=twitter')

        const tx = beforeSendRouteAwareTransaction({
            request: { url: 'https://peanut.me/?gclid=G_TX&utm_campaign=paid' },
        })
        expect(tx?.request?.url).toBe('https://peanut.me/?utm_campaign=paid')

        expect(maskReplayAttribute('title', 'https://peanut.me/?twclid=TW_ATTR&utm_source=x')).not.toContain('TW_ATTR')
        expect(
            maskAdClickIdsInReplayRequest({
                name: 'https://peanut.me/invite?fbclid=FB_REQ&utm_source=ig',
                duration: 0,
                entryType: 'resource',
                startTime: 0,
            }).name
        ).toBe('https://peanut.me/invite?utm_source=ig')
        expect(
            maskReplayNetworkRequest({
                name: 'https://peanut.me/invite?twclid=TW_REQ&utm_source=x',
                duration: 0,
                entryType: 'resource',
                startTime: 0,
            }).name
        ).not.toContain('TW_REQ')
    })
})
