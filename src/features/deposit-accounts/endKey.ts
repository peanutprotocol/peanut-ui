import type { DepositAccountView } from './types'

/**
 * How an account ends on its day. One that was used before is paused and comes back on a tap. One that never was is
 * closed: the API does not say yet whether that one can come back.
 */
export const endKey = (reason: NonNullable<DepositAccountView['closing']>['reason'] | 'unpaid' | undefined) =>
    reason === 'idle' || reason === 'unpaid' ? 'list.pausesOn' : 'list.closesOn'
