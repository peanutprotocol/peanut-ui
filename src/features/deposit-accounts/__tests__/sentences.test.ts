import { sentences } from '../sentences'

describe('sentences', () => {
    it('puts one space between two sentences, and none after a Chinese full stop', () => {
        expect(sentences('One.', false, 'Two.')).toBe('One. Two.')
        expect(sentences('第一句。', '第二句。')).toBe('第一句。第二句。')
    })
})
