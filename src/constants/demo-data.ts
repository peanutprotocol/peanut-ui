// Static balance + history overlaid in demo mode (utils/demo.ts).

import { parseUnits, type Address } from 'viem'
import {
    PEANUT_WALLET_CHAIN,
    PEANUT_WALLET_TOKEN,
    PEANUT_WALLET_TOKEN_DECIMALS,
    PEANUT_WALLET_TOKEN_SYMBOL,
} from '@/constants/zerodev.consts'
import { PEANUT_API_URL } from '@/constants/general.consts'
// Type-only: importing the enum values would cause a runtime import cycle.
import type { HistoryEntry } from '@/utils/history.utils'
import type { AccountType, Contact, IUserProfile, UserLimitsResponse } from '@/interfaces/interfaces'
import type { CapabilityRoute, UserCapabilities, IdentityVerification } from '@/types/capabilities'

/** Demo smart-account balance in token base units (USDC, 6 decimals). */
export const DEMO_BALANCE_UNITS = parseUnits('1250.75', PEANUT_WALLET_TOKEN_DECIMALS)

const CHAIN_ID = PEANUT_WALLET_CHAIN.id.toString()

// Synthetic kernel address for demo mode, pinned to DEMO_USER's PEANUT_WALLET account so useWallet's address-match passes.
export const DEMO_ADDRESS = '0xdec0debad1dec0debad1dec0debad1dec0debad1' as Address

/** A dynamic Pix code with Avenia's payee name, as its deposit tickets carry. Synthetic URL, valid CRC. */
export const DEMO_PIX_BR_CODE =
    '00020126680014br.gov.bcb.pix2546pix.example.com/qr/v2/cobv/demo-avenia-deposit5204000053039865802BR5925AVENIA SOCIEDADE PRESTADO6009SAO PAULO62070503***63044D3A'

const account = (username: string, fullName: string) => ({
    identifier: username,
    type: 'PEANUT_WALLET',
    isUser: true,
    username,
    fullName,
})

const SELF = account('demo', 'Demo User')

const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000)

export const DEMO_HISTORY_ENTRIES: HistoryEntry[] = [
    {
        uuid: 'demo-tx-1',
        type: 'TRANSACTION_INTENT',
        timestamp: daysAgo(0),
        amount: '45.00',
        chainId: CHAIN_ID,
        tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
        tokenAddress: PEANUT_WALLET_TOKEN,
        status: 'COMPLETED',
        userRole: 'RECIPIENT',
        senderAccount: account('alice', 'Alice Nguyen'),
        recipientAccount: SELF,
        extraData: { kind: 'DIRECT_TRANSFER', usdAmount: '45.00' },
        memo: 'Lunch split',
    },
    {
        uuid: 'demo-tx-2',
        type: 'TRANSACTION_INTENT',
        timestamp: daysAgo(1),
        amount: '120.00',
        chainId: CHAIN_ID,
        tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
        tokenAddress: PEANUT_WALLET_TOKEN,
        status: 'COMPLETED',
        userRole: 'SENDER',
        senderAccount: SELF,
        recipientAccount: account('bob', 'Bob Carter'),
        extraData: { kind: 'DIRECT_TRANSFER', usdAmount: '120.00' },
        memo: 'Rent share',
    },
    {
        uuid: 'demo-tx-3',
        type: 'TRANSACTION_INTENT',
        timestamp: daysAgo(3),
        amount: '8.50',
        chainId: CHAIN_ID,
        tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
        tokenAddress: PEANUT_WALLET_TOKEN,
        status: 'COMPLETED',
        userRole: 'SENDER',
        senderAccount: SELF,
        recipientAccount: account('carol', 'Carol Diaz'),
        extraData: { kind: 'DIRECT_TRANSFER', usdAmount: '8.50' },
        memo: 'Coffee',
    },
    {
        uuid: 'demo-tx-4',
        type: 'TRANSACTION_INTENT',
        timestamp: daysAgo(6),
        amount: '300.00',
        chainId: CHAIN_ID,
        tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
        tokenAddress: PEANUT_WALLET_TOKEN,
        status: 'COMPLETED',
        userRole: 'RECIPIENT',
        senderAccount: account('dave', 'Dave Patel'),
        recipientAccount: SELF,
        extraData: { kind: 'DIRECT_TRANSFER', usdAmount: '300.00' },
        memo: 'Invoice #1042',
    },
]

