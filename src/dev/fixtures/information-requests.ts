// A provider's request for more information about the user's account (a Bridge RFI, TASK-25645, mono
// projects/bridge-rfis.md 3.4 and 3.5): the account rows that open it in each of its three states, and
// the flow that answers it. The users these requests reach today wait on a review of their USD and EUR
// accounts, so every state starts from that wait.
//
// Every person, question and id here is invented; nothing is real (peanut-ui is a public repo). In
// production the questions are texts a person approved; these are made-up samples.

import type { InformationRequest, InformationRequestSummary } from '@/services/information-requests.types'
import type { FeatureReportEntry } from '@/types/capabilities'
import { informationRequestHref } from '@/features/information-requests/informationRequestRoutes'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'
import type { Fixture } from './types'
import { responses, type State } from './verification'

/** The users these requests reach have waited weeks on the review; the request's own time places the rows. */
const IN_REVIEW: FeatureReportEntry = { state: 'setting_up', inReview: true, since: '2026-10-20T00:00:00.000Z' }
/** two hours ago: the Activity rows sit under the newest demo payment */
const OPENED = new Date(Date.now() - 2 * 60 * 60_000).toISOString()
const WAITING: State = { residence: 'DE', bank: { USD: IN_REVIEW, EUR: IN_REVIEW } }

const REQUEST_ID = 'fixture-information-request'
const DEADLINE = '2027-01-04T00:00:00.000Z'

const summary = (
    state: InformationRequestSummary['state'],
    onExpiry: InformationRequestSummary['onExpiry'] = 'close_request'
): InformationRequestSummary => ({
    id: REQUEST_ID,
    provider: 'bridge',
    state,
    deadline: DEADLINE,
    onExpiry,
    itemCount: 3,
    since: OPENED,
})

/** Three made-up items: two typed answers and one document. */
const REQUEST: InformationRequest = {
    ...summary('open'),
    version: 'fixture-version-1',
    submission: null,
    items: [
        {
            id: 'fixture-item-funds',
            template: 'source_of_funds',
            question:
                'Where does the money you add to Peanut come from? For example, your salary, your savings or a business you own.',
            answerKinds: ['text'],
        },
        {
            id: 'fixture-item-work',
            template: 'occupation',
            question: 'What is your job? Tell us your job title and the name of the company you work for.',
            answerKinds: ['text'],
        },
        {
            id: 'fixture-item-address',
            template: 'proof_of_address',
            question:
                'Add a bank statement or a utility bill from the last three months. It must show your name and your home address.',
            answerKinds: ['document'],
        },
    ],
}

/** `/users/me` and the rest of the waiting user's reads, with the request on the capabilities. */
function withRequest(request: InformationRequestSummary, extra: Record<string, unknown> = {}) {
    const all = responses(WAITING)
    const me = all['GET /users/me'] as { capabilities: Record<string, unknown> }
    return {
        ...all,
        'GET /users/me': {
            ...me,
            ...extra,
            capabilities: { ...me.capabilities, rails: [], nextActions: [], informationRequests: [request] },
        },
    }
}

/** Home after the first payment: the accounts' Activity rows. */
const ACTIVATED = {
    signupIntents: { qr: true, local: false, bank: true, card: false },
    user: {
        activationMilestone: 'activated',
        isActivated: true,
        activatedAt: '2026-11-01T00:00:00Z',
        firstPaymentAt: '2026-11-01T00:00:00Z',
        activationCelebratedAt: '2026-11-01T00:00:00Z',
    },
}
/** Home before the first payment: the checklist's Add money row. */
const ONBOARDING = {
    signupIntents: { qr: true, local: false, bank: true, card: false },
    user: {
        activationMilestone: 'verified',
        isActivated: false,
        firstPaymentAt: null,
        activationCelebratedAt: '2026-11-01T00:00:00Z',
    },
}

const home = (about: string, request: InformationRequestSummary): Fixture => ({
    route: '/home',
    balance: '120',
    about,
    responses: withRequest(request, ACTIVATED),
    completeResponses: ['GET /users/kyc/details'],
    capture: { expectSelector: '[data-testid="verification-activity-USD"]' },
})

/** The request's own reads, so a fixture that opens on a drawer goes on into the questions. */
const DETAIL = `GET /users/information-requests/${REQUEST_ID}`
const ANSWERS = `POST /users/information-requests/${REQUEST_ID}/answers`

