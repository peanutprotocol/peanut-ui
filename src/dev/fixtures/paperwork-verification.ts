// Smart Paperwork Verification screens (api#1816 contract). /verify reads the questions, the
// plan and the identity status; ?step=<id> opens any question step.
//
// Dependency-free like registry.ts (Playwright loads it).

import type { Fixture } from './types'
import type { FeatureReportEntry } from '@/types/capabilities'
import { DUPLICATE_IDENTITY } from './verification'

// A slice of the 858 Peanut job codes (one list for Rain and Bridge): enough to search and to show the popular list.
const OCCUPATIONS = [
    'accountant_and_auditor',
    'actor',
    'architect',
    'cashier',
    'chief_executive',
    'customer_service_representative',
    'dental_hygienist',
    'electrician',
    'graphic_designer',
    'lawyer',
    'marketing_manager',
    'registered_nurse',
    'retail_salesperson',
    'retired',
    'software_developer_applications',
    'student',
    'taxi_driver',
    'unemployed',
    'waiter_or_waitress',
    'web_developer',
]
const MONTHLY_PAYMENTS = ['0_4999', '5000_9999', '10000_49999', '50000_plus']
const YES_NO = ['yes', 'no']
const USPS_CODES =
    'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR GU VI AS MP'.split(
        ' '
    )

const choice = (key: string, options: string[], value: string | null = null) => ({
    key,
    kind: 'choice',
    required: true,
    options,
    value,
})

const CARD_PURPOSES = ['personal_spending', 'travel', 'online_shopping', 'bills', 'business_expenses']
const BANK_PURPOSES = [
    'charitable_donations',
    'ecommerce_retail_payments',
    'investment_purposes',
    'operating_a_company',
    'payments_to_friends_or_family_abroad',
    'personal_or_living_expenses',
    'protect_wealth',
    'purchase_goods_and_services',
    'receive_payment_for_freelancing',
    'receive_salary',
]
const SALARIES = ['under_25k', '25k_50k', '50k_100k', '100k_200k', 'over_200k']
const VOLUMES = ['under_1k', '1k_5k', '5k_10k', 'over_10k']
const EMPLOYMENT = ['employed', 'homemaker', 'retired', 'self_employed', 'student', 'unemployed']
const SOURCES = [
    'company_funds',
    'ecommerce_reseller',
    'gambling_proceeds',
    'gifts',
    'government_benefits',
    'inheritance',
    'investments_loans',
    'pension_retirement',
    'salary',
    'sale_of_assets_real_estate',
    'savings',
    'someone_elses_funds',
]

/** A Bridge account refused over the postal code of the verified address (api resolver, `INVALID_BRIDGE_POSTAL_CODE`). */
const BANK_POSTAL_REFUSED: FeatureReportEntry = {
    state: 'refused',
    reason: 'invalid_bank_postal_code',
    action: 'contact-support',
    provider: 'bridge',
}
const LOCAL_NOT_HERE: FeatureReportEntry = { state: 'refused', reason: 'local_residence_unsupported', offered: false }

const ADD_BANK_MONEY = {
    id: 'money',
    features: ['bank'],
    answered: false,
    fields: [
        choice('sourceOfFunds', SOURCES),
        choice('bankMonthlyPayments', MONTHLY_PAYMENTS),
        choice('actingAsIntermediary', YES_NO),
    ],
}

const address = (residence: string, cardFeature: boolean) => ({
    id: 'address',
    features: ['base'],
    answered: false,
    fields: [
        { key: 'street', kind: 'text', required: true, value: null },
        { key: 'buildingNumber', kind: 'text', required: false, value: null },
        { key: 'town', kind: 'text', required: true, value: null },
        residence === 'US'
            ? { key: 'state', kind: 'choice', required: true, options: USPS_CODES, value: null }
            : { key: 'state', kind: 'text', required: cardFeature, value: null },
        { key: 'postCode', kind: 'text', required: true, value: null },
        { key: 'country', kind: 'country', required: true, locked: true, value: residence },
    ],
})

/** A US remote earner who picked bank + card at signup: SSN, no Bridge extras. */
const US_STEPS = [
    { id: 'purpose', features: ['card'], answered: false, fields: [choice('cardPurpose', CARD_PURPOSES)] },
    {
        id: 'work',
        features: ['card'],
        answered: false,
        fields: [{ key: 'occupation', kind: 'occupation', required: true, options: OCCUPATIONS, value: null }],
    },
    {
        id: 'money',
        features: ['card'],
        answered: false,
        fields: [choice('annualSalary', SALARIES), choice('expectedMonthlyVolume', VOLUMES)],
    },
    {
        id: 'birth',
        features: ['base'],
        answered: false,
        fields: [{ key: 'countryOfBirth', kind: 'country', required: true, value: null }],
    },
    address('US', true),
    {
        id: 'phone',
        features: ['card'],
        answered: false,
        fields: [{ key: 'phone', kind: 'phone', required: true, value: null }],
    },
    {
        id: 'tax',
        features: ['base'],
        answered: false,
        fields: [{ key: 'taxId', kind: 'taxId', required: true, format: 'ssn', value: null }],
    },
]

/** A Philippine resident (Bridge high risk) with bank + card: the most answers per screen. */
const PH_STEPS = [
    {
        id: 'purpose',
        features: ['card', 'bank'],
        answered: false,
        fields: [choice('cardPurpose', CARD_PURPOSES), choice('bankPurpose', BANK_PURPOSES)],
    },
    {
        id: 'work',
        features: ['card', 'bank'],
        answered: false,
        fields: [
            {
                key: 'occupation',
                kind: 'occupation',
                required: true,
                options: OCCUPATIONS,
                value: null,
                everyStatus: true,
            },
            choice('employmentStatus', EMPLOYMENT),
        ],
    },
    {
        id: 'money',
        features: ['card', 'bank'],
        answered: false,
        fields: [
            choice('annualSalary', SALARIES, '25k_50k'),
            choice('expectedMonthlyVolume', VOLUMES, '1k_5k'),
            choice('sourceOfFunds', SOURCES, 'salary'),
            choice('bankMonthlyPayments', MONTHLY_PAYMENTS),
            choice('actingAsIntermediary', YES_NO),
        ],
    },
    {
        id: 'birth',
        features: ['base'],
        answered: false,
        fields: [{ key: 'countryOfBirth', kind: 'country', required: true, value: 'PH' }],
    },
    address('PH', true),
    {
        id: 'phone',
        features: ['card'],
        answered: false,
        fields: [{ key: 'phone', kind: 'phone', required: true, value: null }],
    },
    {
        id: 'tax',
        features: ['base'],
        answered: false,
        fields: [{ key: 'taxId', kind: 'taxId', required: true, format: null, value: null }],
    },
]