// Synthetic backend-free user for demo mode; satisfies the route guards (hasAppAccess + a PEANUT_WALLET account pinned to DEMO_ADDRESS).
const DEMO_CREATED_AT = '2026-01-01T00:00:00.000Z'

// Verified identity + enabled rails so KYC walls and regional on/off-ramps are
// unlocked for the walkthrough. All simulated: demo has no JWT and UserOps are
// hard-stopped, so "enabled" rails can't move real money.
// The demo user lives in Brazil: the API's router names Avenia for both Pix operations, so
// /add-money/pix and /withdraw/pix open the Avenia screens the demo API answers. No provider
// serves Pix payments for a resident of Brazil yet, so the pay route refuses.
const DEMO_PIX_ROUTES: CapabilityRoute[] = [
    ...(['deposit', 'withdraw'] as const).map(
        (operation): CapabilityRoute => ({
            operation,
            method: 'PIX_BR',
            provider: 'avenia',
            state: 'ready',
            // a deposit's minimum is R$20; a withdrawal or send's is R$5 (the owner's ruling of 15 Nov)
            limits: { minAmount: operation === 'deposit' ? '20' : '5', currency: 'BRL' },
            candidates: [{ provider: 'avenia', state: 'ready' }],
        })
    ),
    {
        operation: 'pay',
        method: 'PIX_BR',
        provider: null,
        state: 'refused',
        reason: { code: 'residence_not_served', userMessage: 'Pix payments are not available where you live yet.' },
        candidates: [],
    },
]

const DEMO_CAPABILITIES: UserCapabilities = {
    rails: [
        {
            id: 'bridge.ach_us',
            provider: 'bridge',
            method: 'ACH_US',
            channel: 'bank',
            country: 'US',
            currency: 'USD',
            status: 'enabled',
        },
        {
            id: 'manteca.pix_br',
            provider: 'manteca',
            method: 'PIX_BR',
            channel: 'bank',
            country: 'BR',
            currency: 'BRL',
            status: 'enabled',
        },
        {
            id: 'manteca.bank_transfer_ar',
            provider: 'manteca',
            method: 'BANK_TRANSFER_AR',
            channel: 'bank',
            country: 'AR',
            currency: 'ARS',
            status: 'enabled',
        },
    ],
    nextActions: [],
    restrictions: [],
    routes: DEMO_PIX_ROUTES,
    // The API's report for these rails, written out: the app never computes one (a test keeps them equal).
    features: {
        qr: { state: 'on' },
        local: { state: 'on', accounts: { BRL: { state: 'on' }, ARS: { state: 'on' } } },
        bank: {
            state: 'on',
            accounts: {
                USD: { state: 'on' },
                EUR: { state: 'ready', action: 'enroll' },
                GBP: { state: 'ready', action: 'enroll' },
                MXN: { state: 'ready', action: 'enroll' },
            },
        },
        card: { state: 'ready', action: 'enroll' },
    },
}

const DEMO_IDENTITY_VERIFICATION: IdentityVerification = {
    status: 'verified',
    submittedAt: DEMO_CREATED_AT,
    reviewedAt: DEMO_CREATED_AT,
}

