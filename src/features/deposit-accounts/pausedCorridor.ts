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