const accountDrawer = (about: string, request: InformationRequestSummary): Fixture => ({
    route: '/home?verification=account&verificationFor=USD',
    about,
    responses: {
        ...withRequest(request, ACTIVATED),
        [DETAIL]: { ...REQUEST, ...request, items: request.state === 'open' ? REQUEST.items : [] },
        [ANSWERS]: { status: 'accepted' },
    },
    completeResponses: ['GET /users/kyc/details', DETAIL, ANSWERS],
    capture: { expectSelector: '[data-testid="verification-account-drawer"]' },
})

/** A request of two typed answers, so a fixture can open on the send step with the answers in the session draft. */
const TEXT_REQUEST: InformationRequest = { ...REQUEST, itemCount: 2, items: REQUEST.items.slice(0, 2) }
/** The fixture user's draft of both answers: the flow keeps typed answers in session storage, never in the URL. */
const DRAFT = {
    [`peanut:informationRequestDraft:demo-user:${REQUEST_ID}`]: JSON.stringify({
        version: 'fixture-version-1',
        texts: { 'fixture-item-funds': 'My salary as a nurse.', 'fixture-item-work': 'Nurse at a public hospital.' },
        updatedAt: Date.now(),
    }),
}

/** The send step with both answers typed; `extra` says how the send ends. */
const sendStep = (about: string, extra: Partial<Fixture>): Fixture => ({
    route: `${informationRequestHref(REQUEST_ID)}&step=send`,
    about,
    sessionStorage: DRAFT,
    ...extra,
    responses: { ...withRequest(summary('open'), ACTIVATED), [DETAIL]: TEXT_REQUEST, ...extra.responses },
    completeResponses: ['GET /users/kyc/details', DETAIL, ...(extra.completeResponses ?? [])],
    capture: { expectSelector: '[data-testid="information-request-send-step"]' },
})

/** The request read again after the send: what the API recorded. */
const readAgain = (after: InformationRequest) => ({ [DETAIL]: [TEXT_REQUEST, after] })

const SEND_FIXTURES: Record<string, Fixture> = {
    'information-request-send-failed': sendStep(
        'The provider was unavailable: nothing arrived, so the send step offers Try again.',
        { rejects: { [ANSWERS]: { status: 502, body: { code: 'provider_unavailable' } } } }
    ),
    'information-request-send-refused': sendStep(
        "The provider's system refused the answers before review: nothing arrived, and the screen offers Contact support.",
        { rejects: { [ANSWERS]: { status: 422, body: { code: 'refused_by_provider' } } } }
    ),
    'information-request-send-unknown-arrived': sendStep(
        'The send timed out; the app read the request again, the answers had arrived, and it shows Answers sent.',
        {
            responses: { [ANSWERS]: {} },
            completeResponses: [ANSWERS],
            sequences: readAgain({
                ...TEXT_REQUEST,
                submission: { status: 'unconfirmed', at: '2026-12-02T10:00:00.000Z' },
            }),
        }
    ),
    'information-request-send-unknown-missing': sendStep(
        'The send timed out; the app read the request again, nothing had arrived, and only then it offers Try again.',
        {
            responses: { [ANSWERS]: {} },
            completeResponses: [ANSWERS],
            sequences: readAgain({
                ...TEXT_REQUEST,
                submission: { status: 'rejected', reason: 'not_received', at: '2026-12-02T10:00:00.000Z' },
            }),
        }
    ),
    'information-request-send-unknown-unchecked': sendStep(
        'The send timed out and the read after it failed too: the app still does not know, so it offers to check again, not to send again.',
        {
            responses: { [ANSWERS]: {} },
            completeResponses: [ANSWERS],
            // a body the app cannot read fails the read, as a lost connection would
            sequences: { [DETAIL]: [TEXT_REQUEST, {}] },
        }
    ),
    'information-request-items-changed': sendStep(
        'The provider added a question while the user answered: the new one reads "No answer yet" and Send waits.',
        {
            rejects: { [ANSWERS]: { status: 409, body: { code: 'items_changed' } } },
            sequences: readAgain({
                ...TEXT_REQUEST,
                version: 'fixture-version-2',
                itemCount: 3,
                items: [...TEXT_REQUEST.items, REQUEST.items[2]],
            }),
        }
    ),
    'information-request-image-too-small': {
        route: informationRequestHref(REQUEST_ID),
        about: 'The API refused a HEIC photo under 200×200 px (the app measures only JPG and PNG): the flow opens its question again with the reason under the picker.',
        responses: { ...withRequest(summary('open'), ACTIVATED), [DETAIL]: REQUEST },
        rejects: {
            [ANSWERS]: {
                status: 400,
                body: { code: 'invalid_answer', itemId: 'fixture-item-address', problem: 'image_too_small' },
            },
        },
        completeResponses: ['GET /users/kyc/details', DETAIL],
        capture: { expectSelector: '[data-testid="information-request-item-1"]' },
    },
}

