import { withCapNudgeProvider } from '../capNudgeProvider'

// Neon risk review, 1 Dec: the old limits page offered Brazilians "Verify income" at Manteca's cap. In
// "Providers and limits" the step shows only beside Manteca Brazil, which a resident of Brazil never had.
describe('withCapNudgeProvider', () => {
    it('adds Manteca Brazil for a resident of Brazil at the BRL cap', () => {
        expect(withCapNudgeProvider(['avenia-br'], 'BRL')).toEqual(['avenia-br', 'manteca-br'])
    })
    it('keeps the list when the entity at the cap is already in it', () => {
        expect(withCapNudgeProvider(['manteca-ar', 'manteca-br'], 'ARS')).toEqual(['manteca-ar', 'manteca-br'])
    })
    it('adds nothing below the cap', () => {
        expect(withCapNudgeProvider(['avenia-br'], undefined)).toEqual(['avenia-br'])
    })
})
