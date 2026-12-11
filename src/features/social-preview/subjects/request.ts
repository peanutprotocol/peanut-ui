import { isAddress } from 'viem'
import { couldBeRecipient } from '@/constants/routes'
import { parseAmountAndToken } from '@/lib/url-parser/parser'
import type { TRequestChargeResponse, TRequestResponse } from '@/services/services.types'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isStableCoin } from '@/utils/general.utils'
import { isRequestToken } from '@/utils/request-token.utils'
import { isRecord } from '@/utils/is-record'
import type { Money, Person, PreviewSubject, SubjectOf } from '../types'
import { loadProfileSubject } from './profile'

const UNREADABLE: PreviewSubject = { kind: 'unreadable' }
const TIMEOUT_MS = 3000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Query = string | string[] | undefined
type RequestLink = { segments?: string[]; id?: Query; chargeId?: Query }

/**
 * The request behind a payment link: /<recipient>/<amount>, /pay/<recipient>/…,
 * with ?id=<request> (a pot) or ?chargeId=<charge>. ?id wins over ?chargeId,
 * as on the page. Never throws: an unknown record, a failed or slow lookup
 * gives an unreadable subject, so the crawler gets the site default. Reads
 * carry no auth, so the owner's visit and a crawler's visit build the same
 * card (plan section 1.7).
 */
export async function loadRequestSubject({ segments = [], id, chargeId }: RequestLink): Promise<PreviewSubject> {
    try {
        const requestId = one(id)
        if (requestId) return UUID.test(requestId) ? await requestSubject(requestId) : UNREADABLE
        const charge = one(chargeId)
        if (charge) return UUID.test(charge) ? await chargeSubject(charge) : UNREADABLE
        return await typedSubject(segments)
    } catch {
        return UNREADABLE
    }
}

const one = (value: Query): string | undefined => (typeof value === 'string' ? value.trim() || undefined : undefined)

async function read<T>(route: string, url: string, parse: (body: unknown) => T | null): Promise<T | null> {
    const response = await serverFetch(url, {
        method: 'GET',
        includeAuth: false,
        timeoutMs: TIMEOUT_MS,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        // the default card is the designed answer to a failed read
        callerReportsFailures: true,
    })
    const decoded = await decodeApiResponse(response, customDecoder(route, parse), {
        route,
        method: 'GET',
        fallbackMessage: 'The request preview has the wrong shape.',
    })
    return decoded.ok ? decoded.data : null
}

type RequestRead = Pick<
    TRequestResponse,
    'status' | 'tokenSymbol' | 'tokenAmount' | 'currency' | 'requestedAmount' | 'requestedFxRate' | 'reference'
> &
    Pick<TRequestResponse, 'recipientAddress' | 'totalCollectedAmount' | 'initiatorLocale'> & {
        username?: string
        payers: number
        paidOff: boolean
    }

