import { RewardDisplayState } from '@/constants/api-enums.generated'

// referral v3 values that wait on konrad's answers live only here.
// questions: mono projects/referral-v3, notion page "Referral v3: questions for Konrad".

// guess, konrad q6: season 1 starts 30 nov 2026; the friend's offer ends 7 jan 2027 (UTC-3, matching
// peanut-api-ts src/rewards/referral-v3.config.ts REFERRAL_SEASON_1.signupFrom / signupBefore)
export const REFERRAL_V3_SEASON_START = '2026-11-30'
export const REFERRAL_V3_OFFER_END = '2027-01-07'
export const REFERRAL_V3_SIGNUP_FROM = '2026-11-30T00:00:00-03:00'
export const REFERRAL_V3_SIGNUP_BEFORE = '2027-01-08T00:00:00-03:00'

// the last day a friend's card and qr spend counts toward a step, in utc-3 (api REFERRAL_SEASON_1.spendBefore,
// exclusive at 7 feb 00:00; guess, konrad q6)
export const REFERRAL_V3_SPEND_LAST_DAY = '2027-02-06'

// decided 20 nov: friend gets $10 back after $100 card or qr spend; inviter gets $20 at that step
export const REFERRAL_V3_FRIEND_REWARD_USD = 10
export const REFERRAL_V3_FRIEND_SPEND_USD = 100
export const REFERRAL_V3_INVITER_FIRST_STEP_USD = 20

// the inviter's steps as the api's step sweep pays them (peanut-api-ts src/rewards/referral-v3.config.ts
// REFERRAL_STEPS): what the friend's lifetime card and qr spend reaches, and what the inviter gets there.
// the season sheet lists every step here, so a new step is one line in both repos
export const REFERRAL_V3_INVITER_STEPS: readonly { spendUsd: number; inviterRewardUsd: number }[] = [
    { spendUsd: REFERRAL_V3_FRIEND_SPEND_USD, inviterRewardUsd: REFERRAL_V3_INVITER_FIRST_STEP_USD },
    { spendUsd: 250, inviterRewardUsd: 10 },
]

// guess, konrad q5: the sharer's share text names the friend's offer only when the sharer lives in latin america.
// the friend's own surfaces (invite page, sign-up invite step) never read this: the api owns the friend's market
// (referralOfferEligible, by the friend's residence answer or ip; kush, 4 dec)
export const REFERRAL_V3_SHARER_OFFER_COUNTRIES: readonly string[] = [
    'AR',
    'BO',
    'BR',
    'CL',
    'CO',
    'CR',
    'DO',
    'EC',
    'GT',
    'HN',
    'MX',
    'NI',
    'PA',
    'PE',
    'PY',
    'SV',
    'UY',
    'VE',
]

// the "How rewards work" sheet reads these; both are still open, so the copy follows the config.
// mirrors of the api's REFERRAL_REWARD_UNLOCK_DELAY_DAYS and REWARD_EXPIRY_MONTHS (src/rewards/referral-v3.config.ts):
// konrad q1 to confirm both; decision 11 said 3 days
export const REFERRAL_V3_UNLOCK_WAIT_DAYS = 1
export const REFERRAL_V3_REWARD_LIFE_MONTHS = 3

// stand-in for the backend stop switch until the rewards api exposes it; true hides every offer line
export const REFERRAL_V3_OFFER_STOPPED = false

// guess, konrad q4: ios copy shows points, not dollars
export const REFERRAL_V3_IOS_SHOWS_MONEY = false

// the one in-app invite prompt (TASK-25382, TASK-25297) opens after a recent trigger: the invited friend's
// own $10 (REFERRAL_FRIEND), a friend's step (REFERRAL_INVITER), a deposit of at least
// REFERRAL_V3_INVITE_DEPOSIT_MIN_USD, or the user's REFERRAL_V3_INVITE_PAYMENT_NUMBER-th payment (guesses, not in konrad's questions)
export const REFERRAL_V3_INVITE_DEPOSIT_MIN_USD = 10
export const REFERRAL_V3_INVITE_PAYMENT_NUMBER = 3
// at most one prompt in this many days, across every trigger: any answer snoozes it this long, and a
// trigger older than this never opens it, so one event opens the prompt at most once
export const REFERRAL_V3_INVITE_PROMPT_COOLDOWN_DAYS = 7
// only a reward in these states is a trigger (guess, not in konrad's questions). each is reachable only
// after the fake-account screen passed, so a suspected farm is never thanked (decisions.md "Fake
// accounts"). LOCKED stays out: GET /rewards carries no screened_at, so a LOCKED reward may be unscreened
export const REFERRAL_V3_INVITE_PROMPT_STATES: readonly RewardDisplayState[] = [
    RewardDisplayState.AVAILABLE,
    RewardDisplayState.EXPIRING,
    RewardDisplayState.SPENT,
    RewardDisplayState.EXPIRED,
]
