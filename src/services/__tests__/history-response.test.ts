import { parseHistoryPage } from '../history-response'

const ENTRY = { uuid: 'entry-1', type: 'SEND', amount: '1.00', timestamp: '2026-11-30T00:00:00.000Z' }
const PAGE = { entries: [ENTRY], cursor: 'next', hasMore: true }

describe('parseHistoryPage (PEANUT-UI-V2T)', () => {
    it('accepts a valid page and keeps each entry as sent', () => {
        expect(parseHistoryPage(PAGE)).toEqual(PAGE)
    })

    it('accepts the last page, with no cursor', () => {
        expect(parseHistoryPage({ entries: [], hasMore: false })).toEqual({ entries: [], hasMore: false })
        expect(parseHistoryPage({ entries: [], cursor: null, hasMore: false })).toEqual({
            entries: [],
            hasMore: false,
        })
    })

    it.each([
        ['an empty object', {}],
        ['null', null],
        ['an array', [ENTRY]],
        ['entries that are an object', { ...PAGE, entries: {} }],
        ['entries that are a string', { ...PAGE, entries: 'none' }],
        ['a missing hasMore', { entries: [ENTRY] }],
        ['a numeric cursor', { ...PAGE, cursor: 2 }],
        ['an entry that is not an object', { ...PAGE, entries: ['entry-1'] }],
        ['an entry without a uuid', { ...PAGE, entries: [{ ...ENTRY, uuid: undefined }] }],
        ['an entry with a numeric uuid', { ...PAGE, entries: [{ ...ENTRY, uuid: 1 }] }],
    ])('rejects %s', (_, body) => {
        expect(parseHistoryPage(body)).toBeNull()
    })
})
