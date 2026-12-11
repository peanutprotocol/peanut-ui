import { builtRows } from '../marketing/social-preview/social-preview-data'

const ids = (fixtureIds: string[]) => builtRows(fixtureIds).map(({ id }) => id)

describe('social preview catalog: built rows', () => {
    it('lists a card only when a fixture carries its own id, not when another card shares its template', () => {
        // H1, H2, H3, H5 and H9 share the headline template
        expect(ids(['H1'])).toEqual(['H1'])
    })

    it('matches fixture ids with a suffix, and never H1 for H10', () => {
        expect(ids(['D-A.en', 'D-A.es-AR', 'P.pt-BR', 'H10'])).toEqual(['D-A', 'H10', 'P'])
    })

    it('ignores edge-case fixtures that carry no card id', () => {
        expect(ids(['default.page-title', 'page.split'])).toEqual([])
    })
})
