import { encodeCallDataEpV07, KernelV3_1AccountAbi as abi } from '@zerodev/sdk'
import { MIGRATION_HELPER_ADDRESS, MigrationHelperAbi } from '@zerodev/sdk/accounts'
import { concatHex, decodeFunctionData, encodeFunctionData, padHex, zeroAddress, type Address } from 'viem'
import { peanutPublicClient } from '@/app/actions/clients'

const legacyValidator = '0xbA45a2BFb8De3D24cA9D7F1B551E14dFF5d690Fd'
const legacyId = concatHex(['0x01', legacyValidator])
const delegateCallMode = padHex('0xff', { size: 32, dir: 'right' })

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
    if (config.status === 'rejected') throw config.reason
    return config.value.hook === zeroAddress ? 'safe' : 'needs_uninstall'
}

export async function legacyValidatorCall(address: Address, action: LegacyValidatorAction) {
    // SDK 5.5.7 returns a single self-call's data verbatim. The migration wrapper
    // decodes execute(mode, calldata), so give it an encoded empty self-call.
    if (action === 'needs_migration') {
        const data = await encodeCallDataEpV07([{ to: address, value: 0n, data: '0x' }])
        return { to: address, value: 0n, data }
    }
    // Route module removal through ZeroDev's migration helper so paymaster sponsorship accepts the call.
    const uninstall = encodeFunctionData({ abi, functionName: 'uninstallModule', args: [1n, legacyValidator, '0x'] })
    const executeUninstall = await encodeCallDataEpV07([{ to: address, value: 0n, data: uninstall }])
    const decoded = decodeFunctionData({ abi, data: executeUninstall })
    if (decoded.functionName !== 'execute') throw new Error('Unexpected encoded call')
    const [execMode, execData] = decoded.args
    const migrateCall = encodeFunctionData({
        abi: MigrationHelperAbi,
        functionName: 'migrateWithCall',
        args: [[], [], execMode, execData],
    })
    const data = encodeFunctionData({
        abi,
        functionName: 'execute',
        args: [delegateCallMode, concatHex([MIGRATION_HELPER_ADDRESS, migrateCall])],
    })
    return { to: address, value: 0n, data }
}