/** The public read of GET /requests/:uuid, only the fields a card prints */
function parseRequest(body: unknown): RequestRead | null {
    if (!isRecord(body) || (body.status !== 'OPEN' && body.status !== 'CLOSED')) return null
    if (typeof body.recipientAddress !== 'string') return null
    const account =
        isRecord(body.recipientAccount) && isRecord(body.recipientAccount.user) ? body.recipientAccount.user : {}
    return {
        status: body.status,
        tokenSymbol: text(body.tokenSymbol) ?? '',
        tokenAmount: text(body.tokenAmount) ?? '',
        currency: text(body.currency),
        requestedAmount: text(body.requestedAmount),
        requestedFxRate: text(body.requestedFxRate),
        reference: text(body.reference),
        recipientAddress: body.recipientAddress,
        username: text(account.username) ?? undefined,
        totalCollectedAmount: typeof body.totalCollectedAmount === 'number' ? body.totalCollectedAmount : 0,
        // the public read lists only the charges that were paid
        payers: Array.isArray(body.charges) ? body.charges.length : 0,
        // the API stamps paidAt when it closes a request that is paid off, bank transfers included
        paidOff: typeof body.paidAt === 'string',
        // initiatorLocale arrives with peanut-api-ts#2550; until then the card is English
        initiatorLocale: text(body.initiatorLocale),
    }
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/**
 * A request link (?id=): M1 before anyone paid, M2 once someone did (at
 * 100 % once it is paid off), the closed card once it closed unpaid. A request asked in another currency shows that
 * currency; what came in (always dollars) is turned into it at the request's
 * own rate, so the bar compares like with like.
 */
async function requestSubject(uuid: string): Promise<PreviewSubject> {
    const request = await read('/requests/{uuid}', `/requests/${uuid}`, parseRequest)
    if (!request) return UNREADABLE
    // an old request in a token the page no longer takes (TASK-23850) cannot be paid
    if (request.status === 'OPEN' && request.tokenSymbol && !isRequestToken(request.tokenSymbol)) return UNREADABLE
    const rate = Number(request.requestedFxRate)
    const fiat =
        request.currency && request.currency.toUpperCase() !== 'USD' && request.requestedAmount && rate > 0
            ? request.currency.toUpperCase()
            : null
    const asked: Money | undefined = fiat
        ? { amount: request.requestedAmount!, currency: fiat }
        : decimal(request.tokenAmount)
          ? { amount: request.tokenAmount, currency: 'USD' }
          : undefined
    const collected = fiat ? request.totalCollectedAmount / rate : request.totalCollectedAmount
    // a paid-off request shows its full amount: bank money is owner-only on this read, and a lossy
    // rail may close it a fraction of a cent short (plan 3.2: paid in full is M2 at 100 %)
    const shown = request.paidOff && asked ? Math.max(collected, Number(asked.amount)) : collected
    const received: Money | undefined = shown > 0 ? { amount: String(shown), currency: fiat ?? 'USD' } : undefined
    return {
        kind: 'request',
        status: request.status === 'OPEN' ? 'open' : 'closed',
        requester: { name: request.username, address: request.recipientAddress },
        asked,
        received,
        payers: request.payers,
        note: request.reference ?? undefined,
        initiatorLocale: request.initiatorLocale ?? null,
    }
}

// a positive decimal as the API and the URL write it: 25, 25.5, .5
const decimal = (value: string): boolean => /^(\d+\.?\d*|\.\d+)$/.test(value) && Number(value) > 0

type ChargeRead = Pick<TRequestChargeResponse, 'tokenSymbol' | 'tokenAmount' | 'initiatorLocale'> & {
    paid: boolean
    paidOn?: string
    payer?: Person
    requester: Person
    note: string | null
}

/** The public read of GET /request-charges/:uuid, only the fields a card prints */
function parseCharge(body: unknown): ChargeRead | null {
    if (!isRecord(body) || !isRecord(body.requestLink)) return null
    const link = body.requestLink
    if (typeof link.recipientAddress !== 'string') return null
    const owner =
        isRecord(link.recipientAccount) && isRecord(link.recipientAccount.user) ? link.recipientAccount.user : {}
    const fulfilment = isRecord(body.fulfillmentPayment) ? body.fulfillmentPayment : null
    const paid = fulfilment?.status === 'SUCCESSFUL'
    // the payer's account rides on the listed payment; the fulfilment copy may lack it
    const payments = Array.isArray(body.payments) ? body.payments.filter(isRecord) : []
    const payment = payments.find((p) => p.status === 'SUCCESSFUL') ?? fulfilment ?? {}
    const payerAccount = isRecord(payment.payerAccount) ? payment.payerAccount : {}
    const payerUser = isRecord(payerAccount.user) ? payerAccount.user : {}
    return {
        tokenSymbol: text(body.tokenSymbol) ?? '',
        tokenAmount: text(body.tokenAmount) ?? '',
        paid,
        paidOn: (fulfilment && (text(fulfilment.verifiedAt) ?? text(fulfilment.createdAt))) || undefined,
        payer: paid
            ? { name: text(payerUser.username) ?? undefined, address: text(payment.payerAddress) ?? undefined }
            : undefined,
        requester: { name: text(owner.username) ?? undefined, address: link.recipientAddress },
        note: text(link.reference),
        // initiatorLocale arrives with peanut-api-ts#2550; until then the card is English
        initiatorLocale: text(body.initiatorLocale),
    }
}

/**
 * A charge link (?chargeId=): paid, it is a receipt (T2, payer to requester);
 * unpaid, it asks for the charge's amount (M1). A token that is no USD
 * stablecoin has no card amount: a paid one gets the site default, an unpaid
 * one cannot be paid any more (TASK-23850).
 */
async function chargeSubject(uuid: string): Promise<PreviewSubject> {
    const charge = await read('/request-charges/{uuid}', `/request-charges/${uuid}`, parseCharge)
    if (!charge) return UNREADABLE
    const amount: Money | undefined =
        decimal(charge.tokenAmount) && isStableCoin(charge.tokenSymbol)
            ? { amount: charge.tokenAmount, currency: 'USD' }
            : undefined
    const initiatorLocale = charge.initiatorLocale ?? null
    if (charge.paid) {
        const receipt: SubjectOf<'receipt'> = {
            kind: 'receipt',
            verb: 'request_payment',
            status: 'done',
            from: charge.payer,
            to: charge.requester,
            amount,
            date: charge.paidOn,
            initiatorLocale,
        }
        return receipt
    }
    if (!isRequestToken(charge.tokenSymbol)) return UNREADABLE
    return {
        kind: 'request',
        status: 'open',
        requester: charge.requester,
        asked: amount,
        note: charge.note ?? undefined,
        initiatorLocale,
    }
}

/**
 * A typed link with no record: /<recipient>[@chain][/<amount><token>]. It asks
 * for the amount in the URL, because the page shows that amount too. A Peanut
 * handle is looked up, so an unknown one gets the site default and a known one
 * speaks its owner's language; an address or ENS name has no language.
 */
async function typedSubject(segments: string[]): Promise<PreviewSubject> {
    const first = segments[0]
    if (!first || !couldBeRecipient(first)) return UNREADABLE
    const recipient = decodeURIComponent(first).split('@')[0].toLowerCase()
    const { amount, token } = segments[1] ? parseAmountAndToken(decodeURIComponent(segments[1])) : {}
    // the page refuses a request in any token but USDC or USDT (TASK-23850)
    if (token && !isRequestToken(token)) return UNREADABLE
    const asked = amount && decimal(amount) ? { amount, currency: 'USD' } : undefined

    if (isAddress(recipient) || recipient.endsWith('.eth')) {
        const requester = isAddress(recipient) ? { address: recipient } : { name: recipient }
        return { kind: 'request', status: 'open', requester, asked, initiatorLocale: null }
    }
    const profile = await loadProfileSubject(recipient)
    if (profile.kind !== 'profile') return UNREADABLE
    return {
        kind: 'request',
        status: 'open',
        requester: profile.person,
        asked,
        initiatorLocale: profile.initiatorLocale,
    }
}
