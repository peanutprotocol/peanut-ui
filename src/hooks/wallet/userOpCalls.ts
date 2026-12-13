import type { Hex } from 'viem'
import type { IPeanutUnsignedTransaction } from '@/interfaces/peanut-sdk-types'

/** The kernel calls an op encodes for unsigned transactions: one mapping, so a prepared op matches its send. */
export function toUserOpCalls(txs: IPeanutUnsignedTransaction[]): { to: Hex; value: bigint; data: Hex }[] {
    return txs.map((tx) => ({
        to: tx.to! as Hex,
        value: tx.value?.valueOf() ?? 0n,
        data: (tx.data as Hex | undefined) ?? '0x',
    }))
}