const toggle = (key: string, value: string | null = null) => ({ key, kind: 'toggle', required: true, value })
const MARITAL = ['single', 'married', 'divorced', 'widowed']

/** A German resident with bank + card: the nationality and Bridge's EEA birth place on top of the card's answers. */
const DE_STEPS = [
    {
        id: 'purpose',
        features: ['card', 'bank'],
        answered: false,
        fields: [choice('cardPurpose', CARD_PURPOSES), choice('bankPurpose', BANK_PURPOSES)],
    },
    {
        id: 'work',
        features: ['card'],
        answered: false,
        fields: [{ key: 'occupation', kind: 'occupation', required: true, options: OCCUPATIONS, value: null }],
    },
    {
        id: 'money',
        features: ['card'],
        answered: false,
        fields: [choice('annualSalary', SALARIES), choice('expectedMonthlyVolume', VOLUMES)],
    },
    {
        id: 'birth',
        features: ['base', 'bank'],
        answered: false,
        fields: [
            { key: 'countryOfBirth', kind: 'country', required: true, value: 'DE' },
            { key: 'cityOfBirth', kind: 'place', required: true, countryField: 'countryOfBirth', value: null },
            { key: 'nationality', kind: 'country', required: true, value: null },
        ],
    },
    address('DE', true),
    {
        id: 'phone',
        features: ['card'],
        answered: false,
        fields: [{ key: 'phone', kind: 'phone', required: true, value: null }],
    },
    {
        id: 'tax',
        features: ['base'],
        answered: false,
        fields: [{ key: 'taxId', kind: 'taxId', required: true, format: null, value: null }],
    },
]

const MANTECA_BIRTH = {
    id: 'birth',
    features: ['base', 'local'],
    answered: false,
    fields: [choice('maritalStatus', MARITAL)],
}
const DECLARATIONS = {
    id: 'declarations',
    features: ['local'],
    answered: false,
    fields: [toggle('isFatca'), toggle('isPep'), toggle('isFep')],
}

/** An Argentine resident with local transfers + card: Manteca's answers (the declarations right after the card's taps, US question first, then marital status and CUIT; no job, which Manteca takes from the CUIT). */
const AR_STEPS = [
    { id: 'purpose', features: ['card'], answered: false, fields: [choice('cardPurpose', CARD_PURPOSES)] },
    {
        id: 'work',
        features: ['card'],
        answered: false,
        fields: [{ key: 'occupation', kind: 'occupation', required: true, options: OCCUPATIONS, value: null }],
    },
    {
        id: 'money',
        features: ['card'],
        answered: false,
        fields: [choice('annualSalary', SALARIES), choice('expectedMonthlyVolume', VOLUMES)],
    },
    DECLARATIONS,
    MANTECA_BIRTH,
    address('AR', true),
    {
        id: 'phone',
        features: ['card', 'local'],
        answered: false,
        fields: [{ key: 'phone', kind: 'phone', required: true, value: null }],
    },
    {
        id: 'tax',
        features: ['base', 'local'],
        answered: false,
        fields: [{ key: 'taxId', kind: 'taxId', required: true, format: 'cuit', value: null }],
    },
]

/** A Brazilian resident with local transfers + card: Manteca's table adds the sex on the ID beside the marital status. */
const BR_STEPS = AR_STEPS.map((step) => {
    if (step === MANTECA_BIRTH)
        return { ...step, fields: [choice('sex', ['female', 'male', 'other']), choice('maritalStatus', MARITAL)] }
    if (step === DECLARATIONS) return { ...step, fields: [toggle('isFatca'), toggle('isPep')] }
    if (step.id === 'address') return address('BR', true)
    if (step.id === 'tax')
        return { ...step, fields: [{ key: 'taxId', kind: 'taxId', required: true, format: 'cpf', value: null }] }
    return step
})

const answered = (steps: typeof US_STEPS) => steps.map((step) => ({ ...step, answered: true }))

const questions = (residence: string, steps: unknown[], firstUnanswered: string | null, attemptId = 'vo-attempt') => ({
    available: true,
    attemptId,
    residence,
    steps,
    firstUnanswered,
    progress: { done: 1, total: (steps as unknown[]).length + 2 },
})

const plan = (
    proofOfAddress: 'suggested' | null = null,
    features = { qr: true, bank: true, local: false, card: true }
) => ({
    available: true,
    activeAttemptId: 'vo-attempt',
    policyVersion: 'fixture-paperwork-verification',
    flow: 'verify-once',
    proofOfAddress,
    proofOfAddressIdCountries: ['PH'],
    features,
    routes: [
        {
            id: 'base',
            documents: [
                {
                    key: 'identity',
                    code: 'IDENTITY',
                    requiredBy: ['SUMSUB'],
                    types: ['PASSPORT', 'ID_CARD', 'DRIVERS', 'RESIDENCE_PERMIT'],
                    countries: ['US', 'PH', 'MX', 'IT', 'DE', 'ES', 'GB', 'AR', 'BR'],
                },
            ],
        },
    ],
})

// An approved identity leaves no attempt open: the API names only a READY, COLLECTING or IN_REVIEW one.
const approvedPlan = (...args: Parameters<typeof plan>) => ({ ...plan(...args), activeAttemptId: null })

const profile = (canonicalStatus: string) => ({
    identity: { verificationId: 'vo-identity', applicantId: null, canonicalStatus, status: 'pending' },
    attempts: [],
})

const asking = (residence: string, steps: unknown[]) => ({
    'GET /users/kyc/questions': questions(residence, steps, 'purpose'),
    'GET /users/kyc/plan': plan(),
    'GET /users/kyc/profile': profile('NOT_STARTED'),
})

/** Rain asks for the identity document again, in its own portal (the card's second document task). */
const CARD_IDENTITY_TASK = { key: 'rain-hosted:identity', kind: 'rain-hosted', purpose: 'rain-card' } as const