export const DEMO_USER: IUserProfile = {
    streak: 0,
    pwQueue: { totalUsers: 0, userPosition: null },
    totalPoints: 0,
    contacts: [],
    rails: [],
    depositAccounts: { enabled: true },
    invitesSent: [],
    showEarlyUserModal: false,
    invitedBy: null,
    residence: {
        verified: null,
        declared: { country: 'BR', status: 'UNVERIFIED', updatedAt: null, secondCountry: null },
        secondaryDeclaredCountry: null,
    },
    capabilities: DEMO_CAPABILITIES,
    identityVerification: DEMO_IDENTITY_VERIFICATION,
    accounts: [
        {
            id: 'demo-account',
            userId: 'demo-user',
            bridgeAccountId: '',
            type: 'peanut-wallet' as AccountType,
            identifier: DEMO_ADDRESS,
            details: {
                bankName: null,
                accountOwnerName: 'Demo User',
                countryCode: '',
                countryName: '',
            },
            createdAt: DEMO_CREATED_AT,
            updatedAt: DEMO_CREATED_AT,
            chainId: CHAIN_ID,
        },
    ],
    user: {
        userId: 'demo-user',
        email: 'demo@peanut.me',
        profile_picture: null,
        username: 'demo',
        bridgeCustomerId: null,
        fullName: 'Demo User',
        telegram: null,
        hasAppAccess: true,
        showFullName: false,
        createdAt: DEMO_CREATED_AT,
        accounts: [],
        // badge copy and art urls come from the api catalog
        badges: [
            {
                code: 'BETA_TESTER',
                name: 'Beta Tester',
                description: 'You were in the lab with us early enough to be part of the experiment.',
                iconUrl: `${PEANUT_API_URL}/badges/art/beta_tester.09487e5b3f85.svg`,
                color: null,
                earnedAt: DEMO_CREATED_AT,
            },
            {
                code: 'OG_2025_10_12',
                name: 'OG',
                description: 'You were here before it was cool.',
                iconUrl: `${PEANUT_API_URL}/badges/art/og_v1.83d7265fb5b5.svg`,
                color: null,
                earnedAt: DEMO_CREATED_AT,
            },
            {
                code: 'PRODUCT_HUNT',
                name: 'Product Hunt',
                description: 'You upvoted Peanut on Product Hunt before it was cool.',
                iconUrl: `${PEANUT_API_URL}/badges/art/product_hunt.886a42718528.svg`,
                color: null,
                earnedAt: DEMO_CREATED_AT,
            },
        ],
    },
}

// Demo counterparties — the same people who appear in DEMO_HISTORY_ENTRIES, so
// Send → Contacts is populated with familiar names.
const demoContact = (
    username: string,
    fullName: string,
    relationshipTypes: Contact['relationshipTypes'],
    transactionCount: number
): Contact => ({
    userId: `demo-${username}`,
    username,
    fullName,
    isVerified: true,
    showFullName: true,
    relationshipTypes,
    firstInteractionDate: DEMO_CREATED_AT,
    lastInteractionDate: DEMO_CREATED_AT,
    transactionCount,
})

export const DEMO_CONTACTS: Contact[] = [
    demoContact('alice', 'Alice Nguyen', ['received_money'], 1),
    demoContact('bob', 'Bob Carter', ['sent_money'], 1),
    demoContact('carol', 'Carol Diaz', ['sent_money'], 1),
    demoContact('dave', 'Dave Patel', ['received_money'], 1),
]

// Realistic fiat limits so the add-money / withdraw screens show believable caps.
export const DEMO_LIMITS: UserLimitsResponse = {
    bridge: {
        onRampPerTransaction: '10000',
        offRampPerTransaction: '10000',
        asset: 'USD',
    },
    manteca: [
        {
            exchangeCountry: 'BRA',
            type: 'EXCHANGE',
            asset: 'BRL',
            yearlyLimit: '120000',
            availableYearlyLimit: '118500',
            monthlyLimit: '10000',
            availableMonthlyLimit: '9500',
        },
        {
            exchangeCountry: 'ARG',
            type: 'EXCHANGE',
            asset: 'ARS',
            yearlyLimit: '12000000',
            availableYearlyLimit: '11800000',
            monthlyLimit: '1000000',
            availableMonthlyLimit: '950000',
        },
    ],
    unavailable: [],
}
