import { RewardDisplayState, RewardReason } from '@/constants/api-enums.generated'

// referral v3 values that wait on konrad's answers live only here.
// questions: mono projects/referral-v3, notion page "Referral v3: questions for Konrad".

// guess, konrad q6: season 1 starts 30 nov 2026; the friend's offer ends 7 jan 2027
export const REFERRAL_V3_SEASON_START = '2026-11-30'
export const REFERRAL_V3_OFFER_END = '2027-01-07'

// decided 20 nov: friend gets $10 back after $100 card or qr spend; inviter gets $20 at that step
export const REFERRAL_V3_FRIEND_REWARD_USD = 10
export const REFERRAL_V3_FRIEND_SPEND_USD = 100
export const REFERRAL_V3_INVITER_FIRST_STEP_USD = 20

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

// stand-in for the backend stop switch until the rewards api exposes it; true hides every offer line.
// true until money is on (D8): the offer must not reach users while no Reward can be paid
export const REFERRAL_V3_OFFER_STOPPED = true

// guess, konrad q4: ios copy shows points, not dollars
export const REFERRAL_V3_IOS_SHOWS_MONEY = false

// guess, konrad q6: when the new rewards screen goes live (money-on)
// off until the rewards api answers; the fixture path renders the new rewards screen regardless
export const REFERRAL_V3_REWARDS_SCREEN = false

// the one in-app invite prompt (TASK-25382) opens after the user's first reward of this reason:
// the invited friend's own $10, not an inviter reward (guess, not in konrad's questions)
export const REFERRAL_V3_INVITE_PROMPT_REASON: RewardReason = RewardReason.REFERRAL_FRIEND
// only a reward in these states opens it (guess, not in konrad's questions). each is reachable only
// after the fake-account screen passed, so a suspected farm is never thanked (decisions.md "Fake
// accounts"). LOCKED stays out: GET /rewards carries no screened_at, so a LOCKED reward may be unscreened
export const REFERRAL_V3_INVITE_PROMPT_STATES: readonly RewardDisplayState[] = [
    RewardDisplayState.AVAILABLE,
    RewardDisplayState.EXPIRING,
    RewardDisplayState.SPENT,
    RewardDisplayState.EXPIRED,
]
// shown once: sharing or closing it is final and "not now" closes it too; that rule is the attention
// catalogue row "referral-invite" (no snoozeDays, no expiryDays), so it is not a value here
// (guess, not in konrad's questions)