export const PAPERWORK_VERIFICATION_FIXTURES: Record<string, Fixture> = {
    ...Object.fromEntries(
        (
            [
                ['us-address', {}],
                [
                    'us-address-filled',
                    {
                        street: 'Valencia Street',
                        buildingNumber: '1450',
                        town: 'San Francisco',
                        state: 'CA',
                        postCode: '94110',
                    },
                ],
            ] as Array<[string, Record<string, string>]>
        ).map(([name, values]) => [
            `paperwork-verification-${name}`,
            {
                capture: { expectSelector: '[data-testid="verify-input-state"]' },
                route: '/verify?step=address',
                about: `The US address screen${'state' in values ? ', filled in' : ''}: every field, with the state picked from every USPS state and territory code.`,
                responses: asking('US', [
                    (({ fields, ...step }) => ({
                        ...step,
                        fields: fields.map((field) => ({
                            ...field,
                            value: values[field.key] ?? field.value,
                        })),
                    }))(address('US', false)),
                ]),
            } satisfies Fixture,
        ])
    ),
    ...Object.fromEntries(
        [
            ['residence', 'residence_bank_restricted'],
            ['nationality', 'manteca_us_nationality_restricted'],
            ['tax', 'tax_id_required'],
            ['unknown', 'fixture_unknown_reason'],
        ].map(([category, reason]) => [
            `paperwork-verification-closed-${category}`,
            {
                capture: { expectSelector: '[data-testid="verify-closed-features"]' },
                route: '/verify?step=id',
                about: `Answers saved, on the ID type picker: the closed local-transfer feature explains its ${category} reason.`,
                responses: {
                    ...asking('US', answered(US_STEPS)),
                    'GET /users/kyc/questions': {
                        ...questions('US', answered(US_STEPS), null),
                        closed: [{ feature: 'local', reason }],
                    },
                },
            } satisfies Fixture,
        ])
    ),
    'paperwork-verification-policy-hold': {
        capture: { expectSelector: '[data-testid="verify-replacement-document"]:enabled' },
        route: '/verify',
        about: 'New-flow policy hold asks for another document and offers the replacement entry.',
        responses: {
            ...asking('US', answered(US_STEPS)),
            'GET /users/me': {
                identityVerification: {
                    oneShot: true,
                    status: 'action_required',
                    reason: { code: 'document_policy_hold' },
                    rejectLabels: ['DOCUMENT_POLICY_HOLD'],
                },
            },
            'GET /users/kyc/plan': { ...plan(), activeAttemptId: null },
            'GET /users/kyc/profile': {
                ...profile('ACTION_REQUIRED'),
                attempts: [
                    {
                        id: 'vo-attempt',
                        kind: 'IDENTITY',
                        verificationId: 'vo-identity',
                        status: 'ACTION_REQUIRED',
                        reasonCode: 'document_policy_hold',
                    },
                ],
            },
        },
    },
    'paperwork-verification-rejected': {
        capture: { expectSelector: '[data-testid="verify-review-home"]' },
        route: '/verify',
        about: 'A rejected new-flow identity remains on the ordinary verification rejection screen.',
        responses: {
            ...asking('US', answered(US_STEPS)),
            'GET /users/me': { identityVerification: { oneShot: true, status: 'failed' } },
            'GET /users/kyc/profile': profile('REJECTED'),
        },
    },
    'paperwork-verification-rejected-not-document': {
        capture: { expectSelector: '[data-testid="verify-review-home"]' },
        route: '/verify',
        about: 'A final non-document identity rejection explains the decision and directs the user to support.',
        responses: {
            ...asking('US', answered(US_STEPS)),
            'GET /users/me': {
                identityVerification: {
                    oneShot: true,
                    status: 'failed',
                    rejectType: 'FINAL',
                    rejectLabels: ['NOT_DOCUMENT'],
                },
            },
            'GET /users/kyc/profile': profile('REJECTED'),
        },
    },
    'paperwork-verification-rejected-duplicate': {
        capture: { expectSelector: '[data-testid="verify-review-home"]' },
        route: '/verify',
        about: 'A final rejection because the ID is on another Peanut account: one account per person, with support for a lost account.',
        responses: {
            ...asking('US', answered(US_STEPS)),
            'GET /users/me': { identityVerification: { oneShot: true, ...DUPLICATE_IDENTITY } },
            'GET /users/kyc/profile': profile('REJECTED'),
        },
    },
    'paperwork-verification-ars-setting-up': {
        capture: { expectSelector: '[data-testid="feature-setting-up"]' },
        route: '/add-money/argentina/manteca',
        geoCountry: 'AR',
        about: 'A verified Argentine user waits while their ARS account is being set up: the loader, then a way on after 30 seconds.',
        isLoadingState: true,
        waitFor: '[data-testid="feature-setting-up"]',
        responses: {
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'verified' },
                capabilities: {
                    rails: [],
                    nextActions: [],
                    restrictions: [],
                    features: { local: { state: 'setting_up', accounts: { ARS: { state: 'setting_up' } } } },
                },
            },
        },
    },
    'paperwork-verification-py-postal-refused': {
        capture: {
            actions: [{ clickSelector: '[data-testid="verify-continue"]' }],
            expectSelector: '[data-testid="verify-input-postCode"][aria-invalid="true"]',
        },
        route: '/verify?step=address',
        geoCountry: 'PY',
        about: 'A Paraguayan address with an invalid postal code receives the six-digit correction on Continue.',
        responses: asking('PY', [
            {
                ...address('PY', false),
                fields: address('PY', false).fields.map((field) => ({
                    ...field,
                    value:
                        (
                            {
                                street: 'Calle Palma',
                                buildingNumber: '123',
                                town: 'Asuncion',
                                postCode: '12345',
                            } as Record<string, string>
                        )[field.key] ?? field.value,
                })),
            },
        ]),
        rejects: {
            'PUT /users/kyc/answers/address': { status: 422, body: { errors: { postCode: 'invalid_postal_code' } } },
        },
    },
    'paperwork-verification-py-bank-postal-support': {
        route: '/home',
        geoCountry: 'PY',
        balance: '0',
        about: 'A verified Paraguayan user whose Bridge bank setup failed on the postal code: every bank account reads Action needed, and Add money opens "Correct postal code".',
        responses: {
            'GET /card': { isEligible: false, geoProhibited: true },
            'GET /users/deposit-accounts': { depositAccounts: [], claimable: [], accountLimit: 2 },
            'GET /users/me': {
                user: {
                    badges: [],
                    activationMilestone: 'verified',
                    isActivated: false,
                    firstPaymentAt: null,
                    activationCelebratedAt: '2026-09-01T00:00:00Z',
                },
                residence: {
                    verified: { country: 'PY', status: 'VERIFIED', updatedAt: null },
                    declared: null,
                    secondaryDeclaredCountry: null,
                },
                identityVerification: { oneShot: true, status: 'verified' },
                // the bank declared at signup: the checklist's Add money row names the USD account
                signupIntents: { qr: true, local: false, bank: true, card: false },
                capabilities: {
                    rails: [
                        {
                            id: 'bridge.ach_us',
                            provider: 'bridge',
                            method: 'ACH_US',
                            channel: 'bank',
                            country: 'US',
                            currency: 'USD',
                            status: 'blocked',
                            reason: {
                                code: 'invalid_bank_postal_code',
                                userMessage: 'The bank postal code needs correction.',
                            },
                            blockingActions: ['contact-support'],
                        },
                    ],
                    nextActions: [{ key: 'contact-support', kind: 'contact-support', purpose: 'submission-failed' }],
                    restrictions: [],
                    // the API's report for a Bridge customer whose submission failed on the postal code: every
                    // Bridge account refused for it, with the support action the rail carries
                    features: {
                        qr: { state: 'on' },
                        local: {
                            ...LOCAL_NOT_HERE,
                            accounts: { ARS: LOCAL_NOT_HERE, BRL: LOCAL_NOT_HERE },
                        },
                        bank: {
                            ...BANK_POSTAL_REFUSED,
                            accounts: {
                                USD: BANK_POSTAL_REFUSED,
                                EUR: BANK_POSTAL_REFUSED,
                                GBP: BANK_POSTAL_REFUSED,
                                MXN: BANK_POSTAL_REFUSED,
                            },
                        },
                        card: { state: 'refused', reason: 'geo-blocked', offered: false },
                    },
                },
            },
        },
    },
    'paperwork-verification-outage': {
        capture: { expectSelector: '[data-testid="verify-outage"]' },
        route: '/verify',
        about: 'Verification outage: the shared API kill switch stops entry before any SDK opens.',
        responses: {
            ...asking('US', US_STEPS),
            'GET /config/kill-switches': { kycVerificationDown: true },
        },
    },
    'paperwork-verification-open-restart': {
        capture: { expectSelector: '[data-testid="verify-id-option-PASSPORT-PT"]' },
        route: '/verify',
        about: 'Opening /verify with an unsubmitted ID restart pending routes straight into the document picker with the QR-pause warning (TASK-25960).',
        responses: {
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'verified', restartPending: true, submittedAt: null },
                residence: {
                    verified: { country: 'PT', status: 'VERIFIED', updatedAt: null },
                    declared: null,
                    secondaryDeclaredCountry: null,
                },
            },
            'GET /users/kyc/details': {
                name: { first: null, last: null },
                nationality: 'PT',
                idNationality: null,
                document: null,
                heldBySumsub: [],
            },
            'GET /users/kyc/plan': {
                ...approvedPlan(),
                activeAttemptId: 'fixture-replacement',
                residence: 'PT',
                routes: [
                    {
                        id: 'eu',
                        documents: [
                            {
                                key: 'identity',
                                code: 'IDENTITY',
                                requiredBy: ['SUMSUB'],
                                countries: ['PT', 'DE'],
                                types: ['PASSPORT', 'ID_CARD', 'RESIDENCE_PERMIT', 'DRIVERS'],
                            },
                        ],
                    },
                ],
            },
            'GET /users/kyc/profile': {
                ...profile('REVERIFYING'),
                identity: {
                    verificationId: 'vo-identity',
                    applicantId: 'vo-applicant',
                    canonicalStatus: 'REVERIFYING',
                    status: 'verified',
                    restartPending: true,
                    oneShot: true,
                },
                attempts: [
                    {
                        id: 'fixture-replacement',
                        kind: 'IDENTITY',
                        verificationId: 'vo-identity',
                        status: 'COLLECTING',
                    },
                ],
            },
        },
    },
    'paperwork-verification-restart-foreign': {
        capture: { expectSelector: '[data-testid="verify-id"]' },
        route: '/verify?step=id&restart=1',
        about: 'A Portuguese resident replacing their ID sees their declared German nationality on the document picker.',
        responses: {
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'action_required' },
                residence: { declared: 'PT', verified: 'PT', pending: null, declaredSecond: null },
            },
            'GET /users/kyc/details': {
                name: { first: null, last: null },
                nationality: 'DE',
                idNationality: 'DE',
                document: null,
                heldBySumsub: [],
            },
            'GET /users/kyc/plan': approvedPlan(),
            'GET /users/kyc/profile': {
                ...profile('ACTION_REQUIRED'),
                attempts: [
                    {
                        id: 'fixture-replacement',
                        kind: 'IDENTITY',
                        verificationId: 'vo-identity',
                        status: 'ACTION_REQUIRED',
                    },
                ],
            },
        },
    },
    'paperwork-verification-restart-declared-differs': {
        capture: { expectSelector: '[data-testid="verify-id"]' },
        route: '/verify?step=id&restart=1',
        about: 'A user approved in Portugal who later declared Germany: "Verify again" lists the IDs of the approved residence the API plans for (Portugal), and greys the driver\'s licence that closes the one open feature.',
        responses: {
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'action_required' },
                // approved in Portugal, Germany declared since
                residence: {
                    verified: { country: 'PT', status: 'VERIFIED', updatedAt: null },
                    declared: { country: 'DE', status: 'UNVERIFIED', updatedAt: null, secondCountry: null },
                    secondaryDeclaredCountry: null,
                },
            },
            'GET /users/kyc/details': {
                name: { first: null, last: null },
                nationality: null,
                idNationality: null,
                document: null,
                heldBySumsub: [],
            },
            'GET /users/kyc/plan': {
                ...approvedPlan(null, { qr: false, bank: false, local: true, card: true }),
                // the API judges the open picks: the local account is not open in Portugal
                residence: 'PT',
                openFeatures: { qr: false, bank: false, local: false, card: true },
                documentTypeRefusals: { PT: { DRIVERS: ['card'] } },
                routes: [
                    {
                        id: 'base',
                        documents: [
                            {
                                key: 'identity',
                                code: 'IDENTITY',
                                requiredBy: ['SUMSUB'],
                                types: ['PASSPORT', 'ID_CARD', 'DRIVERS'],
                                countries: ['PT', 'DE'],
                            },
                        ],
                    },
                ],
            },
            'GET /users/kyc/profile': {
                ...profile('ACTION_REQUIRED'),
                attempts: [
                    {
                        id: 'fixture-replacement',
                        kind: 'IDENTITY',
                        verificationId: 'vo-identity',
                        status: 'ACTION_REQUIRED',
                    },
                ],
            },
        },
    },
    'paperwork-verification-restart-id-photo-replica': {
        capture: { expectSelector: '[data-testid="verify-restart-reason"]' },
        route: '/verify?step=id&restart=1',
        about: 'Bridge took the ID photo for a picture of a screen or a copy: the restart asks for a new photo of the physical ID and says why.',
        responses: {
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'action_required' },
                residence: {
                    verified: { country: 'PT', status: 'VERIFIED', updatedAt: null },
                    declared: null,
                    secondaryDeclaredCountry: null,
                },
                capabilities: {
                    rails: [
                        {
                            id: 'bridge.sepa_eu',
                            provider: 'bridge',
                            method: 'SEPA_EU',
                            channel: 'bank',
                            country: 'EU',
                            currency: 'EUR',
                            status: 'blocked',
                            blockingActions: ['restart-identity'],
                            reason: {
                                code: 'bridge_id_photo_replica',
                                userMessage:
                                    'Your ID photo looked like a picture of a screen or a copy. Take a new photo of your physical ID.',
                            },
                        },
                    ],
                    nextActions: [
                        { key: 'restart-identity', kind: 'restart-identity', purpose: 'bridge_id_photo_replica' },
                    ],
                    restrictions: [],
                },
            },
            'GET /users/kyc/details': {
                name: { first: null, last: null },
                nationality: null,
                idNationality: null,
                document: null,
                heldBySumsub: [],
            },
            'GET /users/kyc/plan': {
                ...approvedPlan(null, { qr: false, bank: true, local: false, card: false }),
                residence: 'PT',
                openFeatures: { qr: false, bank: true, local: false, card: false },
                routes: [
                    {
                        id: 'base',
                        documents: [
                            {
                                key: 'identity',
                                code: 'IDENTITY',
                                requiredBy: ['SUMSUB'],
                                types: ['PASSPORT', 'ID_CARD', 'RESIDENCE_PERMIT'],
                                countries: ['PT'],
                            },
                        ],
                    },
                ],
            },
            'GET /users/kyc/profile': {
                ...profile('ACTION_REQUIRED'),
                attempts: [
                    {
                        id: 'fixture-replacement',
                        kind: 'IDENTITY',
                        verificationId: 'vo-identity',
                        status: 'ACTION_REQUIRED',
                    },
                ],
            },
        },
    },
    'paperwork-verification-restart-id-type-unsupported': {
        capture: { expectSelector: '[data-testid="verify-restart-reason"]' },
        route: '/verify?step=id&restart=1',
        about: 'Bridge refused the ID type for bank accounts (e.g. CN national ID or residence permit): the restart tells the user to verify again with a passport and greys out the refused ID types.',
        responses: {
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'action_required' },
                residence: {
                    verified: { country: 'CN', status: 'VERIFIED', updatedAt: null },
                    declared: null,
                    secondaryDeclaredCountry: null,
                },
                capabilities: {
                    rails: [
                        {
                            id: 'bridge.ach_us',
                            provider: 'bridge',
                            method: 'ACH_US',
                            channel: 'bank',
                            country: 'US',
                            currency: 'USD',
                            status: 'blocked',
                            blockingActions: ['restart-identity'],
                            reason: {
                                code: 'bridge_id_type_unsupported',
                                userMessage:
                                    "Our provider doesn't accept this ID type for bank accounts. Verify again with your passport.",
                            },
                        },
                    ],
                    nextActions: [
                        {
                            key: 'restart-identity',
                            kind: 'restart-identity',
                            purpose: 'bridge_id_type_unsupported',
                        },
                    ],
                    restrictions: [],
                },
            },
            'GET /users/kyc/details': {
                name: { first: null, last: null },
                nationality: null,
                idNationality: null,
                document: null,
                heldBySumsub: [],
            },
            'GET /users/kyc/plan': {
                ...approvedPlan(null, { qr: false, bank: true, local: false, card: false }),
                residence: 'CN',
                openFeatures: { qr: false, bank: true, local: false, card: false },
                documentTypeRefusals: { CN: { ID_CARD: ['bank'], RESIDENCE_PERMIT: ['bank'] } },
                routes: [
                    {
                        id: 'base',
                        documents: [
                            {
                                key: 'identity',
                                code: 'IDENTITY',
                                requiredBy: ['SUMSUB'],
                                types: ['PASSPORT', 'ID_CARD', 'RESIDENCE_PERMIT'],
                                countries: ['CN'],
                            },
                        ],
                    },
                ],
            },
            'GET /users/kyc/profile': {
                ...profile('ACTION_REQUIRED'),
                attempts: [
                    {
                        id: 'fixture-replacement',
                        kind: 'IDENTITY',
                        verificationId: 'vo-identity',
                        status: 'ACTION_REQUIRED',
                    },
                ],
            },
        },
    },
    'paperwork-verification-needs-signup': {
        views: [
            {
                id: 'paperwork-verification-needs-signup-exit',
                name: 'Setup prelude: the close asks "Exit for now?", the answers not saved yet',
                flow: 'Verification',
                route: '/verify',
                clickTestIds: ['verify-id-exit'],
                expectSelector: '[data-testid="verify-id-exit-drawer"]',
            },
        ],
        route: '/verify',
        about: 'An older account with no residence and no payment plan: signup’s residence screen, then its payment plan, before the questions.',
        responses: {
            'GET /users/kyc/questions': { available: false, residence: null, needs: ['residence', 'features'] },
            'GET /users/kyc/plan': { ...plan(), activeAttemptId: null, needs: ['residence', 'features'] },
            'GET /users/kyc/profile': profile('NOT_STARTED'),
            // no nationality given yet: the prelude asks it blank (a given one is pre-filled, TASK-25678)
            'GET /users/kyc/details': { nationality: null },
        },
    },
    'paperwork-verification-de': {
        route: '/verify',
        about: 'Smart Paperwork Verification questions for a German resident with bank + card: the nationality beside Bridge’s EEA country of birth.',
        responses: {
            ...asking('DE', DE_STEPS),
            'POST /users/kyc/places/search': {
                places: [
                    { name: 'Munich', region: 'Bavaria' },
                    { name: 'Münster', region: 'North Rhine-Westphalia' },
                    { name: 'Mülheim', region: 'North Rhine-Westphalia' },
                ],
            },
        },
    },
    'paperwork-verification-ar': {
        route: '/verify',
        about: 'Smart Paperwork Verification questions for an Argentine resident with local transfers + card: Manteca’s marital status, declarations and CUIT.',
        responses: asking('AR', AR_STEPS),
    },
    'paperwork-verification-ar-tax': {
        route: '/verify?step=tax',
        about: 'Smart Paperwork Verification, Argentina: the tax-ID question, which takes a CUIT, CUIL or DNI.',
        responses: asking('AR', AR_STEPS),
    },
    'paperwork-verification-br': {
        route: '/verify?step=birth',
        about: 'Smart Paperwork Verification questions for a Brazilian resident with local transfers + card: the sex on the ID and the marital status.',
        responses: asking('BR', BR_STEPS),
    },
    'paperwork-verification-support-reset': {
        route: '/verify',
        about: 'A verified user who moved to Brazil, after support reset the ID document step (TASK-25678): the check is ACTION_REQUIRED with nothing submitted, so it asks the new address and tax number, then the ID, not "We need another look at your ID".',
        responses: {
            'GET /users/me': { identityVerification: { oneShot: true, status: 'action_required', notSubmitted: true } },
            'GET /users/kyc/questions': questions(
                'BR',
                BR_STEPS.map((step) => ({ ...step, answered: step.id !== 'address' && step.id !== 'tax' })),
                'address'
            ),
            'GET /users/kyc/plan': plan(),
            'GET /users/kyc/profile': profile('ACTION_REQUIRED'),
        },
    },
    'paperwork-verification-add-local': {
        route: '/verify?feature=local',
        about: 'Add-later: a verified Argentine resident adds local transfers; Manteca’s missing answers on one screen.',
        responses: {
            'GET /users/kyc/questions': questions('AR', [DECLARATIONS, MANTECA_BIRTH], 'declarations'),
            'GET /users/kyc/plan': approvedPlan(null, { qr: true, bank: false, local: false, card: true }),
            'GET /users/kyc/profile': profile('APPROVED'),
        },
    },
    'paperwork-verification-us': {
        route: '/verify',
        about: 'Smart Paperwork Verification questions for a US resident with bank + card. Open a question page with ?step=work|money|birth|address|tax. The phone joins the address.',
        responses: asking('US', US_STEPS),
    },
    'paperwork-verification-ph': {
        route: '/verify',
        about: 'Smart Paperwork Verification questions for a Philippine resident (Bridge high risk) with bank + card: two job lists on work, five answers on money.',
        responses: asking('PH', PH_STEPS),
    },
    'paperwork-verification-save-fails': {
        route: '/verify?step=tax',
        about: 'Continue on the tax step when the save answers 5xx: the retry message, the values kept in memory.',
        responses: asking('US', US_STEPS),
        fails: ['PUT /users/kyc/answers/tax'],
    },
    'paperwork-verification-questions-answered': {
        route: '/verify',
        about: 'Every question answered: Verify start lists only the ID photo and selfie, Verify identity · 2 min.',
        responses: {
            'GET /users/kyc/questions': questions('US', answered(US_STEPS), null),
            'GET /users/kyc/plan': plan(),
            'GET /users/kyc/profile': profile('NOT_STARTED'),
        },
    },
    // TASK-25708: an approved user of the old ID check asked to verify again before a provider opens the feature
    ...Object.fromEntries(
        (
            [
                ['bank', 'BRIDGE'],
                ['card', 'RAIN'],
                ['local', 'MANTECA'],
            ] as const
        ).map(([feature, targetProvider]) => [
            `paperwork-verification-reverify-${feature}`,
            {
                route: `/verify?mode=reverify&feature=${feature}`,
                capture: { expectSelector: '[data-testid="verify-reverification-start"]' },
                about: `The invitation to verify again before ${feature} opens: why, what it asks and what keeps working.`,
                responses: {
                    'GET /users/kyc/plan': {
                        ...approvedPlan(),
                        entry: { kind: 'reverify_for_feature', feature, targetProvider, attemptId: null },
                    },
                    'GET /users/kyc/profile': profile('APPROVED'),
                },
            } satisfies Fixture,
        ])
    ),
    // TASK-25694: bank in the plan, so Bridge's terms come before the ID; links follow the declared residence (US)
    'paperwork-verification-bridge-terms': {
        route: '/verify?step=bridge-terms',
        capture: { expectSelector: '[data-testid="verify-bridge-terms-accept"]' },
        about: "Every question answered with bank in the plan: Bridge's sentence with its US Terms and Privacy Policy, then Accept or Not now before the ID.",
        responses: {
            'GET /users/me': {
                residence: {
                    verified: null,
                    declared: { country: 'US', status: 'UNVERIFIED', updatedAt: null, secondCountry: null },
                    secondaryDeclaredCountry: null,
                },
            },
            'GET /users/kyc/questions': questions('US', answered(US_STEPS), null),
            'GET /users/kyc/plan': plan(),
            'GET /users/kyc/profile': profile('NOT_STARTED'),
        },
    },
    // TASK-25133 mock case "new-user": the ID check not started, a German resident who asked for a bank transfer
    'paperwork-verification-new-user': {
        route: '/verify',
        about: 'The ID check not started (mock case new-user): Verify start, then the four steps of the check.',
        responses: asking('DE', DE_STEPS),
    },
    // TASK-25133 mock case "documents-started": answers given, then the user left before the ID photo
    'paperwork-verification-started': {
        route: '/verify',
        about: 'The ID check left part way (mock case documents-started): the first answers saved, the rest still open.',
        responses: {
            ...asking('DE', DE_STEPS),
            'GET /users/kyc/questions': questions(
                'DE',
                DE_STEPS.map((step, index) => (index < 2 ? { ...step, answered: true } : step)),
                'money'
            ),
        },
    },
    'paperwork-verification-review': {
        route: '/verify',
        about: 'ID and selfie submitted (mock case documents-in-review): the four steps done, the review in progress, and how long it takes.',
        isLoadingState: true,
        waitFor: '[data-testid="verify-steps"][data-phase="review"]',
        responses: {
            'GET /users/kyc/questions': questions('US', answered(US_STEPS), null),
            'GET /users/kyc/plan': plan(),
            'GET /users/kyc/profile': profile('IN_REVIEW'),
        },
    },
    'paperwork-verification-verified': {
        route: '/verify',
        landsOn: '/verified',
        about: 'Approved, self-started: the page after the ID check, "ID verified", the ways to add money, Not now.',
        responses: {
            'GET /users/kyc/questions': questions('US', answered(US_STEPS), null),
            'GET /users/kyc/plan': approvedPlan(),
            'GET /users/kyc/profile': profile('APPROVED'),
        },
    },
    'paperwork-verification-verified-card-return': {
        route: `/verify?returnTo=${encodeURIComponent('/card?card_step=funding')}`,
        landsOn: `/verified?returnTo=${encodeURIComponent('/card?card_step=funding')}`,
        about: 'Approved, opened from the card funding step: the same page, its rows and Not now go back to the card.',
        responses: {
            'GET /users/kyc/questions': questions('US', answered(US_STEPS), null),
            'GET /users/kyc/plan': approvedPlan(),
            'GET /users/kyc/profile': profile('APPROVED'),
        },
    },
    'paperwork-verification-verified-card-follow-up': {
        route: '/verify',
        landsOn: '/verified',
        about: 'Approved, and the card application then asks for a proof of address: a row above the ways to add money.',
        responses: {
            'GET /users/kyc/questions': questions('US', answered(US_STEPS), null),
            'GET /users/kyc/plan': approvedPlan(),
            'GET /users/kyc/profile': profile('APPROVED'),
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'verified' },
                capabilities: {
                    rails: [
                        {
                            id: 'rain.card_rain',
                            provider: 'rain',
                            method: 'CARD_RAIN',
                            channel: 'card',
                            country: 'GLOBAL',
                            currency: 'USD',
                            status: 'requires-info',
                            blockingActions: ['sumsub:proof_of_address'],
                        },
                    ],
                    nextActions: [
                        {
                            key: 'sumsub:proof_of_address',
                            kind: 'sumsub',
                            purpose: 'rain-card',
                            levelKey: 'proof_of_address',
                        },
                    ],
                    restrictions: [],
                    features: { card: { state: 'action_required', action: 'sumsub:proof_of_address' } },
                },
            },
        },
    },
    'paperwork-verification-verified-card-identity-follow-up': {
        route: '/verify',
        landsOn: '/verified',
        about: 'Approved, and the card application then asks for the identity document again: a row above the ways to add money.',
        responses: {
            'GET /users/kyc/questions': questions('US', answered(US_STEPS), null),
            'GET /users/kyc/plan': approvedPlan(),
            'GET /users/kyc/profile': profile('APPROVED'),
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'verified' },
                capabilities: {
                    rails: [
                        {
                            id: 'rain.card_rain',
                            provider: 'rain',
                            method: 'CARD_RAIN',
                            channel: 'card',
                            country: 'GLOBAL',
                            currency: 'USD',
                            status: 'requires-info',
                            blockingActions: [CARD_IDENTITY_TASK.key],
                        },
                    ],
                    nextActions: [CARD_IDENTITY_TASK],
                    restrictions: [],
                    features: { card: { state: 'action_required', action: CARD_IDENTITY_TASK.key } },
                },
            },
        },
    },
    'paperwork-verification-verified-card-info-follow-up': {
        route: '/verify',
        landsOn: '/verified',
        about: 'Approved, and the card application asks for additional details via rain-hosted.',
        responses: {
            'GET /users/kyc/questions': questions('US', answered(US_STEPS), null),
            'GET /users/kyc/plan': approvedPlan(),
            'GET /users/kyc/profile': profile('APPROVED'),
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'verified' },
                capabilities: {
                    rails: [
                        {
                            id: 'rain.card_rain',
                            provider: 'rain',
                            method: 'CARD_RAIN',
                            channel: 'card',
                            country: 'GLOBAL',
                            currency: 'USD',
                            status: 'requires-info',
                            blockingActions: ['rain-hosted'],
                        },
                    ],
                    nextActions: [
                        {
                            key: 'rain-hosted',
                            kind: 'rain-hosted',
                            purpose: 'rain-card',
                            requirementKey: 'additional_information',
                        },
                    ],
                    restrictions: [],
                    features: {
                        card: { state: 'action_required', reason: 'additional_information', action: 'rain-hosted' },
                    },
                },
            },
        },
    },
    'paperwork-verification-verified-card-tos-follow-up': {
        route: '/verify',
        landsOn: '/verified',
        about: 'Approved, and the card application asks to accept card terms via rain-hosted.',
        responses: {
            'GET /users/kyc/questions': questions('US', answered(US_STEPS), null),
            'GET /users/kyc/plan': approvedPlan(),
            'GET /users/kyc/profile': profile('APPROVED'),
            'GET /users/me': {
                identityVerification: { oneShot: true, status: 'verified' },
                capabilities: {
                    rails: [
                        {
                            id: 'rain.card_rain',
                            provider: 'rain',
                            method: 'CARD_RAIN',
                            channel: 'card',
                            country: 'GLOBAL',
                            currency: 'USD',
                            status: 'requires-info',
                            blockingActions: ['rain-hosted'],
                        },
                    ],
                    nextActions: [
                        {
                            key: 'rain-hosted',
                            kind: 'rain-hosted',
                            purpose: 'rain-card',
                            requirementKey: 'tos_not_accepted',
                        },
                    ],
                    restrictions: [],
                    features: {
                        card: { state: 'action_required', reason: 'tos_not_accepted', action: 'rain-hosted' },
                    },
                },
            },
        },
    },
    'paperwork-verification-proof-of-address': {
        route: '/verify',
        about: 'Rule 1: approved with an ID from another country than the residence and a bank account picked.',
        responses: {
            'GET /users/kyc/questions': questions('MX', answered(US_STEPS), null),
            'GET /users/kyc/plan': approvedPlan('suggested'),
            'GET /users/kyc/profile': profile('APPROVED'),
        },
    },
    'paperwork-verification-add-card': {
        route: '/verify?feature=card',
        about: 'Add-later: a verified user adds the card; one screen with every card answer still missing.',
        responses: {
            'GET /users/kyc/questions': questions(
                'US',
                US_STEPS.filter((step) => step.features.includes('card')),
                'purpose'
            ),
            'GET /users/kyc/plan': approvedPlan(null, { qr: true, bank: true, local: false, card: false }),
            'GET /users/kyc/profile': profile('APPROVED'),
        },
    },
    'paperwork-verification-add-bank': {
        route: '/verify?feature=bank',
        about: 'Add-later: a verified Philippine resident adds the bank account. The first of two dropdown pages.',
        responses: {
            'GET /users/kyc/questions': questions(
                'PH',
                [
                    {
                        id: 'purpose',
                        features: ['bank'],
                        answered: false,
                        fields: [choice('bankPurpose', BANK_PURPOSES)],
                    },
                    {
                        id: 'work',
                        features: ['bank'],
                        answered: false,
                        fields: [
                            choice('employmentStatus', EMPLOYMENT),
                            {
                                key: 'occupation',
                                kind: 'occupation',
                                required: true,
                                options: OCCUPATIONS,
                                value: null,
                                everyStatus: true,
                            },
                        ],
                    },
                    ADD_BANK_MONEY,
                ],
                'purpose'
            ),
            'GET /users/kyc/plan': approvedPlan(null, { qr: true, bank: false, local: false, card: true }),
            'GET /users/kyc/profile': profile('APPROVED'),
        },
    },
    'paperwork-verification-add-bank-money': {
        route: '/verify?feature=bank',
        about: 'Add-later bank questionnaire with only Money unanswered. The intermediary choice is selected.',
        waitFor: '[data-testid="verify-pick-actingAsIntermediary"]',
        responses: {
            'GET /users/kyc/questions': questions(
                'PH',
                [
                    {
                        ...ADD_BANK_MONEY,
                        fields: ADD_BANK_MONEY.fields.map((field) =>
                            field.key === 'actingAsIntermediary' ? { ...field, value: 'yes' } : field
                        ),
                    },
                ],
                'money'
            ),
            'GET /users/kyc/plan': approvedPlan(null, { qr: true, bank: false, local: false, card: true }),
            'GET /users/kyc/profile': profile('APPROVED'),
        },
    },
}

PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-intermediary-confirm'] = {
    ...PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-add-bank-money'],
    about: 'Picking "On behalf of others" asks again before it counts: Bridge declines an intermediary for good.',
    responses: {
        ...PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-add-bank-money'].responses,
        'GET /users/kyc/questions': questions('PH', [ADD_BANK_MONEY], 'money'),
    },
    capture: {
        actions: [
            { clickSelector: '[data-testid="verify-pick-actingAsIntermediary"]' },
            { clickSelector: '[role="dialog"] [aria-label="On behalf of others"]' },
        ],
        expectSelector: '[data-testid="verify-intermediary-confirm"]',
    },
}

const postalSupport = PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-py-bank-postal-support']
const postalCorrection: (typeof PAPERWORK_VERIFICATION_FIXTURES)[string] = {
    ...postalSupport,
    capture: {
        actions: [{ clickSelector: '[data-testid="home-correct-bank-postal-code"]' }],
        expectSelector: '[data-testid="verify-input-postCode"]',
    },
    about: 'A verified user corrects the postal code for a blocked Bridge bank setup.',
    responses: {
        ...postalSupport.responses,
        'GET /users/kyc/bridge-postal-code': { country: 'PY', revision: 'a'.repeat(64) },
        'POST /users/kyc/bridge-postal-code': { status: 'queued' },
    },
}
PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-bridge-postal-correction'] = postalCorrection
PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-bridge-postal-refused'] = {
    ...postalCorrection,
    capture: {
        actions: [
            { clickSelector: '[data-testid="home-correct-bank-postal-code"]' },
            { fill: { selector: '[data-testid="verify-input-postCode"]', value: '1234' } },
            { clickSelector: '[data-testid="bridge-postal-correction-save"]' },
        ],
        expectSelector: '[data-testid="verify-input-postCode"][aria-invalid="true"]',
    },
    about: 'The Bridge correction keeps the postal code visible when the API rejects it.',
    rejects: {
        'POST /users/kyc/bridge-postal-code': { status: 422, body: { errors: { postCode: 'invalid_postal_code' } } },
    },
}
PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-bridge-postal-queued'] = {
    ...postalCorrection,
    capture: {
        actions: [
            { clickSelector: '[data-testid="home-correct-bank-postal-code"]' },
            { fill: { selector: '[data-testid="verify-input-postCode"]', value: '012345' } },
            { clickSelector: '[data-testid="bridge-postal-correction-save"]' },
        ],
        expectSelector: '[data-testid="bridge-postal-correction-queued"]',
    },
    about: 'The corrected postal code is saved and Bridge setup is queued.',
}
PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-bridge-postal-temporary'] = {
    ...postalCorrection,
    capture: {
        actions: [{ clickSelector: '[data-testid="home-correct-bank-postal-code"]' }],
        expectSelector: '[data-testid="bridge-postal-correction-temporary"]',
    },
    about: 'A temporary error leaves both retry and support available.',
    rejects: { 'GET /users/kyc/bridge-postal-code': { status: 503, body: { code: 'temporary_failure' } } },
}
PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-bridge-postal-unavailable'] = {
    ...postalCorrection,
    capture: {
        actions: [{ clickSelector: '[data-testid="home-correct-bank-postal-code"]' }],
        expectSelector: '[data-testid="bridge-postal-correction-unavailable"]',
    },
    about: 'A user who cannot use the postal correction can contact support.',
    rejects: { 'GET /users/kyc/bridge-postal-code': { status: 409, body: { code: 'correction_unavailable' } } },
}
