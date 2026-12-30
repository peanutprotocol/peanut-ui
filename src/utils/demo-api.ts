// Client-side demo API router. Reached only from callApi (api-fetch.ts) when
// isDemoMode() is true after explicit entry on web or native. Returns synthetic
// data so every screen loads with no JWT and no network. Pure: no writes, no
// side-effects, no real money can move (UserOps are hard-stopped elsewhere).

import {
    PEANUT_WALLET_CHAIN,
    PEANUT_WALLET_TOKEN,
    PEANUT_WALLET_TOKEN_DECIMALS,
    PEANUT_WALLET_TOKEN_SYMBOL,
} from '@/constants/zerodev.consts'
import {
    DEMO_ADDRESS,
    DEMO_PIX_BR_CODE,
    DEMO_CONTACTS,
    DEMO_HISTORY_ENTRIES,
    DEMO_LIMITS,
    DEMO_USER,
} from '@/constants/demo-data'
import { PEANUT_API_URL } from '@/constants/general.consts'
import { parseResidenceRestrictionSets } from '@/utils/residence-restriction-sets'
import { deriveResidenceRestrictionsFrom, isQrResidenceRestricted } from '@/utils/residence-restrictions'
import { DEMO_RESIDENCE_RESTRICTIONS, KYC_USER_READS } from '@/utils/demo-kyc'
import { CLAIMABLE_USD_PREVIEW, DEPOSIT_RAIL_POLICY } from '@/features/deposit-accounts/__fixtures__/railPolicy'
import { REWARDS_SCREEN_DEFAULT } from '@/features/rewards/v3/__fixtures__/rewards'
import type { DepositAccount } from '@/features/deposit-accounts/types'
import type { RainCardFunding, RainFundingAccess } from '@/services/rain'
import type { NotificationPreferences } from '@/services/notifications'
import type { UsdPayoutRailFees } from '@/services/services.types'
import type { KycIntents } from '@/hooks/useKycIntents'
import { REQUIRED_API_CONTRACTS } from '@/constants/api-contracts.json'

const CHAIN_ID = PEANUT_WALLET_CHAIN.id.toString()
const CREATED_AT = '2026-01-01T00:00:00.000Z'
const PASSTHROUGH_TIMEOUT_MS = 10_000

// Public read-only rate endpoints proxied to the real backend so demo shows live
// FX rates. Best-effort: any failure falls through to the canned handler below.
// /tokens/price is public too — the canned {} fallback is NOT a valid shape
// for it.
const PASSTHROUGH_GET = new Set(['/bridge/exchange-rate', '/manteca/prices', '/fx/rate', '/tokens/price'])

const EMPTY_GRAPH = {
    nodes: [] as unknown[],
    edges: [] as unknown[],
    p2pEdges: [] as unknown[],
    stats: { totalNodes: 0, totalEdges: 0, totalP2PEdges: 0, usersWithAccess: 0, orphans: 0 },
}

const soon = () => new Date(Date.now() + 120_000).toISOString()

/** One demo Pix deposit whose code can be paid for `msLeft` more. */
const demoPixDeposit = (msLeft: number) => ({
    provider: 'avenia',
    intentId: 'demo-pix-deposit',
    status: 'AWAITING_USER_ACTION',
    codePayable: true,
    pixReceived: false,
    expiresAt: new Date(Date.now() + msLeft).toISOString(),
    amountBrl: '100.00',
    usdcAmount: '17.940500',
    fixedFeeBrl: '0.75',
    // Avenia's rate and every fee: (100.00 − 1.69) ÷ 5.48 = 17.94
    exchangeRate: '5.480000',
    providerFeeBrl: '1.69',
    brCode: DEMO_PIX_BR_CODE,
    payerCpfMasked: '123.***.***-09',
})

const demoPixWithdrawDisplay = () => ({
    amountBrl: '106.75',
    pixKey: '12345678909',
    ownAccount: true,
    holderName: 'DEMO RECIPIENT',
    bankName: 'Demo Bank',
    withdrawUsd: '20.020325',
    rate: '5.369543',
    fixedFeeBrl: '0.75',
    // Avenia's rate and every fee: 20.020325 × 5.40 − 1.36 = 106.75
    exchangeRate: '5.400000',
    providerFeeBrl: '1.36',
    arrivalEstimateSeconds: 60,
    provider: 'Avenia',
})

/** A Pix BR Code's own amount (EMV tag 54), or null for a code that leaves the amount to the payer. */
function brCodeAmount(brCode: string): string | null {
    for (let at = 0; at + 4 <= brCode.length; ) {
        const tag = brCode.slice(at, at + 2)
        const length = Number(brCode.slice(at + 2, at + 4))
        if (!Number.isInteger(length)) return null
        if (tag === '54') return brCode.slice(at + 4, at + 4 + length)
        at += 4 + length
    }
    return null
}

/**
 * The review of a merchant Pix code on the neutral pay routes, as the API answers it: the code's
 * own amount, or the reais sent for a code without one (API-CONTRACT-M4 §2.1).
 */
const demoPixPayDisplay = (amountBrl: string, amountFixed: boolean) => {
    const rate = 5.364547
    const fixedFeeBrl = 0.75
    const withdrawUsd = ((Number(amountBrl) + fixedFeeBrl) / rate).toFixed(6)
    // Avenia's own rate, and every fee so that withdrawUsd × 5.40 − fee = the reais
    const exchangeRate = 5.4
    return {
        amountBrl: Number(amountBrl).toFixed(2),
        amountFixed,
        merchantName: 'PADARIA PAO DOURADO LTDA',
        merchantTaxIdMasked: '12.345.678/0001-95',
        bankName: 'Banco Inter S.A.',
        withdrawUsd,
        rate: String(rate),
        fixedFeeBrl: fixedFeeBrl.toFixed(2),
        exchangeRate: exchangeRate.toFixed(6),
        providerFeeBrl: (Number(withdrawUsd) * exchangeRate - Number(amountBrl)).toFixed(2),
        arrivalEstimateSeconds: 60,
        provider: 'Avenia',
    }
}

/** A code without an amount of its own is reviewed only with the reais the payer typed. */
function demoPixPayReview(body: { brCode?: string; amountBrl?: string }) {
    const own = brCodeAmount(body.brCode ?? '')
    if (own) return demoPixPayDisplay(own, true)
    if (body.amountBrl) return demoPixPayDisplay(body.amountBrl, false)
    return json({ error: 'This Pix code has no amount', code: 'PAYMENT_DESTINATION_MISSING_AMOUNT' }, 400)
}

function json(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data ?? {}), {
        status,
        headers: { 'content-type': 'application/json' },
    })
}

type DemoRequestBody = {
    /** profile avatar pick (TASK-22142): string sets, null clears */
    avatarKey?: string | null
    tokenAmount?: string | number
    requestProps?: { tokenAmount?: string | number }
    local_price?: { amount?: string | number }
    reference?: string
    dismissActivationCelebration?: boolean
    username?: string
    /** card apply (demo): true submits, false/absent asks for terms */
    termsAccepted?: boolean
}

function parseBody(options?: RequestInit): DemoRequestBody {
    // Multipart callers (charges, send-links attachments) reach here through
    // apiFetch's demo routing with a FormData body — read it field-by-field so
    // a caller without an explicit JSON pre-intercept still records real
    // values instead of silently degrading to {} (e.g. amount '0').
    if (options?.body instanceof FormData) {
        const out: Record<string, unknown> = {}
        options.body.forEach((value, key) => {
            if (typeof value !== 'string') return // File/Blob — not body data
            // Only object/array fields arrive JSON-stringified (charges appends
            // non-File objects via JSON.stringify); parse just those. Parsing
            // every string would coerce "123"/"true" into numbers/booleans and
            // violate declared string fields (reference, username) — gating on
            // the first char is simpler and safer than a known-field list.
            const trimmed = value.trim()
            if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                try {
                    out[key] = JSON.parse(trimmed)
                    return
                } catch {
                    // malformed — keep the raw string
                }
            }
            out[key] = value
        })
        return out as DemoRequestBody
    }
    try {
        return typeof options?.body === 'string' ? JSON.parse(options.body) : {}
    } catch {
        return {}
    }
}

