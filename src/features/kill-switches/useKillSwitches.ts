'use client'

import { useSyncExternalStore } from 'react'
import { DEFAULT_KILL_SWITCHES } from './kill-switches.consts'
import {
    getKillSwitches,
    hasKillSwitchesAnswered,
    isReferralOfferLive,
    subscribeKillSwitches,
} from './kill-switches-store'
import type { KillSwitches } from './kill-switches.types'

// the server render has no saved values, so hydration starts from the defaults
const getServerKillSwitches = () => DEFAULT_KILL_SWITCHES

/** Kill switches that re-render the component when new values arrive. */
export function useKillSwitches(): KillSwitches {
    return useSyncExternalStore(subscribeKillSwitches, getKillSwitches, getServerKillSwitches)
}

/** Distinguish an unanswered request from a switch that is off for this session. */
export function useKillSwitchesAnswered(): boolean {
    return useSyncExternalStore(subscribeKillSwitches, hasKillSwitchesAnswered, () => false)
}

/** True only once the API answered in this app session with the referral v3 offer on. */
export function useReferralOfferLive(): boolean {
    return useSyncExternalStore(subscribeKillSwitches, isReferralOfferLive, () => false)
}
