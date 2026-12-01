import type { UnavailableCorridor } from './types'

/**
 * Ops paused the corridor's rail (`kill_switch.disabledRails`): nobody opens it, and the accounts held on it
 * are paused too. A leaf module: the accounts read (`reportClosures`) and the rows (`hubRows`) both ask it.
 */
export function isPausedCorridor(withheld: UnavailableCorridor | undefined): boolean {
    return withheld?.cause === 'paused'
}