type Ctx = { params: Record<string, string>; options?: RequestInit }
type Handler = (ctx: Ctx) => unknown | Response

// ---- fixtures ----

const demoApiUser = (username: string) => ({
    userId: `demo-${username}`,
    username,
    accounts: [{ identifier: username, type: 'peanut-wallet' }],
    fullName: username,
    firstName: username,
    lastName: '',
    showFullName: true,
    totalUsdSentToCurrentUser: '0',
    totalUsdReceivedFromCurrentUser: '0',
    isVerified: true,
})

const demoCounterparty = (userId: string) => ({
    userId,
    email: '',
    profile_picture: null,
    username: 'demo-contact',
    bridgeCustomerId: null,
    fullName: 'Demo Contact',
    telegram: null,
    hasAppAccess: true,
    showFullName: true,
    createdAt: CREATED_AT,
    accounts: [],
    canReceiveBankOfframp: true,
    isVerified: true,
})

// Mirror GET /badge/catalog: only badges a user can earn today.
// Registry metric metadata alone is not an unlock path.
const DEMO_BADGE_CATALOG = [
    {
        code: 'CARD_FIRST_SWIPE',
        name: 'First Swipe',
        description: 'You put your card to work.',
        publicDescription: 'They put their card to work.',
        shareLine: 'Just put my Peanut card to work for the first time 💳',
        iconUrl: `${PEANUT_API_URL}/badges/art/happy_card.5e4c75ae4e3b.svg`,
        unlock: { kind: 'card_purchase' },
        earnable: true,
    },
    {
        code: 'CARD_SPENT_1K',
        name: '$1K Club',
        description: '$1K swiped.',
        publicDescription: '$1K swiped.',
        shareLine: 'Crossed $1K on the Peanut card 💳',
        iconUrl: `${PEANUT_API_URL}/badges/art/money_stack.fa298bce4eb6.svg`,
        unlock: { kind: 'card_spend', targetUsd: 1000 },
        earnable: true,
    },
    {
        code: 'ENS',
        name: 'Name Dropper',
        description: 'You paid at a name. Or got paid at yours.',
        publicDescription: 'They moved money with an ENS name.',
        shareLine: 'One ENS name, no address to copy 🔷',
        iconUrl: `${PEANUT_API_URL}/badges/art/ens.f2535790ce59.svg`,
        unlock: { kind: 'ens_payment' },
        earnable: true,
    },
    {
        code: 'TRON',
        name: 'Tron Native',
        description: 'Found on Tron. Where the dollars actually move.',
        publicDescription: 'Found on Tron. Where the dollars actually move.',
        shareLine: 'Peanut × Tron 🔺',
        iconUrl: `${PEANUT_API_URL}/badges/art/tron.79c00b5c4116.svg`,
        unlock: { kind: 'campaign' },
        earnable: true,
    },
]

const demoRequest = (uuid: string, options?: RequestInit) => {
    const body = parseBody(options)
    const tokenAmount = String(body.tokenAmount ?? body.requestProps?.tokenAmount ?? body.local_price?.amount ?? '0')
    return {
        uuid,
        chainId: CHAIN_ID,
        recipientAddress: DEMO_ADDRESS,
        tokenAmount,
        tokenAddress: PEANUT_WALLET_TOKEN,
        tokenDecimals: PEANUT_WALLET_TOKEN_DECIMALS,
        tokenType: 'erc20',
        tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
        trackId: null,
        reference: body.reference ?? null,
        attachmentUrl: null,
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
        paidAt: null,
        receivedAmount: null,
        bankInstructionsShared: false,
        charges: [],
        history: [],
        recipientAccount: {
            userId: 'demo-user',
            identifier: DEMO_ADDRESS,
            type: 'peanut-wallet',
            user: { username: 'demo' },
        },
        totalCollectedAmount: 0,
    }
}

// Stateful demo charge store so a freshly-created charge's real amount, time,
// and a random tx hash flow through to the receipt (instead of $0 / fixed date /
// 0xdede). Keyed by the generated charge id; in-memory is enough for the
// post-send receipt (same session).
const demoCharges = new Map<string, { amount: string; createdAt: string; txHash: string }>()

const randomHex = (n: number) =>
    Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('')
const randomTxHash = () => `0x${randomHex(64)}`

const createDemoCharge = (options?: RequestInit) => {
    const body = parseBody(options)
    const amount = String(body.requestProps?.tokenAmount ?? body.tokenAmount ?? body.local_price?.amount ?? '0')
    const id = `demo-charge-${randomHex(12)}`
    demoCharges.set(id, { amount, createdAt: new Date().toISOString(), txHash: randomTxHash() })
    return {
        data: { id, code: 'DEMO', hosted_url: '', created_at: new Date().toISOString(), status: 'NEW' },
        warnings: [],
    }
}

const demoPayment = (chargeUuid: string) => {
    const stored = demoCharges.get(chargeUuid)
    return {
        uuid: 'demo-payment',
        paidTokenAddress: PEANUT_WALLET_TOKEN,
        payerChainId: CHAIN_ID,
        payerTransactionHash: stored?.txHash ?? randomTxHash(),
        createdAt: stored?.createdAt ?? new Date().toISOString(),
        requestCharge: {
            uuid: chargeUuid,
            chainId: CHAIN_ID,
            createdAt: stored?.createdAt ?? new Date().toISOString(),
            tokenAddress: PEANUT_WALLET_TOKEN,
            tokenAmount: stored?.amount ?? '0',
            tokenDecimals: PEANUT_WALLET_TOKEN_DECIMALS,
            requestLink: { recipientAddress: DEMO_ADDRESS },
        },
    }
}

const demoRequestCharge = (id: string) => {
    const stored = demoCharges.get(id)
    const amount = stored?.amount ?? '0'
    const createdAt = stored?.createdAt ?? new Date().toISOString()
    return {
        uuid: id,
        createdAt,
        link: '',
        chainId: CHAIN_ID,
        tokenAmount: amount,
        tokenAddress: PEANUT_WALLET_TOKEN,
        tokenDecimals: PEANUT_WALLET_TOKEN_DECIMALS,
        tokenType: 'erc20',
        tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
        transactionType: 'WITHDRAW',
        updatedAt: createdAt,
        payments: [],
        fulfillmentPayment: null,
        currencyCode: 'USD',
        currencyAmount: amount,
        timeline: [],
        requestLink: {
            uuid: 'demo-request',
            recipientAddress: DEMO_ADDRESS,
            reference: null,
            attachmentUrl: null,
            trackId: null,
            recipientAccount: {
                userId: 'demo-user',
                identifier: DEMO_ADDRESS,
                type: 'peanut-wallet',
                user: { username: 'demo' },
            },
        },
    }
}

const demoDepositAddress = () => ({
    depositAddress: DEMO_ADDRESS,
    minDepositLimitUsd: 10,
    maxDepositLimitUsd: 10000,
    supportedChains: ['arbitrum', 'ethereum', 'base', 'optimism', 'polygon'],
})

const demoSendLink = (pubKey: string) => ({
    pubKey,
    depositIdx: 0,
    chainId: CHAIN_ID,
    contractVersion: 'v4.4',
    status: 'completed',
    createdAt: CREATED_AT,
    senderAddress: DEMO_ADDRESS,
    amount: '0',
    tokenAddress: PEANUT_WALLET_TOKEN,
    tokenDecimals: PEANUT_WALLET_TOKEN_DECIMALS,
    tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
    sender: {
        userId: 'demo-user',
        username: 'demo',
        fullName: 'Demo User',
        bridgeKycStatus: 'approved',
        accounts: [{ identifier: DEMO_ADDRESS, type: 'peanut-wallet' }],
    },
    events: [],
})

