'use client'

import type { ReactNode } from 'react'
import { useBankRegionRefusal } from '@/features/card/useBankRegionRefusal'
import type { StatusWord } from '@/features/kyc-features/report'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import type { DrawerBankPlan } from './addMoneyDrawerPlan'

export type BankMethodState = {
    /** false when the residence rules bank out: the row sorts last */
    offered: boolean
    /** the plan, or for "not offered" the residence rule, is not known yet */
    unknown: boolean
    /** the user cannot use bank now: the row is disabled and opens nothing */
    blocked: boolean
    /** resolved status word once known; null when bank is ready */
    word?: StatusWord | null
    badge: ReactNode
}

/**
 * The bank row's state, the same on the card step and in the drawer's choice. The badge names the
 * block. Kush (2026-11-26): a bank the user cannot use now (under review, setting up, or ruled out by
 * the residence) is a disabled row with its badge and no drawer, sorted last when it is not offered.
 * This departs from design.md "rows the user cannot act on" (such a row stays tappable and its tap
 * says why), by his decision. Not verified, and a step left, stay tappable: the user can act on them.
 * Until the plan, and for "not offered" the residence rule, is known, the row waits disabled with no
 * badge: a drawer opened on a guess could not be right.
 */
export function useBankMethodState(plan: DrawerBankPlan): BankMethodState {
    const region = useBankRegionRefusal()
    const offered = !(plan.kind === 'not-offered' && region.refused)
    const unknown = plan.kind === 'loading' || (plan.kind === 'not-offered' && !region.known)
    const blocked = unknown || !offered || plan.kind === 'under-review' || plan.kind === 'setting-up'
    const word = unknown ? undefined : offered ? bankPlanWord(plan) : 'not_available'
    const badge = unknown ? undefined : <StatusPill word={word ?? null} />
    return { offered, unknown, blocked, word, badge }
}

/**
 * The status word of a bank plan the residence does not rule out. The plan is read from the capability
 * gates, not from a feature report entry, so it takes the words of `statusWord` here: the ID check
 * first is Not set up, a step left is Action needed. Ready rows need no pill.
 */
function bankPlanWord(plan: DrawerBankPlan): StatusWord | null {
    switch (plan.kind) {
        case 'not-verified':
            return 'not_set_up'
        case 'under-review':
            return 'under_review'
        case 'setting-up':
            return 'getting_ready'
        case 'finish-setup':
        case 'not-offered':
            return 'action_needed'
        default:
            return null
    }
}