/** The flow opened on a request with nothing to answer here. */
const STATUS_FIXTURES: Record<string, Fixture> = {
    'information-request-closed': {
        route: informationRequestHref(REQUEST_ID),
        about: 'The API no longer serves the request (404): "This request has closed."',
        responses: withRequest(summary('open'), ACTIVATED),
        rejects: { [DETAIL]: { status: 404, body: { code: 'not_found' } } },
        completeResponses: ['GET /users/kyc/details'],
        capture: { expectSelector: '[data-testid="information-request-status-closed"]' },
    },
    'information-request-not-ready': {
        route: informationRequestHref(REQUEST_ID),
        about: 'A link to a request whose words still wait for approval: the drawer sentence and "We\u2019ll notify you."',
        responses: {
            ...withRequest(summary('preparing'), ACTIVATED),
            [DETAIL]: { ...REQUEST, ...summary('preparing'), items: [] },
        },
        completeResponses: ['GET /users/kyc/details', DETAIL],
        capture: { expectSelector: '[data-testid="information-request-status-preparing"]' },
    },
    'information-request-read-failed': {
        route: informationRequestHref(REQUEST_ID),
        about: 'The read of the questions failed: the error and Try again.',
        responses: withRequest(summary('open'), ACTIVATED),
        fails: [DETAIL],
        completeResponses: ['GET /users/kyc/details'],
        capture: { expectSelector: '[data-testid="information-request-status-read_failed"]' },
    },
}

const STRUCTURED_SOF_ITEM: InformationRequest['items'][number] = {
    id: 'fixture-item-sof',
    template: 'source_of_funds',
    question: 'Choose where your money comes from and what you do for work.',
    answerKinds: ['fields'],
    fields: [
        {
            key: 'sourceOfFunds',
            kind: 'choice',
            required: true,
            options: ['salary', 'savings', 'company_funds'],
            value: null,
        },
        {
            key: 'employmentStatus',
            kind: 'choice',
            required: true,
            options: ['employed', 'self_employed', 'student', 'retired', 'unemployed'],
            value: null,
        },
        {
            key: 'occupation',
            kind: 'occupation',
            required: true,
            options: ['software_developer_applications', 'registered_nurse', 'lawyer'],
            everyStatus: false,
            value: null,
        },
    ],
}

const STRUCTURED_TAX_DOC_ITEM: InformationRequest['items'][number] = {
    id: 'fixture-item-tax-doc',
    template: 'tax_id',
    question: 'Provide your tax number and a supporting tax document.',
    answerKinds: ['fields', 'document'],
    fields: [
        { key: 'taxId', kind: 'taxId', required: true, format: null, value: null },
        { key: 'hasForeignTaxRegistration', kind: 'toggle', required: false, value: 'no' },
        { key: 'foreignTaxCountry', kind: 'country', required: false, value: null },
        { key: 'foreignTaxId', kind: 'text', required: false, value: null },
    ],
}

const STRUCTURED_SEND_TAX_ITEM: InformationRequest['items'][number] = {
    ...STRUCTURED_TAX_DOC_ITEM,
    answerKinds: ['fields'],
}

const STRUCTURED_SOF_REQUEST: InformationRequest = {
    ...summary('open'),
    version: 'fixture-version-structured-1',
    residence: 'DE',
    submission: null,
    itemCount: 1,
    items: [STRUCTURED_SOF_ITEM],
}

const STRUCTURED_TAX_DOC_REQUEST: InformationRequest = {
    ...summary('open'),
    version: 'fixture-version-structured-2',
    residence: 'DE',
    submission: null,
    itemCount: 1,
    items: [STRUCTURED_TAX_DOC_ITEM],
}

const STRUCTURED_SEND_REQUEST: InformationRequest = {
    ...summary('open'),
    version: 'fixture-version-structured-3',
    residence: 'DE',
    submission: null,
    itemCount: 2,
    items: [STRUCTURED_SOF_ITEM, STRUCTURED_SEND_TAX_ITEM],
}

const STRUCTURED_DRAFT = {
    [`peanut:informationRequestFieldsDraft:demo-user:${REQUEST_ID}`]: JSON.stringify({
        version: 'fixture-version-structured-3',
        fields: {
            'fixture-item-sof': {
                sourceOfFunds: 'salary',
                employmentStatus: 'employed',
                occupation: 'registered_nurse',
            },
            'fixture-item-tax-doc': {
                taxId: '12345678901',
                hasForeignTaxRegistration: 'yes',
                foreignTaxCountry: 'FR',
                foreignTaxId: 'FR99887766',
            },
        },
        updatedAt: Date.now(),
    }),
}