const demoMantecaDeposit = () => ({
    id: 'demo-deposit',
    numberId: '1',
    externalId: 'demo',
    userId: 'demo-user',
    userNumberId: '1',
    userExternalId: 'demo',
    status: 'PENDING',
    type: 'RAMP_OPERATION',
    details: {
        depositAddresses: { BANK_TRANSFER: '0000003100010000000001' },
        depositAddress: '0000003100010000000001',
        depositAlias: 'demo.peanut.mp',
        withdrawCostInAgainst: '0',
        withdrawCostInAsset: '0',
        price: '1000',
        priceExpireAt: soon(),
    },
    currentStage: 1,
    stages: {
        '1': { stageType: 'DEPOSIT', asset: 'ARS', thresholdAmount: '0', useOverflow: false, expireAt: soon() },
        '2': {
            stageType: 'EXCHANGE',
            side: 'BUY',
            type: 'MARKET',
            asset: 'USDC',
            against: 'ARS',
            assetAmount: '0',
            price: '1000',
            priceCode: 'demo',
        },
        '3': {
            stageType: 'WITHDRAW',
            network: 'ARBITRUM',
            asset: 'USDC',
            amount: '0',
            to: DEMO_ADDRESS,
            destination: { address: DEMO_ADDRESS, bankCode: '' },
        },
    },
    creationTime: CREATED_AT,
    updatedAt: CREATED_AT,
})

const demoMantecaWithdraw = () => ({
    id: 'demo-withdraw',
    numberId: '1',
    userId: 'demo-user',
    userNumberId: '1',
    userExternalId: 'demo',
    status: 'PENDING',
    type: 'RAMP_OPERATION',
    details: {
        depositAddresses: { ARBITRUM: DEMO_ADDRESS },
        depositAddress: DEMO_ADDRESS,
        depositAvailableNetworks: ['ARBITRUM'],
        withdrawCostInAgainst: '0',
        withdrawCostInAsset: '0',
        price: '1000',
        priceExpireAt: soon(),
    },
    currentStage: 1,
    stages: {
        1: {
            stageType: 'EXCHANGE',
            side: 'SELL',
            type: 'MARKET',
            asset: 'USDC',
            against: 'ARS',
            assetAmount: '0',
            price: '1000',
            priceCode: 'demo',
        },
        2: {
            stageType: 'WITHDRAW',
            asset: 'ARS',
            amount: '0',
            to: 'demo-bank',
            destination: { address: 'demo-bank', bankCode: '' },
        },
    },
    creationTime: CREATED_AT,
    updatedAt: CREATED_AT,
})

// Mirrors the server stamping activationCelebratedAt on dismiss. Persisted to
// localStorage so the "You're unlocked" celebration shows once per install —
// the previous in-memory flag reset on every cold start, re-showing the modal
// on every demo launch. The in-memory cache keeps dismissal working within the
// session even when storage throws.
const DEMO_CELEBRATED_AT_KEY = 'peanut_demo_activation_celebrated_at'
let demoActivationCelebratedAt: string | null = null

const getDemoActivationCelebratedAt = (): string | null => {
    if (demoActivationCelebratedAt) return demoActivationCelebratedAt
    try {
        demoActivationCelebratedAt = window.localStorage.getItem(DEMO_CELEBRATED_AT_KEY)
    } catch {}
    return demoActivationCelebratedAt
}

const stampDemoActivationCelebrated = (): void => {
    demoActivationCelebratedAt = new Date().toISOString()
    try {
        window.localStorage.setItem(DEMO_CELEBRATED_AT_KEY, demoActivationCelebratedAt)
    } catch {}
}

// The picked profile avatar (TASK-22142), tab-scoped like the rest of the
// demo state: a pick made through the picker must survive the next
// GET /users/me or the tile snaps back. Fixtures still override on top.
let demoAvatarKey: string | null = null
// demo state: applying for the card flips the overview to a PENDING
// application so the entry screen advances like the real flow
let demoCardApplied = false

// ---- routes (ordered: literal paths before :param paths) ----

/**
 * The euro account the demo user holds, shaped like sandbox output with
 * documentation coordinates instead of real ones.
 *
 * Sandbox opens the account in the user's own name, so `nameOnAccount` is
 * `user` and the holder is the demo user. Who may pay in, and on what terms,
 * is NOT written here: it comes from the one fixture table that mirrors the
 * backend's rail rules, so demo and the design harness cannot disagree about
 * what a euro account promises.
 */
const DEMO_DEPOSIT_ACCOUNT_EUR = {
    id: 'demo-deposit-account-eur',
    railId: 'bridge.sepa_eu',
    country: 'DEU',
    currency: 'EUR',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: DEPOSIT_RAIL_POLICY.SEPA_EU.sender },
    rules: DEPOSIT_RAIL_POLICY.SEPA_EU.rules,
    instructions: {
        accountHolderName: 'Demo User',
        bankName: 'Modern Treasury Bank',
        bankAddress: 'Rue du Commerce 4, 1000 Brussels, Belgium',
        iban: 'DE89 3704 0044 0532 0130 00',
        bic: 'MTBEBEBB',
        beneficiaryName: 'Demo User',
        beneficiaryAddress: 'Prinsengracht 263, 1016 GV Amsterdam, Netherlands',
        paymentRails: ['sepa'],
    },
} satisfies DepositAccount

// Tab-scoped like the avatar: a switch flipped in demo survives the next read.
let demoNotificationPreferences: NotificationPreferences = {
    push: true,
    email: true,
    marketingPush: false,
    emailUpdates: true,
    pushPermission: 'granted',
}

const MANTECA_LOCAL_RESIDENCES = new Set(['AR', 'BR'])

const DEMO_RESTRICTION_SETS = parseResidenceRestrictionSets(DEMO_RESIDENCE_RESTRICTIONS)!

/**
 * GET /config/kyc-intents for a residence (and the ID's issuing country), from
 * the demo backend's own restriction answer: sanctioned residences close
 * Manteca, the UK and banking-restricted residences close the bank, card-restricted
 * ones close the card, and local transfers open only in AR and BR. A refused
 * issuer closes everything else; a Russian ID closes the card.
 */
function demoKycIntents(residence: string, idCountry: string | undefined, offlineCapture: boolean): KycIntents {
    const sets = DEMO_RESTRICTION_SETS
    const restrictions = deriveResidenceRestrictionsFrom(sets, residence)
    const sanctioned = isQrResidenceRestricted(sets, residence)
    const documentRefused = !!idCountry && sets.refusedIdIssuers.has(idCountry)
    const intent = (refusal: NonNullable<KycIntents['qr']['reason']> | null, documentRefusesCard = false) => {
        const reason = refusal ?? (documentRefused || documentRefusesCard ? 'document_country_unsupported' : null)
        return reason ? { available: false, reason } : { available: true }
    }
    const bank = intent(
        residence === 'GB' ? 'uk_resident_blocked' : restrictions.banking ? 'residence_bank_restricted' : null
    )
    // Match the Brazil signup funding options in Screen Library captures.
    const bankCurrencies = offlineCapture && residence === 'BR' && bank.available ? ['USD', 'EUR', 'GBP', 'MXN'] : []
    return {
        qr: intent(sanctioned ? 'residence_sanctioned' : null),
        local: intent(
            sanctioned
                ? 'residence_sanctioned'
                : MANTECA_LOCAL_RESIDENCES.has(residence)
                  ? null
                  : 'local_residence_unsupported'
        ),
        // a Russian ID verifies without the card (peanut.russian-document)
        card: intent(restrictions.card ? 'geo-blocked' : null, idCountry === 'RU'),
        bank: { ...bank, currencies: bankCurrencies },
    }
}

