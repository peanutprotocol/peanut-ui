import type { InformationRequest, InformationRequestItem } from '@/services/information-requests.types'
import {
    afterCheck,
    afterSend,
    answersTaken,
    answersToSend,
    fileProblem,
    filesLeft,
    filesOverRequestLimit,
    flowStep,
    imageTooSmall,
    isValidAdultDate,
    measurable,
    itemAnswered,
    refusedByProvider,
    stepParam,
} from '../requestFlow'

const text: InformationRequestItem = { id: 'a', template: 'source_of_funds', question: 'Q', answerKinds: ['text'] }
const document: InformationRequestItem = {
    id: 'b',
    template: 'proof_of_address',
    question: 'Q',
    answerKinds: ['document'],
}
const both: InformationRequestItem = { id: 'c', template: 'other', question: 'Q', answerKinds: ['text', 'document'] }
const workFields: InformationRequestItem = {
    id: 'w',
    template: 'occupation',
    question: 'Q',
    answerKinds: ['fields'],
    fields: [
        {
            key: 'employmentStatus',
            kind: 'choice',
            required: true,
            options: ['employed', 'retired'],
            value: null,
        },
        {
            key: 'occupation',
            kind: 'occupation',
            required: true,
            options: ['lawyer', 'retired'],
            everyStatus: false,
            value: null,
        },
    ],
}
const taxFields: InformationRequestItem = {
    id: 't',
    template: 'tax_id',
    question: 'Q',
    answerKinds: ['fields', 'document'],
    fields: [
        { key: 'taxId', kind: 'taxId', required: true, format: 'ssn', value: '•••• 1234', masked: true },
        { key: 'hasForeignTaxRegistration', kind: 'toggle', required: false, value: 'no' },
        { key: 'foreignTaxCountry', kind: 'country', required: false, value: null },
        { key: 'foreignTaxId', kind: 'text', required: false, value: null },
    ],
}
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

    it('checks structured fields, respecting jobModeOf, foreign tax conditional fields, and ITIN', () => {
        expect(itemAnswered(workFields, undefined, [], { employmentStatus: 'employed' })).toBe(false)
        expect(itemAnswered(workFields, undefined, [], { employmentStatus: 'employed', occupation: 'lawyer' })).toBe(
            true
        )
        expect(itemAnswered(workFields, undefined, [], { employmentStatus: 'retired' })).toBe(true)

        expect(
            itemAnswered(taxFields, undefined, [file('tax.pdf')], {
                taxId: '•••• 1234',
                hasForeignTaxRegistration: 'no',
            })
        ).toBe(true)
        expect(
            itemAnswered(taxFields, undefined, [file('tax.pdf')], {
                taxId: '•••• 1234',
                hasForeignTaxRegistration: 'yes',
                foreignTaxCountry: 'DE',
            })
        ).toBe(false)
        expect(
            itemAnswered(taxFields, undefined, [file('tax.pdf')], {
                taxId: '•••• 1234',
                hasForeignTaxRegistration: 'yes',
                foreignTaxCountry: 'DE',
                foreignTaxId: 'DE12345',
            })
        ).toBe(true)
        expect(
            itemAnswered(taxFields, undefined, [file('tax.pdf')], {
                taxId: '912-34-5678',
                hasForeignTaxRegistration: 'no',
            })
        ).toBe(false)
        expect(
            itemAnswered(taxFields, undefined, [file('tax.pdf')], {
                taxId: '000000000',
                hasForeignTaxRegistration: 'no',
            })
        ).toBe(false)
        expect(
            itemAnswered(taxFields, undefined, [file('tax.pdf')], {
                taxId: '000-00-0000',
                hasForeignTaxRegistration: 'no',
            })
        ).toBe(false)
    })

    it('validates dateOfBirth format, calendar date, >= 1900, and age >= 18', () => {
        const dobItem: InformationRequestItem = {
            id: 'dob',
            template: 'birth_details',
            question: 'DOB?',
            answerKinds: ['fields'],
            fields: [{ key: 'dateOfBirth', kind: 'text', required: true, value: null }],
        }
        const now = new Date('2026-12-10T12:00:00Z')
        expect(isValidAdultDate('1992-03-18', now)).toBe(true)
        expect(isValidAdultDate('2008-12-10', now)).toBe(true)
        expect(isValidAdultDate('2008-12-11', now)).toBe(false)
        expect(isValidAdultDate('2000-02-29', now)).toBe(true)
        expect(isValidAdultDate('2001-02-29', now)).toBe(false)
        expect(isValidAdultDate('2000-02-30', now)).toBe(false)
        expect(isValidAdultDate('1899-12-31', now)).toBe(false)
        expect(isValidAdultDate('1992-3-18', now)).toBe(false)
        expect(itemAnswered(dobItem, undefined, [], { dateOfBirth: '2000-02-30' })).toBe(false)
        expect(itemAnswered(dobItem, undefined, [], { dateOfBirth: '2020-01-01' })).toBe(false)
        expect(itemAnswered(dobItem, undefined, [], { dateOfBirth: '1992-03-18' })).toBe(true)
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
        // the contract takes HEIC, not HEIF
        expect(fileProblem(sized('a.heif', 100, 'image/heif'))).toBe('wrong_type')
        expect(fileProblem(sized('a.heif', 100, ''))).toBe('wrong_type')
    })

    it('reads the extension when the browser gives no type', () => {
        expect(fileProblem(sized('IMG_0001.HEIC', 100, ''))).toBeNull()
        expect(fileProblem(sized('notes.txt', 100, ''))).toBe('wrong_type')
    })
})

