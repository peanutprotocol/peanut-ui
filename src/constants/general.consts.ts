import { mainnet, arbitrum, arbitrumSepolia, polygon, optimism, base, bsc, scroll, linea } from 'viem/chains'

/**
 * Public RPCs only. This file ships to every browser and the repo is public, so a
 * provider key here is open to anyone: strangers used the Chainstack one until
 * the account was paused (2026-12-23, TASK-25793). A keyed URL fails CI
 * (scripts/__tests__/no-keyed-rpc-urls.test.js); calls that need a key go through the API.
 *
 * Two or more per chain, because `fallback` needs a second one to move to. Each
 * answered with CORS for https://peanut.me on 2026-12-23. Known not to work from a
 * browser: rpc.ankr.com (needs a key), polygon-rpc.com (401), eth.merkle.io (rate limit).
 * A new host also goes into `chainRpcHosts` in next.config.js.
 */
export const rpcUrls: Record<number, string[]> = {
    [mainnet.id]: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
    [arbitrum.id]: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum.publicnode.com'],
    [arbitrumSepolia.id]: [
        'https://arbitrum-sepolia.publicnode.com',
        'https://arbitrum-sepolia.drpc.org',
        'https://sepolia-rollup.arbitrum.io/rpc', // often answers 503
    ],
    [polygon.id]: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org'],
    [optimism.id]: ['https://mainnet.optimism.io', 'https://optimism-rpc.publicnode.com'],
    [base.id]: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'],
    [bsc.id]: ['https://bsc-dataseed.bnbchain.org', 'https://bsc.publicnode.com'],
    [scroll.id]: ['https://rpc.scroll.io', 'https://scroll.drpc.org'],
    // recover funds reads Linea balances (TASK-23850)
    [linea.id]: ['https://rpc.linea.build', 'https://linea-rpc.publicnode.com'],
}

export const PEANUT_API_URL = (
    process.env.PEANUT_API_URL ||
    process.env.NEXT_PUBLIC_PEANUT_API_URL ||
    'https://api.peanut.me'
).replace(/\/$/, '') // remove any accidental trailing slash

export const PEANUT_API_KEY = process.env.PEANUT_API_KEY!

export const IS_DEV = process.env.NODE_ENV === 'development'
export const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || 'https://peanut.me'
// URL for the frontend to call its own Next.js API routes (like /api/health/*)
export const SELF_URL = IS_DEV ? 'http://localhost:3000' : BASE_URL
// Git commit hash - injected at build time
export const GIT_COMMIT_HASH = process.env.NEXT_PUBLIC_GIT_COMMIT_HASH || 'unknown'
// Check if we're in production (not dev or using production URL)
export const IS_PRODUCTION = !IS_DEV || BASE_URL === 'https://peanut.me'

export const nativeCurrencyAddresses: string[] = [
    '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
    '0x0000000000000000000000000000000000000000',
]

export const STABLE_COINS = ['USDC', 'USDT', 'DAI', 'BUSD']

// The tokens a payment request can be paid in (TASK-23850). Only USDC and USDT
// have the deposit-address route; DAI and BUSD are stable but cannot be paid.
// STABLE_COINS stays the display rule ($ amounts).
export const REQUEST_TOKEN_SYMBOLS: readonly string[] = ['USDC', 'USDT']

export const ROUTE_NOT_FOUND_ERROR =
    'No route found for this token pair. You can try with a different token pair, or contact support.'

// Perk claim UI constants
export const PERK_HOLD_DURATION_MS = 1500 // 1.5 seconds hold duration for claiming perks

export const ENS_NAME_REGEX = /^(?:[-a-zA-Z0-9]+\.)+[-a-zA-Z0-9]+$/

// Mirrors the backend username minimum (USERNAME_REGEX = /^[a-z][a-z0-9]{3,11}$/).
export const USERNAME_MIN_LENGTH = 4

export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=me.peanut.wallet'

// User-interview campaign (temporary): one shared cal.com event for the
// flag-gated team-call card on home. Delete together with the
// `user-interviews-invite` PostHog flag when the campaign ends.
export const USER_INTERVIEW_CAL_URL = 'https://cal.com/abalinda+hugo0/dynamic?user=abalinda%2Bhugo0&duration=15'
