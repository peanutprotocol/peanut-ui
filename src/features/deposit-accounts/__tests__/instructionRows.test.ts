import {
    acceptedRails,
    corridorNeedsReference,
    instructionRowKeys,
    instructionRows,
    namedRails,
    type RailLabels,
} from '../instructionRows'
import type { DepositInstructions, DepositRowKey, DepositRowLabels } from '../types'

const railLabels: RailLabels = {
    sepa: 'SEPA',
    sepa_instant: 'SEPA',
    ach_push: 'ACH',
    fednow: 'FedNow',
    rtp: 'RTP',
    wire: 'Wire',
    fallback: 'Bank transfer',
}

// the label is not what this file decides; a key echo keeps the assertions
// about which rows render, in which order
const labels = new Proxy({} as DepositRowLabels, { get: (_t, key: string) => `label:${key}` })

const keysOf = (instructions: DepositInstructions) => instructionRowKeys(instructions, railLabels).map((row) => row.key)

/**
 * Which rows a details card shows is decided by the fields the provider sent,
 * never by the currency. Each corridor below is the shape the backend really
 * returns for it, so a corridor losing a row is a test failure rather than a
 * payer staring at a form field they cannot fill.
 */
describe('instructionRowKeys renders the rows a corridor actually has', () => {
    it('SEPA: IBAN and BIC, no account number', () => {
        expect(
            keysOf({
                accountHolderName: 'Ana Pérez',
                bankName: 'Bank of Nowhere',
                iban: 'DE89370400440532013000',
                bic: 'NOWWDEFF',
                paymentRails: ['sepa', 'sepa_instant'],
            })
        ).toEqual(['accountHolder', 'bank', 'iban', 'bic', 'accepts'])
    })

    it('ACH: account and routing numbers', () => {
        expect(
            keysOf({
                accountHolderName: 'Ana Pérez',
                bankName: 'Lead Bank',
                accountNumber: '123456789',
                routingNumber: '101019644',
                bankAddress: '1801 Main St',
                paymentRails: ['ach_push', 'wire'],
            })
        ).toEqual(['accountHolder', 'bank', 'accountNumber', 'routingNumber', 'bankAddress', 'accepts'])
    })

    it('Faster Payments: sort code and account number, no IBAN', () => {
        expect(
            keysOf({
                accountHolderName: 'Ana Pérez',
                bankName: 'Modulr',
                sortCode: '04-06-05',
                accountNumber: '12345678',
                paymentRails: ['faster_payments'],
            })
        ).toEqual(['accountHolder', 'bank', 'sortCode', 'accountNumber', 'accepts'])
    })

    it('SPEI: a CLABE and no bank name', () => {
        expect(
            keysOf({
                accountHolderName: 'Ana Pérez',
                clabe: '646180111812345678',
                paymentRails: ['spei'],
            })
        ).toEqual(['accountHolder', 'clabe', 'accepts'])
    })

    /**
     * The Colombian account is credited by key AND reference: Bridge returns
     * a `deposit_message` the payer has to put on the transfer, and a transfer
     * without it is not matched. The row used to be dropped on the floor, so a
     * payer copying the details sent money that never arrived.
     */
    it('Bre-B: the key, then the reference the payer must add', () => {
        expect(
            keysOf({
                accountHolderName: 'Ana Pérez',
                bankName: 'Banco de Bogotá',
                breBKey: '@DEMO123',
                depositMessage: 'PEANUT-7F3A',
                bankAddress: 'Calle 1',
                paymentRails: ['bre_b'],
            })
        ).toEqual(['accountHolder', 'bank', 'breBKey', 'reference', 'bankAddress', 'accepts'])
    })

    it('the row order follows the transfer form: who, where, which account, what it takes', () => {
        expect(
            keysOf({
                accountHolderName: 'Ana Pérez',
                bankName: 'Banco',
                iban: 'DE89',
                bic: 'NOWWDEFF',
                bankAddress: 'Calle 1',
                beneficiaryAddress: 'Calle 2',
                paymentRails: ['sepa'],
            })
        ).toEqual(['accountHolder', 'bank', 'iban', 'bic', 'bankAddress', 'beneficiaryAddress', 'accepts'])
    })

    it('drops every row the provider left empty, and the accepts row with no rail', () => {
        expect(keysOf({ accountHolderName: 'Ana Pérez', bankName: '', iban: undefined, paymentRails: [] })).toEqual([
            'accountHolder',
        ])
    })
})

describe('acceptedRails', () => {
    it('names each rail once, even when two ids resolve to the same name', () => {
        expect(acceptedRails({ accountHolderName: 'A', paymentRails: ['sepa', 'sepa_instant'] }, railLabels)).toBe(
            'SEPA'
        )
    })

    it('falls back to generic wording for a rail nobody has named yet', () => {
        expect(acceptedRails({ accountHolderName: 'A', paymentRails: ['transfer_ar'] }, railLabels)).toBe(
            'Bank transfer'
        )
    })
})

/**
 * TASK-25580: Bridge lists `fednow` for both US instant networks, so an account
 * that lists it takes RTP too.
 */
describe('namedRails names RTP wherever the account takes FedNow', () => {
    it('names RTP right after FedNow, in the provider order', () => {
        expect(namedRails(['ach_push', 'fednow', 'wire'], railLabels)).toEqual(['ACH', 'FedNow', 'RTP', 'Wire'])
    })

    it('names no RTP on an account without FedNow', () => {
        expect(namedRails(['ach_push', 'wire'], railLabels)).toEqual(['ACH', 'Wire'])
    })

    it('names RTP once if the provider ever lists it as well', () => {
        expect(namedRails(['fednow', 'rtp'], railLabels)).toEqual(['FedNow', 'RTP'])
    })
})

describe('instructionRows labels the rows and says which can be copied', () => {
    const rows = instructionRows(
        { accountHolderName: 'Ana Pérez', iban: 'DE89', paymentRails: ['sepa'] },
        labels,
        railLabels
    )

    it('labels every row from the catalog', () => {
        expect(rows.map((row) => row.label)).toEqual(['label:accountHolder', 'label:iban', 'label:accepts'])
    })

    it('offers copy on the values a payer pastes, and not on what the account accepts', () => {
        const copyable = (key: DepositRowKey) => rows.find((row) => row.key === key)?.copyable
        expect(copyable('iban')).toBe(true)
        expect(copyable('accepts')).toBe(false)
    })
})

it.each([
    ['brCode', '000201-example-pix-code'],
    ['breBKey', '@DEMO123'],
])('shows %s as a copyable provider instruction', (field, value) => {
    const rows = instructionRows(
        { accountHolderName: 'Demo User', paymentRails: [], [field]: value },
        labels,
        railLabels
    )
    expect(rows).toContainEqual({ key: field, label: `label:${field}`, value, copyable: true })
})

describe('corridorNeedsReference', () => {
    it('names the Colombian corridor and nothing else', () => {
        expect(corridorNeedsReference('BANK_TRANSFER_CO')).toBe(true)
        expect(corridorNeedsReference('SEPA_EU')).toBe(false)
        expect(corridorNeedsReference('ACH_US')).toBe(false)
    })
})