describe('filesLeft', () => {
    it('allows three files an item by default and honors custom maxFiles', () => {
        expect(filesLeft([])).toBe(3)
        expect(filesLeft([file('a'), file('b'), file('c')])).toBe(0)
        expect(filesLeft([file('a')], 2)).toBe(1)
        expect(filesLeft([file('a'), file('b')], 2)).toBe(0)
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

    it('includes structured fields while excluding hidden conditional fields and untouched masked values', () => {
        const pdf = file('tax.pdf')
        const answers = answersToSend(
            [taxFields],
            {},
            { t: [pdf] },
            {
                t: {
                    taxId: '•••• 1234',
                    hasForeignTaxRegistration: 'no',
                    foreignTaxCountry: 'FR',
                    foreignTaxId: 'FR99',
                },
            }
        )
        expect(answers).toEqual({
            t: {
                files: [pdf],
                fields: { hasForeignTaxRegistration: 'no' },
            },
        })
    })
})

describe('filesOverRequestLimit', () => {
    it('holds the 40 MB of one send', () => {
        const big = (name: string) => ({ name, size: 10 * 1024 * 1024, type: 'application/pdf' }) as File
        expect(filesOverRequestLimit({ a: [big('1'), big('2')], b: [big('3'), big('4')] })).toBe(false)
        expect(filesOverRequestLimit({ a: [big('1'), big('2'), big('3')], b: [big('4'), big('5')] })).toBe(true)
    })
})

const request = (patch: Partial<InformationRequest>): InformationRequest => ({
    id: 'r',
    provider: 'bridge',
    state: 'open',
    deadline: '2027-01-04T00:00:00.000Z',
    onExpiry: 'close_request',
    itemCount: 1,
    version: 'v1',
    items: [text],
    submission: null,
    ...patch,
})

describe('afterSend', () => {
    it('moves to the result, the error or a check', () => {
        expect(afterSend({ kind: 'sent' })).toEqual({ status: { kind: 'sent' } })
        expect(afterSend({ kind: 'failed' })).toEqual({ status: { kind: 'failed' } })
        expect(afterSend({ kind: 'refused' })).toEqual({ status: { kind: 'refused' } })
        expect(afterSend({ kind: 'unknown' })).toEqual({ status: { kind: 'checking', after: 'unknown' } })
        expect(afterSend({ kind: 'changed' })).toEqual({ status: { kind: 'checking', after: 'changed' } })
    })

    it('sends the user back to the item whose file cannot go', () => {
        expect(afterSend({ kind: 'invalid', itemId: 'b', problem: 'image_too_small' })).toEqual({
            status: { kind: 'ready' },
            itemProblem: { itemId: 'b', problem: 'image_too_small' },
        })
        expect(afterSend({ kind: 'invalid', itemId: 'b', problem: 'file_type' }).itemProblem?.problem).toBe(
            'wrong_type'
        )
    })

    it('sends the user back to the item whose structured field was refused', () => {
        expect(
            afterSend({
                kind: 'invalid',
                itemId: 't',
                problem: 'invalid_field',
                fieldErrors: { taxId: 'invalid_tax_id' },
            })
        ).toEqual({
            status: { kind: 'ready' },
            itemFieldErrors: { itemId: 't', fieldErrors: { taxId: 'invalid_tax_id' } },
        })
    })

    it('reads the request again for a refusal the app checks before it sends', () => {
        expect(afterSend({ kind: 'invalid', itemId: 'a', problem: 'missing_text' }).status).toEqual({
            kind: 'checking',
            after: 'changed',
        })
        expect(afterSend({ kind: 'invalid', itemId: 't', problem: 'invalid_field' }).status).toEqual({
            kind: 'checking',
            after: 'changed',
        })
        expect(afterSend({ kind: 'invalid', problem: 'invalid_answer' }).status.kind).toBe('checking')
    })
})

describe('afterCheck', () => {
    it('shows the result once the provider has the answers or the API is sending them', () => {
        for (const status of ['accepted', 'unconfirmed', 'sending'] as const)
            expect(afterCheck('unknown', request({ submission: { status, at: '2026-12-02T10:00:00Z' } }))).toEqual({
                kind: 'sent',
            })
        expect(afterCheck('unknown', request({ state: 'in_review', items: [] }))).toEqual({ kind: 'sent' })
        expect(answersTaken(request({}))).toBe(false)
    })

    it('offers another send only once the app knows nothing arrived', () => {
        expect(afterCheck('unknown', request({}))).toEqual({ kind: 'failed' })
        expect(
            afterCheck('unknown', request({ submission: { status: 'rejected', reason: 'not_received', at: 'x' } }))
        ).toEqual({ kind: 'failed' })
        expect(afterCheck('unknown', 'read_failed')).toEqual({ kind: 'check_failed', after: 'unknown' })
    })

    it('sends a refusal to support and a change back to the answers', () => {
        expect(
            afterCheck('unknown', request({ submission: { status: 'rejected', reason: 'refused', at: 'x' } }))
        ).toEqual({ kind: 'refused' })
        expect(afterCheck('changed', request({}))).toEqual({ kind: 'ready' })
        expect(afterCheck('changed', null)).toEqual({ kind: 'ready' })
    })
})

describe('the image size check at pick time', () => {
    it('measures JPG and PNG only', () => {
        expect(measurable({ name: 'a.jpg', type: 'image/jpeg' })).toBe(true)
        expect(measurable({ name: 'a.png', type: 'image/png' })).toBe(true)
        expect(measurable({ name: 'A.PNG', type: '' })).toBe(true)
        expect(measurable({ name: 'a.heic', type: 'image/heic' })).toBe(false)
        expect(measurable({ name: 'a.pdf', type: 'application/pdf' })).toBe(false)
    })

    it('refuses under 200 px on either side, and leaves an unknown size to the API', () => {
        expect(imageTooSmall({ width: 199, height: 800 })).toBe(true)
        expect(imageTooSmall({ width: 800, height: 150 })).toBe(true)
        expect(imageTooSmall({ width: 200, height: 200 })).toBe(false)
        expect(imageTooSmall(null)).toBe(false)
    })
})

describe('refusedByProvider', () => {
    it("reads the provider's refusal from the recorded submission", () => {
        expect(refusedByProvider(request({ submission: { status: 'rejected', reason: 'refused', at: 'x' } }))).toBe(
            true
        )
        expect(
            refusedByProvider(request({ submission: { status: 'rejected', reason: 'not_received', at: 'x' } }))
        ).toBe(false)
        expect(refusedByProvider(request({}))).toBe(false)
    })
})
