import { RECEIVE_SOURCES, SEND_TO_COUNTRIES } from './corridors'
import { countryIso2, localCountryName } from './country-display'

describe('countryIso2', () => {
    // a slug without an ISO-2 code loses its flag and its localized name, and its
    // link-preview card falls back to the plain layout
    it.each([...new Set([...RECEIVE_SOURCES, ...SEND_TO_COUNTRIES])])('resolves the route slug %s', (slug) => {
        expect(countryIso2(slug)).toMatch(/^[a-z]{2}$/)
    })

    it('maps united-states to the catalog path usa', () => {
        expect(countryIso2('united-states')).toBe('us')
        expect(localCountryName('united-states', 'es-419')).toBe('Estados Unidos')
    })
})
