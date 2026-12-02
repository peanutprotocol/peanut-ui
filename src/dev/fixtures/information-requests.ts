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

/**
 * The wait the API reports with the time it began (api#2352), which places the Activity rows: two hours ago
 * sits under the newest demo payment. The request itself carries no time.
 */
const IN_REVIEW: FeatureReportEntry = {
    state: 'setting_up',
    inReview: true,
    since: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
}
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
        'The USD drawer of an approved request: the deadline, and that the request closes after it.',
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
}
