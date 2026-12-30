import { formatUnits } from 'viem'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useWallet } from '@/hooks/wallet/useWallet'

/** The balance a payment can use, in dollars; undefined while it loads. */
export function useSpendableUsd(): number | undefined {
    const { availableSpendableBalance, isSpendableBalanceReady } = useWallet()
    return isSpendableBalanceReady && availableSpendableBalance !== undefined
        ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
        : undefined
}