const ROUTES: Array<{ method: string; pattern: string; handler: Handler }> = [
    // user
    {
        method: 'GET',
        pattern: '/users/me',
        handler: () => {
            const celebratedAt = getDemoActivationCelebratedAt()
            return {
                ...DEMO_USER,
                user: {
                    ...DEMO_USER.user,
                    avatarKey: demoAvatarKey,
                    ...(celebratedAt ? { activationCelebratedAt: celebratedAt } : {}),
                },
            }
        },
    },
    // The bank form asks for this the moment it opens with "this account is
    // mine" ticked, so every fixture that mounts the form needs an answer or
    // the capture harness fails on an unmapped route. An empty body is the
    // route's own "nothing to prefill" answer: the form asks for the address,
    // which is what the form fixtures exist to show. A fixture that wants the
    // prefilled form overrides this key with a synthetic address.
    { method: 'GET', pattern: '/users/me/verified-address', handler: () => ({}) },
    { method: 'GET', pattern: '/ens/reverse/:address', handler: () => ({ name: null }) },
    // every avatar asks for the served art map; empty keeps the bundled art,
    // which is what prod serves while it has no art bucket
    { method: 'GET', pattern: '/avatars/art', handler: () => ({}) },
    // the app reads kill switches on start; empty keeps the built-in defaults
    { method: 'GET', pattern: '/config/kill-switches', handler: () => ({}) },
    // the attention manager asks on every authed screen; no ranking and no verdicts leave the app's registry in charge
    {
        method: 'GET',
        pattern: '/users/me/attention',
        handler: () => ({ version: 1, ranking: [], verdicts: {}, nextAsk: null }),
    },
    {
        method: 'GET',
        pattern: '/users/contacts',
        handler: () => ({ contacts: DEMO_CONTACTS, total: DEMO_CONTACTS.length, hasMore: false }),
    },
    { method: 'GET', pattern: '/users/limits', handler: () => DEMO_LIMITS },
    // empty by default — the address-book fixtures override this with entries
    { method: 'GET', pattern: '/users/saved-addresses', handler: () => ({ savedAddresses: [] }) },
    { method: 'GET', pattern: '/users/history', handler: () => ({ entries: DEMO_HISTORY_ENTRIES, hasMore: false }) },
    { method: 'GET', pattern: '/users/bridge-tos-link', handler: () => ({ tosLink: '' }) },
    { method: 'POST', pattern: '/users/bridge-tos-confirm', handler: () => ({ accepted: true }) },
    { method: 'POST', pattern: '/users/kyc/bridge-terms', handler: () => ({ accepted: true }) },
    // The demo user verified before Smart Paperwork Verification, so the API keeps them on today's flow.
    ...Object.entries(KYC_USER_READS).map(([key, read]) => {
        const [method, pattern] = key.split(' ')
        return { method, pattern, handler: () => read(DEMO_USER) }
    }),
    // Nothing newer than the stored status, so the profile's answer stands.
    { method: 'POST', pattern: '/users/kyc/identity/refresh', handler: () => ({ status: null }) },
    // The demo user's check is over, so no identity session reopens.
    {
        method: 'POST',
        pattern: '/users/kyc/attempts/:attemptId/token',
        handler: () => json({ code: 'verification_complete' }, 409),
    },
    { method: 'POST', pattern: '/users/interaction-status', handler: () => ({}) },
    // No arrival prompt by default: the drawer shows only in the arrival-* fixtures.
    { method: 'POST', pattern: '/users/me/arrival', handler: () => ({ prompt: null }) },
    {
        method: 'POST',
        pattern: '/users/username/check',
        handler: ({ options }) => {
            const username = String(parseBody(options).username ?? '').toLowerCase()
            const found =
                username === DEMO_USER.user.username || DEMO_CONTACTS.some((contact) => contact.username === username)
            return { found }
        },
    },
    { method: 'POST', pattern: '/users/accounts', handler: () => ({ id: 'demo-bank' }) },
    // Standing deposit accounts. The baseline user holds the EUR one and
    // nothing else, so the list shows one held corridor and the rest open to
    // claim — the state most users are in. Fixtures override this to reach the
    // others.
    {
        method: 'GET',
        pattern: '/users/deposit-accounts',
        // The dollar corridor is the one the demo user can still open, so it
        // comes back with the terms it would carry. Held corridors are never
        // in `claimable` — their terms are confirmed and travel on the account.
        handler: () => ({ depositAccounts: [DEMO_DEPOSIT_ACCOUNT_EUR], claimable: [CLAIMABLE_USD_PREVIEW] }),
    },
    {
        method: 'POST',
        pattern: '/users/deposit-accounts',
        handler: () => ({ depositAccount: DEMO_DEPOSIT_ACCOUNT_EUR }),
    },
    {
        method: 'GET',
        pattern: '/users/username/:username',
        handler: ({ params }) => {
            // Only the demo cast resolves: the demo user plus the seeded contacts
            // (recipient resolution + profile lookups keep working). Everything
            // else 404s — Signup's availability probe reads 200 as "taken", so a
            // blanket 200 blocked signup for EVERY username when the demo flag
            // was still latched from a 'demo' invite-code entry. Responses carry
            // the CANONICAL record's identity — inventing one via demoApiUser
            // gave 'demo' userId 'demo-demo' instead of 'demo-user'/DEMO_ADDRESS.
            if (params.username === DEMO_USER.user.username) {
                const { userId, username, fullName, showFullName } = DEMO_USER.user
                return {
                    userId,
                    username,
                    accounts: DEMO_USER.accounts.map((a) => ({ identifier: a.identifier, type: a.type })),
                    fullName,
                    firstName: fullName?.split(' ')[0] ?? username,
                    lastName: fullName?.split(' ').slice(1).join(' ') ?? '',
                    showFullName,
                    totalUsdSentToCurrentUser: '0',
                    totalUsdReceivedFromCurrentUser: '0',
                    isVerified: true,
                }
            }
            const contact = DEMO_CONTACTS.find((c) => c.username === params.username)
            if (!contact) return json({ error: 'not found' }, 404)
            return {
                userId: contact.userId,
                username: contact.username,
                // contacts carry no account data — synthesize the same
                // username-keyed peanut-wallet demoApiUser always used
                accounts: [{ identifier: contact.username, type: 'peanut-wallet' }],
                fullName: contact.fullName,
                firstName: contact.fullName?.split(' ')[0] ?? contact.username,
                lastName: contact.fullName?.split(' ').slice(1).join(' ') ?? '',
                showFullName: contact.showFullName,
                totalUsdSentToCurrentUser: '0',
                totalUsdReceivedFromCurrentUser: '0',
                isVerified: contact.isVerified,
            }
        },
    },
    { method: 'GET', pattern: '/users/:userId/rewards', handler: () => [] },
    { method: 'GET', pattern: '/users/:userId', handler: ({ params }) => demoCounterparty(params.userId) },
    {
        method: 'POST',
        pattern: '/update-user',
        handler: ({ options }) => {
            const body = parseBody(options)
            if (body.dismissActivationCelebration) stampDemoActivationCelebrated()
            // string sets, null clears, absent leaves it alone — as the API does
            if ('avatarKey' in body) demoAvatarKey = body.avatarKey ?? null
            return demoApiUser(body.username ?? 'demo')
        },
    },

    // history detail
    { method: 'GET', pattern: '/history/:entryId', handler: () => DEMO_HISTORY_ENTRIES[0] },

    // requests (search hits GET /requests → 404 → caller treats as "none")
    { method: 'GET', pattern: '/requests', handler: () => json({ error: 'not found' }, 404) },
    { method: 'POST', pattern: '/requests', handler: ({ options }) => demoRequest('demo-request', options) },
    { method: 'GET', pattern: '/requests/:uuid', handler: ({ params }) => demoRequest(params.uuid) },
    {
        method: 'PATCH',
        pattern: '/requests/:uuid',
        handler: ({ params, options }) => demoRequest(params.uuid, options),
    },
    { method: 'DELETE', pattern: '/requests/:uuid', handler: ({ params }) => demoRequest(params.uuid) },
    // What is left to pay on each rail. A demo request is in dollars and shares
    // no bank details, so the Peanut rail alone answers, with no figure: the
    // demo request is open-amount. A fixture overrides this where it needs rails.
    {
        method: 'GET',
        pattern: '/requests/:uuid/pay-amounts',
        handler: () => ({
            requestCurrency: 'USD',
            requestAmount: null,
            remainingAmount: null,
            rails: [{ kind: 'peanut_balance', payerAmount: { amount: null, currency: 'USD', isEstimate: false } }],
        }),
    },

    // The requester's bank details, read only for a request that shares them.
    // The demo request shares none, so no demo screen reads this; the fixtures
    // that turn sharing on read it under the strict capture harness and lay
    // their own account over it. The answer is a 200 because the harness keeps
    // this status for the fixture's override.
    {
        method: 'GET',
        pattern: '/requests/:uuid/deposit-instructions',
        handler: ({ params }) => ({
            depositAccount: DEMO_DEPOSIT_ACCOUNT_EUR,
            paymentReference: params.uuid.slice(0, 8),
        }),
    },

    // A provider's request for more information (TASK-25645). The demo user has none open: the read answers one
    // already in review, with no questions, and a send is accepted. A fixture states its own request.
    {
        method: 'GET',
        pattern: '/users/information-requests/:id',
        handler: ({ params }) => ({
            id: params.id,
            provider: 'bridge',
            state: 'in_review',
            deadline: '2027-01-04T00:00:00.000Z',
            onExpiry: 'close_request',
            itemCount: 0,
            since: '2026-12-01T09:00:00.000Z',
            version: 'demo',
            items: [],
            submission: { status: 'accepted', at: '2026-12-01T09:00:00.000Z' },
        }),
    },
    { method: 'POST', pattern: '/users/information-requests/:id/answers', handler: () => ({ status: 'accepted' }) },

    // Manteca in-app limit-increase status and document upload (TASK-26141).
    // Default demo response keeps featureEnabled=false so existing capture fixtures stay unchanged;
    // limit-increase fixtures override this route with their own state.
    {
        method: 'GET',
        pattern: '/users/manteca/limit-increase',
        handler: () => ({
            featureEnabled: false,
            eligible: false,
            ineligibleReason: 'feature_disabled',
            geo: 'AR',
            limits: {
                currency: 'ARS',
                monthlyLimit: '1000000',
                availableMonthlyLimit: '950000',
                yearlyLimit: '12000000',
                availableYearlyLimit: '11800000',
            },
            closeToLimit: false,
            closeToLimitTimeframe: null,
            request: null,
        }),
    },
    {
        method: 'POST',
        pattern: '/users/manteca/limit-increase',
        handler: () => ({ id: 'demo-limit-increase-1', status: 'PENDING_REVIEW' }),
    },

    // send links
    { method: 'GET', pattern: '/send-links', handler: () => demoSendLink('demo-pubkey') },
    { method: 'POST', pattern: '/send-links', handler: () => demoSendLink('demo-pubkey') },
    { method: 'PATCH', pattern: '/send-links/claim/:txHash/associate-user', handler: () => ({}) },
    {
        method: 'GET',
        pattern: '/send-links/:pubKey/status',
        handler: ({ params }) => ({ ...demoSendLink(params.pubKey), status: 'CLAIMED' }),
    },
    { method: 'GET', pattern: '/send-links/:pubKey', handler: ({ params }) => demoSendLink(params.pubKey) },
    { method: 'PATCH', pattern: '/send-links/:pubKey', handler: ({ params }) => demoSendLink(params.pubKey) },

    // charges
    { method: 'POST', pattern: '/charges', handler: ({ options }) => createDemoCharge(options) },
    { method: 'POST', pattern: '/charges/:chargeId/payments', handler: ({ params }) => demoPayment(params.chargeId) },
    { method: 'GET', pattern: '/charges/:chargeId/payments', handler: () => [] },
    { method: 'GET', pattern: '/charges/:id', handler: () => ({}) },
    { method: 'GET', pattern: '/request-charges/:id', handler: ({ params }) => demoRequestCharge(params.id) },

    // Fallback for the /fx/rate passthrough when the live call fails. Without a
    // handler this lands on defaultShape and answers 200 {}, which the response
    // validator then rejects — a contract violation dressed as a success. A
    // canned rate is not an option either: handlers never see the query string,
    // and fetchDisplayRate rejects any payload whose pair does not match what
    // was asked. 503 is the truthful answer, and the hook already fails closed
    // on it rather than showing a stale or invented number.
    {
        method: 'GET',
        pattern: '/fx/rate',
        handler: () => json({ error: 'FX_UNAVAILABLE', message: 'Exchange rates are unavailable.' }, 503),
    },
    {
        method: 'GET',
        pattern: '/fx/rates',
        handler: () => json({ error: 'FX_UNAVAILABLE', message: 'Exchange rates are unavailable.' }, 503),
    },
    {
        method: 'GET',
        pattern: '/fx/fees',
        handler: () => json({ error: 'FX_UNAVAILABLE', message: 'Fee schedule is unavailable.' }, 503),
    },
    {
        method: 'GET',
        pattern: '/fx/reference',
        handler: () => json({ error: 'FX_REFERENCE_UNAVAILABLE', message: 'Benchmarks are unavailable.' }, 404),
    },

    // The QR payment form asks for the card-vs-local-rail markup. The demo has
    // no live observations, and 404 is the API's "nothing to compare" answer,
    // so the form shows no savings claim instead of an invented one.
    {
        method: 'GET',
        pattern: '/fx/card-markup',
        handler: () => json({ error: 'NO_CARD_MARKUP', message: 'No card markup to compare.' }, 404),
    },

    // Without a handler this landed on defaultShape ({}), and the recovery page
    // called BigInt(undefined) during render.
    {
        method: 'GET',
        pattern: '/rain/cards/recover-funds/preview',
        handler: () => ({
            collateralProxy: '0x0000000000000000000000000000000000000000',
            recipient: '0x1111111111111111111111111111111111111111',
            amountWei: '0',
            amountCents: '0',
            dustWei: '0',
            hasRecoverableCard: false,
        }),
    },

    // bridge on/off-ramp
    {
        method: 'GET',
        pattern: '/bridge/exchange-rate',
        handler: () => ({
            from: 'USD',
            to: 'USD',
            midmarket_rate: '1',
            buy_rate: '1',
            sell_rate: '1',
            updated_at: CREATED_AT,
        }),
    },
    { method: 'POST', pattern: '/bridge/onramp/create', handler: () => ({ success: true }) },
    { method: 'DELETE', pattern: '/bridge/onramp/:transferId/cancel', handler: () => ({ success: true }) },
    {
        method: 'POST',
        pattern: '/bridge/offramp/create',
        handler: () => ({
            transferId: 'demo-transfer',
            depositInstructions: { toAddress: DEMO_ADDRESS, blockchainMemo: '' },
        }),
    },
    {
        method: 'POST',
        pattern: '/bridge/offramp/create-for-guest',
        handler: () => ({
            transferId: 'demo-transfer',
            depositInstructions: { toAddress: DEMO_ADDRESS, blockchainMemo: '' },
        }),
    },
    { method: 'POST', pattern: '/bridge/transfers/:transferId/confirm', handler: () => ({ success: true }) },
    { method: 'GET', pattern: '/bridge/customers/:customerId/external-accounts', handler: () => [] },
    { method: 'GET', pattern: '/bridge/customers/:customerId', handler: () => ({}) },

    // manteca
    {
        method: 'GET',
        pattern: '/manteca/prices',
        handler: () => ({
            ticker: 'USDC_ARS',
            buy: '1000',
            sell: '1000',
            timestamp: CREATED_AT,
            variation: { buy: { realtime: '0', daily: '0' }, sell: { realtime: '0', daily: '0' } },
            effectiveBuy: '1000',
            effectiveSell: '1000',
        }),
    },
    { method: 'POST', pattern: '/manteca/deposit', handler: () => demoMantecaDeposit() },
    { method: 'GET', pattern: '/manteca/deposit/open', handler: () => ({ data: null }) },
    {
        method: 'GET',
        pattern: '/manteca/deposit/:depositId/status',
        handler: ({ params }) => ({ id: params.depositId, status: 'PROCESSING', stage: 1, expired: false }),
    },
    { method: 'PATCH', pattern: '/manteca/deposit/:depositId/cancel', handler: () => demoMantecaDeposit() },
    {
        method: 'POST',
        pattern: '/manteca/withdraw/init',
        handler: () => ({
            priceLockCode: 'demo-lock',
            price: '1000',
            expiresAt: soon(),
            usdAmount: '0',
            fiatAmount: '0',
            currency: 'ARS',
        }),
    },
    { method: 'POST', pattern: '/manteca/withdraw/complete-with-signed-tx', handler: () => demoMantecaWithdraw() },
    { method: 'POST', pattern: '/manteca/withdraw', handler: () => demoMantecaWithdraw() },
    { method: 'POST', pattern: '/manteca/initiate-onboarding', handler: () => ({ url: '' }) },
    // A demo payee, so a PIX-key send shows a resolved owner the way it does
    // live. 200, not an error, so a fixture can override the name.
    {
        method: 'POST',
        pattern: '/manteca/pix-key/owner',
        handler: () => ({ name: 'DEMO RECIPIENT', legalIdMasked: null }),
    },
    {
        method: 'POST',
        pattern: '/manteca/qr-payment/init',
        handler: () => ({
            code: 'demo-qr',
            type: 'QR3_PAYMENT',
            companyId: 'demo',
            userId: 'demo-user',
            userNumberId: '1',
            userExternalId: 'demo',
            paymentRecipientName: 'Demo Merchant',
            paymentRecipientLegalId: '0',
            paymentAssetAmount: '0',
            paymentAsset: 'USDC',
            paymentPrice: '1000',
            paymentAgainstAmount: '0',
            paymentAgainst: 'ARS',
            expireAt: soon(),
            creationTime: CREATED_AT,
        }),
    },
    {
        method: 'POST',
        pattern: '/manteca/qr-payment/complete-with-signed-tx',
        handler: () => ({
            id: 'demo-qr',
            externalId: 'demo',
            sessionId: 'demo',
            status: 'COMPLETED',
            currentStage: 'DONE',
            stages: [],
            type: 'QR3_PAYMENT',
            details: {
                depositAddress: DEMO_ADDRESS,
                paymentAsset: 'USDC',
                paymentAgainst: 'ARS',
                paymentAgainstAmount: '0',
                paymentAssetAmount: '0',
                paymentPrice: '1000',
                priceExpireAt: soon(),
                merchant: { name: 'Demo Merchant' },
            },
        }),
    },

    // avenia (Brazil Pix for residents). 200s, so a fixture can override any field.
    // the demo user's Pix routes name Avenia (DEMO_PIX_ROUTES), so these answer as Avenia does
    {
        method: 'GET',
        pattern: '/pix/deposit/rules',
        handler: () => ({ minAmountBrl: '20', blockedBanks: [] }),
    },
    { method: 'POST', pattern: '/pix/deposit', handler: () => demoPixDeposit(600_000) },
    { method: 'GET', pattern: '/pix/deposit/:intentId', handler: () => demoPixDeposit(120_000) },
    {
        method: 'POST',
        pattern: '/pix/key',
        handler: () => ({
            provider: 'avenia',
            holderName: 'DEMO RECIPIENT',
            holderTaxIdMasked: '***.456.789-**',
            bankName: 'Demo Bank',
            ispb: '00000000',
            ownAccount: true,
            blocked: false,
        }),
    },
    { method: 'POST', pattern: '/pix/withdraw/preview', handler: () => demoPixWithdrawDisplay() },
    {
        method: 'POST',
        pattern: '/pix/withdraw',
        handler: () => ({
            provider: 'avenia',
            intentId: 'demo-pix-withdraw',
            display: demoPixWithdrawDisplay(),
            sign: {
                kind: 'deposit-with-id',
                contractAddress: DEMO_ADDRESS,
                tokenAddress: PEANUT_WALLET_TOKEN,
                payAmount: '20.020325',
                payAmountUnits: '20020325',
                commitmentId: '6aeb17ea29f84d1e9b0c3a5d7e2f1c08',
                quoteExpiresAt: soon(),
                ticketExpiresAt: new Date(Date.now() + 600_000).toISOString(),
            },
        }),
    },
    { method: 'POST', pattern: '/pix/withdraw/:intentId/funded', handler: () => ({ status: 'PROCESSING' }) },
    // a send's own read: paid, no QR reward issued (the reward fixtures answer one)
    {
        method: 'GET',
        pattern: '/pix/withdraw/:intentId',
        handler: ({ params }) => ({
            provider: 'avenia',
            intentId: params.intentId,
            state: 'paid',
            status: 'COMPLETED',
            amountBrl: '100.00',
            holderName: 'Bruno Lima',
            ownAccount: false,
            selfPay: false,
            perk: null,
        }),
    },
    // a merchant Pix code on the neutral pay routes (API-CONTRACT-M4)
    {
        method: 'POST',
        pattern: '/pix/pay/preview',
        handler: ({ options }) => demoPixPayReview(parseBody(options) as { brCode?: string; amountBrl?: string }),
    },
    {
        method: 'POST',
        pattern: '/pix/pay',
        handler: ({ options }) => {
            const display = demoPixPayReview(parseBody(options) as { brCode?: string; amountBrl?: string })
            if (display instanceof Response) return display
            return {
                provider: 'avenia',
                intentId: 'demo-pix-pay',
                display,
                sign: {
                    kind: 'deposit-with-id',
                    contractAddress: DEMO_ADDRESS,
                    tokenAddress: PEANUT_WALLET_TOKEN,
                    payAmount: display.withdrawUsd,
                    payAmountUnits: String(Math.round(Number(display.withdrawUsd) * 1e6)),
                    commitmentId: '6aeb17ea29f84d1e9b0c3a5d7e2f1c08',
                    quoteExpiresAt: soon(),
                    ticketExpiresAt: new Date(Date.now() + 600_000).toISOString(),
                },
            }
        },
    },
    { method: 'POST', pattern: '/pix/pay/:intentId/funded', handler: () => ({ status: 'PROCESSING' }) },
    {
        method: 'GET',
        pattern: '/pix/pay/:intentId',
        handler: ({ params }) => ({
            provider: 'avenia',
            intentId: params.intentId,
            state: 'paid',
            status: 'COMPLETED',
            amountBrl: '42.50',
            merchantName: 'PADARIA PAO DOURADO LTDA',
            selfPay: false,
            perk: null,
        }),
    },

    // points / perks / rewards
    { method: 'GET', pattern: '/rewards', handler: () => REWARDS_SCREEN_DEFAULT },
    {
        method: 'GET',
        pattern: '/points',
        handler: () => ({
            userId: 'demo-user',
            directPoints: 120,
            transitivePoints: 30,
            totalPoints: 150,
            currentTier: 2,
            nextTierThreshold: 300,
            pointsToNextTier: 150,
        }),
    },
    { method: 'POST', pattern: '/points/calculate', handler: () => ({ estimatedPoints: 10 }) },
    {
        method: 'GET',
        pattern: '/points/cash-status',
        handler: () => ({
            hasCashbackLeft: false,
            lifetimeEarned: 0,
            lifetimeBreakdown: { cashback: 0, inviterRewards: 0, withdrawPerks: 0, depositPerks: 0, other: 0 },
            rewards: { pendingUsd: 0, lifetimeEarnedUsd: 0 },
        }),
    },
    { method: 'GET', pattern: '/perks/pending', handler: () => ({ success: true, perks: [] }) },
    {
        method: 'POST',
        pattern: '/perks/claim',
        handler: () => ({ success: true, perk: { sponsored: false, amountSponsored: 0, discountPercentage: 0 } }),
    },

    // invites / badges
    { method: 'POST', pattern: '/invites/validate', handler: () => ({ success: true, username: 'demo' }) },
    { method: 'POST', pattern: '/invites/accept', handler: () => ({ success: true }) },
    { method: 'GET', pattern: '/invites/waitlist-position', handler: () => ({ position: null }) },
    // graph endpoints return an OBJECT ({nodes,edges,...}); InvitesGraph derefs
    // .nodes.length, so an array/empty value would crash the rewards screen.
    { method: 'GET', pattern: '/invites/user-graph', handler: () => EMPTY_GRAPH },
    { method: 'GET', pattern: '/invites/graph', handler: () => EMPTY_GRAPH },
    {
        method: 'GET',
        pattern: '/invites/graph/external',
        handler: () => ({ nodes: [], stats: { total: 0, byType: { WALLET: 0, BANK: 0, MERCHANT: 0 } } }),
    },
    {
        method: 'GET',
        pattern: '/points/invites',
        handler: () => ({
            invitees: [],
            summary: {
                totalInvites: 0,
                verifiedInvites: 0,
                pendingInvites: 0,
                totalDirectPoints: 0,
                totalContributedPoints: 0,
                multiplier: 1,
                totalLifetimeEarnedUsd: 0,
            },
        }),
    },
    { method: 'GET', pattern: '/badge/catalog', handler: () => ({ badges: DEMO_BADGE_CATALOG }) },

    // notifications (support unread badge + mark-read only; the list page is gone)
    { method: 'GET', pattern: '/notifications/unread-count', handler: () => ({ count: 0 }) },
    { method: 'POST', pattern: '/notifications/mark-read', handler: () => ({}) },
    { method: 'GET', pattern: '/notifications/preferences', handler: () => demoNotificationPreferences },
    {
        method: 'PUT',
        pattern: '/notifications/preferences',
        handler: ({ options }) => {
            const { push, marketingPush, emailUpdates, pushPermission } = parseBody(
                options
            ) as Partial<NotificationPreferences>
            demoNotificationPreferences = {
                ...demoNotificationPreferences,
                ...(push !== undefined && { push }),
                ...(marketingPush !== undefined && { marketingPush }),
                ...(emailUpdates !== undefined && { emailUpdates }),
                ...(pushPermission !== undefined && { pushPermission }),
            }
            return demoNotificationPreferences
        },
    },

    // card
    {
        method: 'GET',
        pattern: '/card',
        handler: () => ({ isEligible: true, geoProhibited: false }),
    },
    // useRainCardOverview polls this for every logged-in user; the fallback {}
    // has no `status`/`cards` and crashes consumers that deref them
    // (PEANUT-UI-RM6). hasApplication:false also stops polling in demo.
    {
        method: 'GET',
        pattern: '/rain/cards',
        handler: () =>
            demoCardApplied
                ? { status: { hasApplication: true, railStatus: 'PENDING' }, balance: null, cards: [] }
                : { status: { hasApplication: false }, balance: null, cards: [] },
    },
    // Managed card funding state, read by the Home prompt for any ACTIVE card.
    // The demo card's permission is ready, so no consent modal covers the
    // screens that show a card; a fixture overrides `management` (and the
    // rest) to show the prompt. Fake spender and signer: nothing is signed here.
    {
        method: 'GET',
        pattern: '/rain/cards/funding',
        handler: (): RainCardFunding => ({
            chainId: CHAIN_ID,
            tokenAddress: PEANUT_WALLET_TOKEN,
            spenderAddress: '0x0000000000000000000000000000000000000001',
            walletAddress: DEMO_ADDRESS,
            allowance: '150000000',
            sessionKeyAddress: '0x0000000000000000000000000000000000000002',
            permission: {
                scopeVersion: 2,
                ceiling: '300000000',
                termsVersion: 'rtf-2026-09-29',
                authorizationText: 'I authorize transfers according to the Real-Time Funding Terms.',
            },
            management: { status: 'ready', reason: null, migration: null, stop: null },
        }),
    },
    // The server's funding decision. The demo card is already on managed
    // funding (its permission above is ready); a fixture overrides it to show
    // the existing-permission or not-yet-accepted paths.
    {
        method: 'GET',
        pattern: '/rain/cards/funding/access',
        handler: (): RainFundingAccess => ({ fundingMode: 'managed', enrollmentAllowed: true }),
    },
    // per-card limits read — without this the card-limit fixture (and any
    // demo/capture render of /card/limit) 404s into the error state.
    {
        method: 'GET',
        pattern: '/rain/cards/:cardId/limits',
        handler: () => ({ limits: [{ amount: 50000, frequency: 'perAuthorization' }] }),
    },
    // Demo apply mirrors the real two-step contract: first call asks for
    // terms, the accepting call submits and the overview flips to PENDING —
    // without this, Get your card fell through to the {} fallback and the
    // entry screen never advanced.
    {
        method: 'POST',
        pattern: '/rain/cards',
        handler: ({ options }) => {
            const body = parseBody(options)
            if (body.termsAccepted === true) {
                demoCardApplied = true
                return { status: 'pending' }
            }
            return { status: 'terms-required', isUsResident: false, termsVersion: 'demo' }
        },
    },

    // rhino (crypto deposit / cross-chain) — return a believable deposit address
    // (the demo wallet) so the "add money → crypto → choose network" screen renders
    // its QR instead of crashing on an undefined address.
    { method: 'POST', pattern: '/rhino/deposit', handler: () => demoDepositAddress() },
    { method: 'POST', pattern: '/rhino/request-fulfilment', handler: () => demoDepositAddress() },
    { method: 'GET', pattern: '/rhino/status/:depositAddress', handler: () => ({ status: 'pending' }) },
    { method: 'POST', pattern: '/rhino/reset-status/:depositAddress', handler: () => ({ status: 'pending' }) },

    // misc
    // ENS resolves to the demo wallet so address/ENS sends complete in demo.
    { method: 'GET', pattern: '/ens/:name', handler: () => ({ address: DEMO_ADDRESS }) },
    { method: 'POST', pattern: '/is-valid-bic', handler: () => ({ isValid: true }) },
    { method: 'POST', pattern: '/validate-bank-account-number', handler: () => ({ valid: true }) },
]

