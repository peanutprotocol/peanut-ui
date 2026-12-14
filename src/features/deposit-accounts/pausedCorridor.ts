import type { UnavailableCorridor } from './types'

/**
 * Ops paused the corridor's rail (`kill_switch.disabledRails`): nobody opens it, and the accounts held on it
 * are paused too. A leaf module: the accounts read (`reportClosures`) and the rows (`hubRows`) both ask it.
 */
export function isPausedCorridor(withheld: UnavailableCorridor | undefined): boolean {
    return withheld?.cause === 'paused'
}

/**
 * Why a paused corridor is paused, when the pause is this user's alone: our payment partner returns their
 * deposits until they answer its request for information (TASK-25643). Undefined for a rail ops paused for
 * everyone, and from an API that predates the field.
 */
export function pauseReasonOf(withheld: UnavailableCorridor | undefined): UnavailableCorridor['pauseReason'] {
    return isPausedCorridor(withheld) ? withheld?.pauseReason : undefined
}

/**
 * The Bridge waitlist holds this user (TASK-25921): the API sends each corridor they could open as paused, with
 * `pauseReason: 'waitlist'`. The accounts they hold keep working; only an account not opened yet waits.
 */
export function isWaitlistCorridor(withheld: UnavailableCorridor | undefined): boolean {
    return pauseReasonOf(withheld) === 'waitlist'
}

/** The word of a paused corridor's row: Waitlist for the waitlist, else Paused. */
export function pausedCorridorWord(withheld: UnavailableCorridor | undefined): 'paused' | 'waitlist' {
    return isWaitlistCorridor(withheld) ? 'waitlist' : 'paused'
}