export const INFORMATION_REQUEST_FIXTURES: Record<string, Fixture> = {
    'information-request-home-preparing': home(
        'A request arrived and its words wait for approval: the USD and EUR Activity rows read Under review.',
        summary('preparing')
    ),
    'information-request-home-open': home(
        'An approved request: the USD and EUR Activity rows read Action needed and open the account drawer.',
        summary('open')
    ),
    'information-request-home-in-review': home(
        'The answers were sent: the USD and EUR Activity rows read Under review.',
        summary('in_review')
    ),
    'information-request-checklist-open': {
        route: '/home',
        balance: '0',
        about: 'An approved request before the first payment: the checklist reads "USD account · Action needed".',
        responses: withRequest(summary('open'), ONBOARDING),
        completeResponses: ['GET /users/kyc/details'],
        capture: { expectSelector: '[data-testid="checklist-add-money"]' },
    },
    'information-request-accounts-open': {
        route: `${VERIFICATION_HREF}?verification=accounts`,
        about: 'An approved request in the Accounts drawer: USD and EUR read Action needed.',
        responses: withRequest(summary('open'), ACTIVATED),
        completeResponses: ['GET /users/kyc/details'],
        capture: { expectSelector: '[role="dialog"][data-state="open"]' },
    },
    'information-request-account-preparing': accountDrawer(
        'The USD drawer while the words wait for approval: our provider needs more information; we notify the user.',
        summary('preparing')
    ),
    'information-request-account-open': accountDrawer(
        'The USD drawer of an approved request: the deadline, and that our provider cannot open the account without an answer.',
        summary('open')
    ),
    'information-request-account-open-pause': accountDrawer(
        'The USD drawer of an approved request whose provider pauses the account at the deadline.',
        summary('open', 'pause_account')
    ),
    'information-request-account-in-review': accountDrawer(
        'The USD drawer after the answers were sent: our provider is reviewing the request.',
        summary('in_review')
    ),
    'information-request-add-money-open': {
        route: '/add-money',
        about: 'An approved request on Add money: the bank row reads Action needed and opens the Accounts drawer.',
        responses: withRequest(summary('open'), ACTIVATED),
        completeResponses: ['GET /users/kyc/details'],
        capture: { expectSelector: '[data-testid="add-money-method-bank"]' },
    },
    'information-request-flow': {
        route: informationRequestHref(REQUEST_ID),
        about: 'The questions of an approved request: two typed answers and one document, then one send.',
        responses: { ...withRequest(summary('open'), ACTIVATED), [DETAIL]: REQUEST, [ANSWERS]: { status: 'accepted' } },
        completeResponses: ['GET /users/kyc/details', DETAIL, ANSWERS],
        capture: { expectSelector: '[data-testid="information-request-item-1"]' },
    },
    'information-request-structured-sof': {
        route: informationRequestHref(REQUEST_ID),
        about: 'A structured source-of-funds item rendered via QuestionFields inside the request flow.',
        responses: {
            ...withRequest(summary('open'), ACTIVATED),
            [DETAIL]: STRUCTURED_SOF_REQUEST,
            [ANSWERS]: { status: 'accepted' },
        },
        completeResponses: ['GET /users/kyc/details', DETAIL],
        capture: { expectSelector: '[data-testid="information-request-item-1"]' },
    },
    'information-request-structured-tax-doc': {
        route: informationRequestHref(REQUEST_ID),
        about: 'A combined tax ID and document item with conditional foreign tax registration fields.',
        responses: {
            ...withRequest(summary('open'), ACTIVATED),
            [DETAIL]: STRUCTURED_TAX_DOC_REQUEST,
            [ANSWERS]: { status: 'accepted' },
        },
        completeResponses: ['GET /users/kyc/details', DETAIL],
        capture: { expectSelector: '[data-testid="information-request-item-1"]' },
    },
    'information-request-structured-send': {
        route: `${informationRequestHref(REQUEST_ID)}&step=send`,
        about: 'Check-and-send summary with structured source-of-funds and tax answers.',
        sessionStorage: STRUCTURED_DRAFT,
        responses: {
            ...withRequest(summary('open'), ACTIVATED),
            [DETAIL]: STRUCTURED_SEND_REQUEST,
            [ANSWERS]: { status: 'accepted' },
        },
        completeResponses: ['GET /users/kyc/details', DETAIL, ANSWERS],
        capture: { expectSelector: '[data-testid="information-request-send-step"]' },
    },
    ...SEND_FIXTURES,
    ...STATUS_FIXTURES,
}
