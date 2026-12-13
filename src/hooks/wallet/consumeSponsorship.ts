import { USER_OP_ENTRY_POINT } from '@/constants/zerodev.consts'
import type { useKernelClient } from '@/context/kernelClient.context'
import type { UnsignedUserOperation } from './smartSpendPreparation'
import { toSponsorshipRefresh, InvalidSponsorshipResponseError } from './sponsorshipRefresh'

type KernelClient = ReturnType<ReturnType<typeof useKernelClient>['getClientForChain']>
type PaymasterConfig = Exclude<NonNullable<KernelClient['paymaster']>, true>
export type PaymasterCallbacks = { getPaymasterData: NonNullable<PaymasterConfig['getPaymasterData']> }

/** The client's one paymaster callback, or null for a client that pays its own gas. */
export function paymasterCallbacks(client: KernelClient): PaymasterCallbacks | null {
    const paymaster = client.paymaster
    if (!paymaster || paymaster === true || typeof paymaster.getPaymasterData !== 'function') return null
    return paymaster as PaymasterCallbacks
}

/**
 * The ONE consuming sponsorship for an op prepared ahead of the tap on a preview sponsorship, which is
 * never signed. The installed ZeroDev SDK returns `paymasterData` as an opaque blob for EntryPoint 0.7
 * (no validUntil / validAfter are exposed), so the client cannot prove the preview sponsorship is still
 * valid — a TTL guess is not proof. Ask the paymaster again for the SAME op, this time consuming the
 * policy; it re-estimates gas and re-signs. Same callback and request shape viem's prepareUserOperation
 * uses (stub signature included), with the client's own context, i.e. no preview marker. Answers the op
 * with the fresh sponsorship's gas and paymaster fields.
 *
 * Past this call the policy may have been consumed even if the answer never arrives, so nothing here is
 * swallowed: an invalid answer throws `InvalidSponsorshipResponseError`.
 */
export async function consumeSponsorship(
    paymaster: PaymasterCallbacks,
    client: KernelClient,
    userOperation: UnsignedUserOperation,
    chainId: string
): Promise<UnsignedUserOperation> {
    const response = await paymaster.getPaymasterData({
        chainId: Number(chainId),
        entryPointAddress: USER_OP_ENTRY_POINT.address,
        context: client.paymasterContext,
        ...userOperation,
    } as Parameters<PaymasterCallbacks['getPaymasterData']>[0])
    const sponsorship = toSponsorshipRefresh(response, {
        chainId,
        maxFeePerGas: userOperation.maxFeePerGas,
        maxPriorityFeePerGas: userOperation.maxPriorityFeePerGas,
    })
    if (!sponsorship) throw new InvalidSponsorshipResponseError(response)
    return {
        ...userOperation,
        paymaster: sponsorship.paymaster,
        paymasterData: sponsorship.paymasterData,
        paymasterVerificationGasLimit: sponsorship.paymasterVerificationGasLimit,
        paymasterPostOpGasLimit: sponsorship.paymasterPostOpGasLimit,
        callGasLimit: sponsorship.callGasLimit,
        verificationGasLimit: sponsorship.verificationGasLimit,
        preVerificationGas: sponsorship.preVerificationGas,
        ...(sponsorship.maxFeePerGas !== undefined ? { maxFeePerGas: sponsorship.maxFeePerGas } : {}),
        ...(sponsorship.maxPriorityFeePerGas !== undefined
            ? { maxPriorityFeePerGas: sponsorship.maxPriorityFeePerGas }
            : {}),
    }
}
