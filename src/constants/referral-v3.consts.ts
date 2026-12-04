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

// stand-in for the backend stop switch until the rewards api exposes it; true hides every offer line
export const REFERRAL_V3_OFFER_STOPPED = false

// guess, konrad q4: ios copy shows points, not dollars
export const REFERRAL_V3_IOS_SHOWS_MONEY = false

// guess, konrad q6: when the new rewards screen goes live (money-on)
// off until the rewards api answers; the fixture path renders the new rewards screen regardless
export const REFERRAL_V3_REWARDS_SCREEN = false

// the one in-app invite prompt (TASK-25382) opens after the user's first reward of this reason:
// the invited friend's own $10, not an inviter reward (guess, not in konrad's questions)
export const REFERRAL_V3_INVITE_PROMPT_REASON: RewardReason = RewardReason.REFERRAL_FRIEND
// a reward in these states does not open it; every other state does (guess, not in konrad's questions).
// IN_REVIEW is frozen by the fake-account review, and messaging never promises a reward (decisions.md
// "Fake accounts"), so a suspected farm is not thanked for it; once released the reward opens the prompt
export const REFERRAL_V3_INVITE_PROMPT_SKIP_STATES: readonly RewardDisplayState[] = [
    RewardDisplayState.FORFEITED,
    RewardDisplayState.IN_REVIEW,
]
// shown once: sharing or closing it is final and "not now" closes it too; that rule is the attention
// catalogue row "referral-invite" (no snoozeDays, no expiryDays), so it is not a value here
// (guess, not in konrad's questions)
