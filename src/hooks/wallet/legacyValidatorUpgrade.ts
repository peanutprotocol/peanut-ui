import { encodeCallDataEpV07, KernelV3_1AccountAbi as abi } from '@zerodev/sdk'
import { concatHex, encodeFunctionData, zeroAddress, type Address } from 'viem'
import { peanutPublicClient } from '@/app/actions/clients'

const legacyValidator = '0xbA45a2BFb8De3D24cA9D7F1B551E14dFF5d690Fd'
const legacyId = concatHex(['0x01', legacyValidator])
const patchedId = concatHex(['0x01', '0x7ab16Ff354AcB328452F1D445b3Ddee9a91e9e69'])

export type LegacyValidatorAction = 'needs_migration' | 'needs_uninstall'

export async function readLegacyValidator(address: Address): Promise<LegacyValidatorAction | 'safe' | 'undeployed'> {
    // An undeployed wallet has no getters. Ignore their reverts only when eth_getCode confirms that.
    const [code, root, config] = await Promise.allSettled([
        peanutPublicClient.getCode({ address }),
        peanutPublicClient.readContract({ address, abi, functionName: 'rootValidator' }),
        peanutPublicClient.readContract({ address, abi, functionName: 'validationConfig', args: [legacyId] }),
    ])
    if (code.status === 'rejected') throw code.reason
    if (code.value === undefined || code.value === '0x') return 'undeployed'
    if (root.status === 'rejected') throw root.reason
    if (root.value.toLowerCase() === legacyId.toLowerCase()) return 'needs_migration'
    if (root.value.toLowerCase() !== patchedId.toLowerCase()) throw new Error('Unknown wallet validator')
    if (config.status === 'rejected') throw config.reason
    return config.value.hook === zeroAddress ? 'safe' : 'needs_uninstall'
}

export async function legacyValidatorCall(address: Address, action: LegacyValidatorAction) {
    // SDK 5.5.7 returns a single self-call's data verbatim. The migration wrapper
    // decodes execute(mode, calldata), so give it an encoded empty self-call.
    const data =
        action === 'needs_migration'
            ? await encodeCallDataEpV07([{ to: address, value: 0n, data: '0x' }])
            : encodeFunctionData({ abi, functionName: 'uninstallModule', args: [1n, legacyValidator, '0x'] })
    return { to: address, value: 0n, data }
}