const compiled = ROUTES.map((r) => {
    const names: string[] = []
    const regex = new RegExp(
        '^' +
            r.pattern
                .split('/')
                .map((seg) => {
                    if (seg.startsWith(':')) {
                        names.push(seg.slice(1))
                        return '([^/]+)'
                    }
                    return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                })
                .join('/') +
            '$'
    )
    return { ...r, regex, names }
})

// Shape-aware fallback so an unmatched route never makes a consumer throw on
// undefined.map: collection-ish paths → [], everything else → {}. Note: graph /
// leaderboard endpoints are OBJECT-shaped ({nodes,...}/{leaderboard,...}) and are
// handled explicitly above, so they deliberately fall to {} here.
const LIST_HINTS = /(list|history|accounts|payments|contacts|rewards)$/i
function defaultShape(pathname: string): unknown {
    const last = pathname.split('/').filter(Boolean).pop() ?? ''
    return LIST_HINTS.test(last) ? [] : {}
}

export async function demoRespond(
    path: string,
    options?: RequestInit,
    capture?: { offline: boolean; strict?: boolean }
): Promise<Response> {
    const method = (options?.method ?? 'GET').toUpperCase()
    const pathname = path.split('?')[0].replace(/\/+$/, '') || '/'

    if (method === 'GET' && pathname === '/version') {
        return json({
            commit: '0000000',
            branch: 'synthetic',
            builtAt: null,
            migrationsHead: null,
            contracts: REQUIRED_API_CONTRACTS,
        })
    }

    // Avenia's Pix quote names the minimum of the operation in its query: R$20 to add money, R$5 to
    // withdraw or send (the owner's ruling of 15 Nov). Route handlers never see the query.
    if (method === 'GET' && pathname === '/pix/quote') {
        const operation = new URL(path, 'http://capture.invalid').searchParams.get('operation') ?? 'deposit'
        return json({
            provider: 'avenia',
            operation,
            amountBrl: '100.00',
            usdcAmount: '18.237000',
            rate: '5.442342',
            fixedFeeBrl: '0.75',
            // Avenia's rate and every fee: deposit (100 − 1.52) ÷ 5.40 = 18.237; withdraw 18.237 × 5.60 − 2.13 = 100
            ...(operation === 'withdraw'
                ? { exchangeRate: '5.600000', providerFeeBrl: '2.13' }
                : { exchangeRate: '5.400000', providerFeeBrl: '1.52' }),
            minAmountBrl: operation === 'withdraw' ? '5' : '20',
        })
    }

    // The withdraw quote depends on its query, which route handlers never see:
    // answer it here at a synthetic 1:1 rate, so the USDC equals the bank amount,
    // whichever side was typed.
    if (method === 'GET' && pathname === '/bridge/offramp/quote') {
        const query = new URL(path, 'http://capture.invalid').searchParams
        const amount = query.get('destinationAmount') ?? query.get('sourceAmount') ?? undefined
        return json({
            destinationCurrency: query.get('destinationCurrency') ?? 'eur',
            rate: '1',
            updatedAt: CREATED_AT,
            ...(amount ? { destinationAmount: amount, sourceAmount: amount } : {}),
        })
    }

    // So does the USD fee table (the default `{}` is none, PEANUT-UI-V2F): free ACH, and a wire's $20 on top
    // of a sum for the bank or out of a total.
    if (method === 'GET' && pathname === '/bridge/offramp/rail-fees') {
        const query = new URL(path, 'http://capture.invalid').searchParams
        const [bankReceives, total] = [query.get('bankReceives'), query.get('amountUsd')]
        const rail = (name: UsdPayoutRailFees['rails'][number]['rail'], feeUsd: number) => {
            const bank = bankReceives ? Number(bankReceives) : Math.max(0, Number(total) - feeUsd)
            return {
                rail: name,
                feeUsd: feeUsd.toFixed(2),
                railFeeUsd: feeUsd.toFixed(2),
                smallPayoutFeeUsd: '0.00',
                minimumUsd: (1 + feeUsd).toFixed(2),
                ...((bankReceives || total) && {
                    bankReceivesUsd: bank.toFixed(2),
                    totalUsd: (bank + feeUsd).toFixed(2),
                }),
            }
        }
        return json({
            currency: 'USD',
            minimumAfterFeeUsd: '1.00',
            rails: [rail('ach', 0), rail('ach_same_day', 0), rail('wire', 20)],
        } satisfies UsdPayoutRailFees)
    }

    if (method === 'GET' && pathname === '/config/residence-restrictions') return json(DEMO_RESIDENCE_RESTRICTIONS)

    // What a residence can unlock depends on the residence in the query.
    if (method === 'GET' && pathname === '/config/kyc-intents') {
        const query = new URL(path, 'http://capture.invalid').searchParams
        const [residence, idCountry] = [query.get('residence'), query.get('idCountry')].map((code) =>
            code?.trim().toUpperCase()
        )
        if (!residence || ![residence, idCountry].every((code) => code === undefined || /^[A-Z]{2}$/.test(code)))
            return json({ error: `Unknown country code: ${residence ?? ''}` }, 400)
        return json({
            residence,
            ...(idCountry ? { idCountry } : {}),
            intents: demoKycIntents(residence, idCountry, capture?.offline === true),
        })
    }

    // Historical screen captures use these offline contract answers; a fixture may override any of them.
    if (capture?.strict) {
        const key = `${method} ${pathname}`
        if (key === 'GET /notifications') return json({ items: [], nextCursor: null })
        if (key === 'POST /invites/validate')
            return json({ success: true, attributionResolved: true, onboardingResolved: true, username: 'demo' })
        if (key === 'GET /qr/synthetic-invalid') return json({ claimed: false, available: false })
        if (key === 'GET /qr/synthetic-success')
            return json({ claimed: true, available: false, claimedAt: '2026-09-01T12:00:00Z' })
        if (key === 'GET /bridge/onramp/quote') {
            const query = new URL(path, 'http://capture.invalid').searchParams
            const from = query.get('accountType')?.includes('iban') ? 'EUR' : 'USD'
            return json({
                from,
                to: 'USD',
                grossRate: '1',
                netRate: '1',
                peanutFee: '0.0000',
                updatedAt: '2026-09-01T12:00:00Z',
                ...(query.has('sourceAmount') ? { netAmount: query.get('sourceAmount') } : {}),
            })
        }
    }

    // Capture mode never calls live rates or support sessions.
    if (capture?.offline && method === 'GET') {
        if (pathname === '/tokens/price') {
            const query = new URL(path, 'http://capture.invalid').searchParams
            return json({
                chainId: query.get('chainId') ?? CHAIN_ID,
                address: query.get('address') ?? PEANUT_WALLET_TOKEN,
                name: 'Synthetic USD Coin',
                symbol: 'USDC',
                price: 1,
            })
        }
        if (pathname === '/users/consent/status') return json({ documents: [], needsReConsent: false })
        if (pathname === '/user/crisp-token')
            return json({ userId: 'demo-user', crispTokenId: 'synthetic-screen-session' })
    }

    // Live-rate passthrough to the real backend (best-effort).
    let passthroughFailed = false
    if (!capture?.offline && method === 'GET' && PASSTHROUGH_GET.has(pathname)) {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), PASSTHROUGH_TIMEOUT_MS)
        try {
            const res = await fetch(`${PEANUT_API_URL}${path}`, {
                headers: { accept: 'application/json' },
                signal: controller.signal,
            })
            if (res.ok) return res
            // a 404 is a definitive answer ("not known"), not a passthrough
            // failure — forward it so fetchTokenPrice's 404→undefined contract
            // holds in demo mode. 5xx/timeouts still fall through to the canned
            // handlers (the fx trio's designed best-effort degradation).
            if (res.status === 404) return res
        } catch {
            // fall through to the canned handler below (the FX trio has one)
        } finally {
            clearTimeout(timeout)
        }
        passthroughFailed = true
    }

    for (const route of compiled) {
        if (route.method !== method) continue
        const m = route.regex.exec(pathname)
        if (!m) continue
        const params: Record<string, string> = {}
        route.names.forEach((name, i) => {
            params[name] = decodeURIComponent(m[i + 1])
        })
        const result = route.handler({ params, options })
        return result instanceof Response ? result : json(result)
    }

    // A failed passthrough with no canned fallback (e.g. /tokens/*) must NOT
    // degrade to the 200 defaultShape below — callers would parse {} as success
    // and crash on missing fields (the recover-funds balances TypeError).
    // Surface a real failure so their error paths run instead.
    if (passthroughFailed) {
        return json({ error: 'demo passthrough unavailable' }, 503)
    }

    if (process.env.NODE_ENV !== 'production') {
        console.debug('[demo-api] unmocked', method, pathname)
    }
    if (capture?.strict) throw new Error(`Unmapped capture API: ${method} ${pathname}`)
    return json(defaultShape(pathname))
}
