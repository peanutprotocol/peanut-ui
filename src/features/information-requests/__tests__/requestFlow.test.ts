import type { InformationRequestItem } from '@/services/information-requests.types'
import { answersToSend, fileProblem, filesLeft, flowStep, itemAnswered, stepParam } from '../requestFlow'

const text: InformationRequestItem = { id: 'a', template: 'source_of_funds', question: 'Q', answerKinds: ['text'] }
const document: InformationRequestItem = {
    id: 'b',
    template: 'proof_of_address',
    question: 'Q',
    answerKinds: ['document'],
}
const both: InformationRequestItem = { id: 'c', template: 'other', question: 'Q', answerKinds: ['text', 'document'] }
const file = (name: string) => new File([new Uint8Array(1)], name, { type: 'application/pdf' })
const sized = (name: string, size: number, type: string) => ({ name, size, type })

describe('flowStep', () => {
    it('reads an item number, the send step and the result', () => {
        expect(flowStep('2', 3)).toEqual({ kind: 'item', index: 1 })
        expect(flowStep('send', 3)).toEqual({ kind: 'send' })
        expect(flowStep('sent', 0)).toEqual({ kind: 'sent' })
    })

    it('opens the first item for a step the request does not have', () => {
        for (const param of [null, '0', '4', 'x', '1.5']) expect(flowStep(param, 3)).toEqual({ kind: 'item', index: 0 })
        expect(flowStep('send', 0)).toEqual({ kind: 'item', index: 0 })
    })

    it('round-trips through the URL value', () => {
        for (const step of [{ kind: 'item', index: 2 }, { kind: 'send' }, { kind: 'sent' }] as const)
            expect(flowStep(stepParam(step), 3)).toEqual(step)
    })
})

describe('itemAnswered', () => {
    it('needs every kind the item asks for', () => {
        expect(itemAnswered(text, 'From my salary', [])).toBe(true)
        expect(itemAnswered(text, '   ', [])).toBe(false)
        expect(itemAnswered(document, undefined, [file('a.pdf')])).toBe(true)
        expect(itemAnswered(document, 'typed', [])).toBe(false)
        expect(itemAnswered(both, 'typed', [])).toBe(false)
        expect(itemAnswered(both, '', [file('a.pdf')])).toBe(false)
        expect(itemAnswered(both, 'typed', [file('a.pdf')])).toBe(true)
    })
})

describe('fileProblem', () => {
    it('takes pdf, jpeg, png and heic up to 10 MB', () => {
        expect(fileProblem(sized('a.pdf', 10 * 1024 * 1024, 'application/pdf'))).toBeNull()
        expect(fileProblem(sized('a.jpg', 100, 'image/jpeg'))).toBeNull()
        expect(fileProblem(sized('a.png', 100, 'image/png'))).toBeNull()
        expect(fileProblem(sized('a.heic', 100, 'image/heic'))).toBeNull()
        expect(fileProblem(sized('a.pdf', 10 * 1024 * 1024 + 1, 'application/pdf'))).toBe('too_large')
        expect(fileProblem(sized('a.docx', 100, 'application/msword'))).toBe('wrong_type')
        expect(fileProblem(sized('a.tif', 100, 'image/tiff'))).toBe('wrong_type')
    })

    it('reads the extension when the browser gives no type', () => {
        expect(fileProblem(sized('IMG_0001.HEIC', 100, ''))).toBeNull()
        expect(fileProblem(sized('notes.txt', 100, ''))).toBe('wrong_type')
    })
})

describe('filesLeft', () => {
    it('allows three files an item', () => {
        expect(filesLeft([])).toBe(3)
        expect(filesLeft([file('a'), file('b'), file('c')])).toBe(0)
    })
})

describe('answersToSend', () => {
    it('sends the text as typed and only the kinds an item asks for', () => {
        const pdf = file('a.pdf')
        const answers = answersToSend(
            [text, document],
            { a: '  from my sister  ', b: 'not asked' },
            { a: [file('x.pdf')], b: [pdf] }
        )
        expect(answers).toEqual({ a: { text: '  from my sister  ' }, b: { files: [pdf] } })
    })
})
