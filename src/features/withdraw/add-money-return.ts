import type { RecipientState } from '@/components/Global/GeneralRecipientInput/types'
import type { Account } from '@/interfaces/interfaces'
import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'
import type { WithdrawData, WithdrawMethod } from './types'
import type { ScannedRecipient } from './WithdrawFlowContext'

/**
 * The withdraw flow memory a step needs again after "Add $X" leaves /withdraw for a bank page or
 * /verify (TASK-25467): the method and account on the amount step, the destination on crypto
 * withdraw. Session storage, never the URL: an account and a destination address are personal data.
 * It is read only on a URL that carries `ADD_MONEY_RETURN_PARAM`, which only the drawer's way back
 * sets, so a fresh entry never picks up an old one. It goes once read, and at sign-out.
 */
export type WithdrawAddMoneyReturn = {
    method?: WithdrawMethod | null
    account?: Account | null
    destination?: Omit<WithdrawData, 'amount'> | null
    recipient?: RecipientState
    scannedRecipient?: ScannedRecipient | null
    /** the network and token picked on the scanned pay screen */
    pick?: { chainId: string; tokenAddress: string }
}

export const ADD_MONEY_RETURN_PARAM = 'addMoneyReturn'
const KEY = 'withdraw-add-money-return'

export function keepWithdrawAddMoneyReturn(draft: WithdrawAddMoneyReturn): void {
    writeStoredValue(KEY, JSON.stringify(draft), 'sessionStorage')
}

export function readWithdrawAddMoneyReturn(search: string): WithdrawAddMoneyReturn | null {
    if (!new URLSearchParams(search).has(ADD_MONEY_RETURN_PARAM)) return null
    try {
        const draft = JSON.parse(readStoredValue(KEY, 'sessionStorage') ?? 'null')
        return draft && typeof draft === 'object' ? draft : null
    } catch {
        return null
    }
}

export function forgetWithdrawAddMoneyReturn(): void {
    removeStoredValue(KEY, 'sessionStorage')
}
