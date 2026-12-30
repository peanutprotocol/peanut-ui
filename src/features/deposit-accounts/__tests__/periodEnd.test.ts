import { periodEnd } from '../periodEnd'

describe('periodEnd', () => {
    it.each([
        ['a day in the middle, at the next midnight', '2027-01-15T12:00:00.000Z', '2027-07-16T00:00:00.000Z'],
        ['a midnight stays, so a renewal adds whole months', '2027-06-30T00:00:00.000Z', '2027-12-30T00:00:00.000Z'],
        ['never past the end of a shorter month', '2027-08-31T00:00:00.000Z', '2028-02-29T00:00:00.000Z'],
        ['over the end of the year', '2027-10-01T00:00:00.000Z', '2028-04-01T00:00:00.000Z'],
    ])('%s', (_name, from, until) => {
        expect(periodEnd(new Date(from), 6)).toBe(until)
    })
})
