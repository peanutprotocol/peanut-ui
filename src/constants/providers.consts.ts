import type { ProviderId, ProviderRecord } from '@/types/provider.types'

export const CARD_ISSUER_NAME = 'Nimbus LLC d/b/a Third National'

/**
 * The legal entities behind each provider, for the "not us" disclosure
 * (Brazil Resolution 520, TASK-23295). Every fact here was checked against a
 * public register; anything unverified is left out on purpose.
 */
export const PROVIDERS: Record<ProviderId, ProviderRecord> = {
    'bridge-us': {
        id: 'bridge-us',
        brand: 'Bridge',
        legalName: 'Bridge Building Inc',
        registeredOffice: ['1209 Orange St', 'Wilmington DE 19801'],
        registration: 'Delaware 7189238',
        regulator: 'US state money transmitter licenses (NMLS 2450917)',
        role: 'bridge',
        userContract: true,
        termsUrl: 'https://www.bridge.xyz/legal/us-terms/bridge-building-inc',
        termsName: 'bridgeUs',
        privacyUrl: 'https://www.bridge.xyz/legal/us-privacy-policy/bridge-building-inc',
        support: 'support@bridge.xyz · (888) 523-6133',
    },
    'bridge-eea': {
        id: 'bridge-eea',
        brand: 'Bridge',
        legalName: 'Bridge Building S.A.',
        registeredOffice: ['33, Boulevard Prince Henri', 'L-1724 Luxembourg'],
        registration: 'RCS Luxembourg B298785 · LEI 254900MVWQXMF77YZP65',
        taxId: 'VAT LU37059083',
        regulator: 'CSSF: MiCA CASP N00000012 · EMI W00000024 (passported to the EEA)',
        role: 'bridgeEea',
        userContract: true,
        termsUrl: 'https://www.bridge.xyz/legal/eea-user-terms/bridge-building-s-a',
        termsName: 'bridgeEea',
        privacyUrl: 'https://www.bridge.xyz/legal/eea-privacy-policy/bridge-building-s-a',
        support: 'support@bridge.xyz',
    },
    'bridge-row': {
        id: 'bridge-row',
        brand: 'Bridge',
        legalName: 'Bridge Building Limited',
        registeredOffice: [
            'c/o Ogier Global (BVI) Limited, Ritter House, Wickhams Cay II',
            'Road Town, Tortola VG1110',
            'British Virgin Islands',
        ],
        registration: 'BVI company 2149703',
        role: 'bridge',
        userContract: true,
        termsUrl: 'https://www.bridge.xyz/legal/row-user-terms/bridge-building-limited',
        termsName: 'bridgeRow',
        privacyUrl: 'https://www.bridge.xyz/legal/row-privacy-policy/bridge-building-limited',
        support: 'support@bridge.xyz · (888) 523-6133',
    },
    // used when we cannot say which Bridge entity applies
    bridge: {
        id: 'bridge',
        brand: 'Bridge',
        role: 'bridge',
        userContract: true,
        termsUrl: 'https://www.bridge.xyz/legal',
        termsName: 'bridge',
        answersFor: { provider: 'BRIDGE' },
    },
    'manteca-ar': {
        id: 'manteca-ar',
        brand: 'Manteca',
        legalName: 'SIXALIME S.A.U.',
        registeredOffice: ['República de la India 2781', 'CABA'],
        taxId: 'CUIT 30-71678854-3',
        // QR payments run through Plus Billetera S.A. (manteca.dev/es/licenses; BCRA PSP register, 2026-12-01)
        // registers' own names, as the CNV line already is: no English inside a Spanish or Portuguese sheet
        regulator:
            'CNV: Proveedor de Servicios de Activos Virtuales (PSAV) No. 21 · BCRA: Proveedor de Servicios de Pago (PSP) No. 34.533, Plus Billetera S.A.',
        role: 'mantecaAr',
        userContract: true,
        termsUrl: 'https://manteca.dev/es/tyc/arg/crypto',
        privacyUrl: 'https://manteca.dev/es/pp/crypto',
        support: 'hola@manteca.dev · soporte@manteca.dev',
        answersFor: { provider: 'MANTECA', currency: 'ARS' },
    },
    // TODO: brand only until manteca confirms which brazilian entity we may name. manteca asked us to
    // take the entity down on 2026-10-28 while its lawyers review it. once they confirm, add back
    // legalName, registeredOffice and taxId here, and the same entity to the statement PDF
    // (peanut-api-ts src/activity-export/labels.ts, mantecaBr)
    'manteca-br': {
        id: 'manteca-br',
        brand: 'Manteca',
        role: 'mantecaBr',
        userContract: true,
        termsUrl: 'https://manteca.dev/brazil-politicas/tec',
        privacyUrl: 'https://manteca.dev/brazil-politicas/pdp',
        support: 'brazil@manteca.dev',
        answersFor: { provider: 'MANTECA', currency: 'BRL' },
    },
    // Pix deposits for residents of Brazil, and Pix withdrawals, sends and QR payments for every residence
    // (TASK-24947). Legal name, CNPJ and address as read on the Receita Federal register (2026-12-01).
    // Not authorised by the BCB: its application under Res. BCB 520/2025 art. 88 is "em exame" on the
    // BCB's list of applicants (updated 2026-11-06), which lets it operate until the BCB decides. The
    // dynamic Pix code and the payout name this entity as the payee.
    'avenia-br': {
        id: 'avenia-br',
        brand: 'Avenia',
        legalName: 'AVENIA SOCIEDADE PRESTADORA DE SERVICOS DE ATIVOS VIRTUAIS LTDA',
        registeredOffice: ['Rua Tabapuã 82, conj. 301 e 302, Itaim Bibi', 'São Paulo, SP 04533-000'],
        taxId: 'CNPJ 50.224.164/0001-70',
        payoutBank: 'Stark Bank',
        regulator: 'BCB: pedido de autorização em exame (Resolução BCB 520/2025)',
        role: 'aveniaBr',
        userContract: true,
        // confirm in writing from Avenia: the address comes from a partner's terms that point to it, not from Avenia
        termsUrl: 'https://app.avenia.io/Avenia-TC.pdf',
        termsName: 'aveniaBr',
        answersFor: { provider: 'AVENIA' },
    },
    // peanut is rhino's customer; the user never signs rhino's terms.
    // grade B in the register: legal name, role and documents only
    rhino: {
        id: 'rhino',
        brand: 'Rhino.fi',
        legalName: 'Liquidity Labs Holdings Limited',
        role: 'rhino',
        userContract: false,
        termsUrl: 'https://rhino.fi/legal-policies-and-documentation/terms-conditions',
        privacyUrl: 'https://rhino.fi/legal-policies-and-documentation/privacy-policy',
        answersFor: { provider: 'RHINO' },
    },
    // rain is the brand users know, so the row names it; the issuer's legal
    // details stay in the sheet (konrad, TASK-23295)
    'third-national': {
        id: 'third-national',
        brand: 'Rain',
        legalName: CARD_ISSUER_NAME,
        registeredOffice: ['273 Ave Ponce de León, Estudio 6', 'San Juan, PR 00917'],
        registration: 'NMLS 2612780',
        // no regulator: the OCIF licence TM-0207 is self-stated, not yet checked on the register
        role: 'thirdNational',
        programManager: 'Rain (Signify Holdings, Inc.)',
        userContract: true,
        privacyUrl: 'https://legal.raincards.xyz/legal/privacy-policy',
        support: 'support@peanut.me · info@3rdnational.com',
        answersFor: { provider: 'RAIN' },
    },
}
