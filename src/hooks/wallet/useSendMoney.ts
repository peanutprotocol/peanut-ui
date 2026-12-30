import { requirePaymentMoney } from '@/lib/money'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { Address } from 'viem'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { TRANSACTIONS, BALANCE_DECREASE, SEND_MONEY } from '@/constants/query.consts'
import { useToast } from '@/components/0_Bruddle/Toast'
import { useBalance } from './useBalance'
import { useRainCardOverview, RAIN_CARD_OVERVIEW_QUERY_KEY } from '../useRainCardOverview'
import { rainCentsToUsdcUnits } from '@/utils/balance.utils'
import { useTranslations } from 'next-intl'
import { toError } from '@/utils/to-error'
import type { RainCollateralKind } from '@/services/rain'
import { useSpendBundle, type SpendBundleInput } from './useSpendBundle'
import { SpendRecoveryAbortedError } from './signSpendRetry'
import {
    InsufficientSpendableError,
    isUserCancellation,
    SessionKeyGrantRequiredError,
    type SpendStrategy,
} from './spendPreflight'

type SendMoneyParams = {
    toAddress: Address
    amountInUsd: string
    /** User-semantic kind for history categorization. Defaults to P2P_SEND when
     *  omitted — the default represents "home-screen send flow". Callers with
     *  other semantics (QR pay, crypto withdraw, request pay, …) should pass
     *  the appropriate kind explicitly. */
    kind?: RainCollateralKind
    /** When this send pays a Peanut request/charge, the charge uuid. If the spend
     *  routes entirely through Rain collateral the backend completes the charge
     *  itself; callers should still `recordPayment` afterwards — the backend
     *  treats that as an idempotent re-entry of the trusted-completion path,
     *  and every other strategy relies on it to complete the charge. */
    chargeId?: string
    unlockHoldId?: string
    /** The provider intent this send funds (see SpendBundleInput.fundsIntentId). */
    fundsIntentId?: string
    /** Optional UI hook — fires once routing is picked, before any signing prompt. */
    onStrategyDecided?: (strategy: Exclude<SpendStrategy, 'insufficient'>) => void
    /** Optional UI hook — fires when we're about to prompt for the one-time
     *  session-key grant (first collateral spend only). Use it to show
     *  explainer copy before the WebAuthn sheet appears. */
    onGrantRequired?: () => void
    /** See SpendBundleInput.onBroadcast. */
    onBroadcast?: SpendBundleInput['onBroadcast']
}

type UseSendMoneyOptions = {
    address?: Address
}

/**
 * Sends USDC to a recipient, pulling from Rain collateral first, smart-account
 * second, or a mix when neither alone covers the amount. Delegates routing +
 * signing + submission to `useSpendBundle`.
 *
 * Optimistic update still applies to the smart-account balance (for the smart-
 * and mixed-strategy paths). Collateral-only spends don't touch the smart
 * account, so the optimistic snapshot is left alone for those.
 */
export const useSendMoney = ({ address }: UseSendMoneyOptions) => {
    const queryClient = useQueryClient()
    const toast = useToast()
    const tErrors = useTranslations('errors')
    const { spend } = useSpendBundle()
    // Keep the smart-account balance query subscribed/warm for the optimistic
    // update in onMutate; spend() reads its OWN live balance for routing.
    useBalance(address)
    const { overview } = useRainCardOverview()

    return useMutation({
        mutationKey: [BALANCE_DECREASE, SEND_MONEY],
        // Disable retry for financial transactions to prevent duplicate payments
        // Blockchain transactions are not idempotent at the mutation level
        retry: false,
        mutationFn: async ({
            toAddress,
            amountInUsd,
            kind = 'P2P_SEND',
            chargeId,
            unlockHoldId,
            fundsIntentId,
            onStrategyDecided,
            onGrantRequired,
            onBroadcast,
        }: SendMoneyParams) => {
            const amountToSend = requirePaymentMoney(amountInUsd, 'USDC', PEANUT_WALLET_TOKEN_DECIMALS).minorUnits
            const result = await spend({
                requiredUsdcAmount: amountToSend,
                recipient: toAddress,
                rainSpendingPower: rainCentsToUsdcUnits(overview?.balance?.spendingPower),
                kind,
                chargeId,
                unlockHoldId,
                fundsIntentId,
                onStrategyDecided,
                onGrantRequired,
                onBroadcast,
            })
            return { ...result, amount: amountToSend }
        },

        // Optimistic update — only relevant when the smart-account balance is
        // actually the one moving (smart-only and mixed both touch smart).
        // Collateral-only spends don't deduct from smart, so skip the snapshot.
        onMutate: async ({ amountInUsd }) => {
            if (!address) return

            const amountToSend = requirePaymentMoney(amountInUsd, 'USDC', PEANUT_WALLET_TOKEN_DECIMALS).minorUnits

            await queryClient.cancelQueries({ queryKey: ['balance', address] })
            const previousBalance = queryClient.getQueryData<bigint>(['balance', address])

            if (previousBalance !== undefined && previousBalance >= amountToSend) {
                queryClient.setQueryData<bigint>(['balance', address], previousBalance - amountToSend)
            }

            return { previousBalance }
        },

        onSuccess: () => {
            // no success buzz here: the success screen the flow ends on owns it, next to its sound
            // Refresh both buckets. For collateral-only the smart balance didn't
            // actually change, but invalidating is cheap and keeps the display honest.
            queryClient.invalidateQueries({ queryKey: ['balance', address] })
            queryClient.invalidateQueries({ queryKey: [RAIN_CARD_OVERVIEW_QUERY_KEY] })
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
        },

        onError: (error, _variables, context) => {
            if (!address || !context) return

            if (context.previousBalance !== undefined) {
                queryClient.setQueryData(['balance', address], context.previousBalance)
            }

            // The spend may have read a fresh live balance mid-flight (useSpendBundle's
            // fetchLiveSmartUsdcBalance) that the rollback above just discarded —
            // refetch so the displayed balance settles on on-chain truth, not the
            // pre-tap cached value.
            queryClient.invalidateQueries({ queryKey: ['balance', address] })

            if (error instanceof SpendRecoveryAbortedError) {
                // The card re-approval prompt was dismissed, or the screen was
                // left, before anything was prepared or signed. Not a failed
                // payment: no failure log, no error copy. A dismissed prompt is
                // worth a word; a screen the user already left is not.
                if (isUserCancellation(error.cause)) toast.error(tErrors('cardApprovalCancelled'))
                return
            }

            console.error('[useSendMoney] Transaction failed, rolled back balance:', toError(error))

            if (error instanceof InsufficientSpendableError) {
                // Passed the display gate but couldn't route yet — useSpendBundle has
                // already refetched the Rain overview; nudge a retry.
                toast.error(tErrors('balanceSettling'))
                return
            }
            if (error instanceof SessionKeyGrantRequiredError) {
                // User cancelled or the grant failed — no transaction happened.
                // Let the caller show its own UI for this; default to a toast.
                if (error.cause.kind === 'user-cancelled') {
                    toast.error(tErrors('cardApprovalCancelled'))
                } else {
                    toast.error(tErrors('cardApprovalFailed'))
                }
                return
            }
            if ((error as Error & { isStaleKeyError?: boolean })?.isStaleKeyError) {
                toast.error((error as Error).message)
            }
        },
    })
}
