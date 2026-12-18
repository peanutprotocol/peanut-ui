/**
 * Regression guard for the card session-key grant binding its enable approval
 * to the WRONG kernel nonce.
 *
 * The session-key permission installs on-chain via an "enable" approval the
 * passkey signs at grant time, bound to the account's `currentNonce`. The SDK's
 * internal `getKernelV3Nonce` silently returns `1` on a read failure — minting
 * an approval frozen to nonce 1 that the kernel rejects with AA23 InvalidNonce
 * for any account whose live nonce ≠ 1 (migrated / sudo-changed accounts). The
 * card then declines forever. The fix reads `currentNonce` explicitly, binds the
 * enable to it, and throws on a read failure instead of producing a bad approval —
 * except for counterfactual (never-deployed) accounts, where the read reverting is
 * expected and 1 is exact (the kernel initializes currentNonce to 1 at deployment).
 *
 * These tests lock down that contract:
 *  1. the enable approval is bound to the live currentNonce (not a fallback),
 *  2. a failed currentNonce read on a deployed account aborts the grant, and
 *  3. counterfactual accounts still grant (nonce 1), so fresh wallets aren't blocked.
 */
import { renderHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { serializePermissionAccount, toPermissionValidator } from '@zerodev/permissions'
import { toCallPolicy, toSignatureCallerPolicy } from '@zerodev/permissions/policies'
import { toECDSASigner } from '@zerodev/permissions/signers'
import { peanutPublicClient } from '@/app/actions/clients'
import { useKernelClient } from '@/context/kernelClient.context'
import { useRainCardOverview } from '@/hooks/useRainCardOverview'
import { rainApi } from '@/services/rain'

const COLLATERAL = '0x4e5b89fd498f333ed7f2a59c5f23d5b5dc41b3de'
const COORDINATOR = '0xc0d5bd6307ec8c8da03e7502a00b8cba24eefc06'
const ACCOUNT = '0xc97fffbf8768ca90cd62fae2e313b084fe13e553'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/constants/analytics.consts', () => ({
    ANALYTICS_EVENTS: {
        CARD_SESSION_KEY_PROMPTED: 'card_session_key_prompted',
        CARD_SESSION_KEY_GRANTED: 'card_session_key_granted',
        CARD_SESSION_KEY_FAILED: 'card_session_key_failed',
        CARD_SESSION_KEY_PREFLIGHT_REPAIR: 'card_session_key_preflight_repair',
    },
}))
jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
}))
jest.mock('@/constants/rain.consts', () => ({
    rainCoordinatorAbi: [
        { type: 'function', name: 'withdrawAsset', inputs: [], outputs: [], stateMutability: 'nonpayable' },
    ],
}))
jest.mock('@/context/kernelClient.context', () => ({ useKernelClient: jest.fn() }))
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: jest.fn(),
    RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview',
}))
jest.mock('@/app/actions/clients', () => ({ peanutPublicClient: { readContract: jest.fn(), getCode: jest.fn() } }))
jest.mock('@/services/rain', () => ({
    rainApi: { getSessionKeyAddress: jest.fn(), submitWithdrawSessionApproval: jest.fn(), getFundingAccess: jest.fn() },
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-a' } } }) }))
const mockHandleSendUserOpEncoded = jest.fn(() => Promise.resolve({ userOpHash: '0xhash', receipt: null }))
jest.mock('@/hooks/useZeroDev', () => ({
    // the connected wallet (ACCOUNT): a grant signs only for a known wallet
    useZeroDev: () => ({
        handleSendUserOpEncoded: mockHandleSendUserOpEncoded,
        address: '0xc97fffbf8768ca90cd62fae2e313b084fe13e553',
    }),
}))
// Repair internals are unit-tested in kernelNonceRepair.utils.test.ts — here we
// only assert the hook routes floored accounts through it and binds the result.
const mockRepairEnableNonce = jest.fn()
jest.mock('@/utils/kernelNonceRepair.utils', () => ({
    repairEnableNonce: (...args: unknown[]) => mockRepairEnableNonce(...args),
}))
// Deploy path goes through the hardened migration gate (ground-truth verified);
// its internals are covered by kernelMigration.utils.test.ts.
const mockEnsureRootValidatorMigrated = jest.fn()
jest.mock('@/utils/kernelMigration.utils', () => ({
    ...jest.requireActual('@/utils/kernelMigration.utils'),
    ensureRootValidatorMigrated: (...args: unknown[]) => mockEnsureRootValidatorMigrated(...args),
}))
jest.mock('@zerodev/permissions', () => ({
    toPermissionValidator: jest.fn(),
    serializePermissionAccount: jest.fn(),
}))
jest.mock('@zerodev/permissions/policies', () => ({
    toCallPolicy: jest.fn(),
    toSignatureCallerPolicy: jest.fn(),
    CallPolicyVersion: { V0_0_4: '0.0.4' },
    ParamCondition: { EQUAL: 0 },
}))
jest.mock('@zerodev/permissions/signers', () => ({ toECDSASigner: jest.fn() }))
// '@zerodev/sdk' and '@zerodev/sdk/constants' both resolve to the shared mock at
// src/utils/__mocks__/zerodev-sdk.ts via package.json's jest moduleNameMapper
// ('^@zerodev/sdk(.*)$'), so every export the hook needs lives there.

// These named imports resolve through the mapper to the shared mock file, so
// they are the exact jest.fn instances the hook calls — configure them per test.
// (jest.requireMock would auto-mock the mapped file into a second instance.)
import { accountMetadata, createKernelAccount, getPluginsEnableTypedData } from '@zerodev/sdk'
import { useGrantSessionKey } from '../useGrantSessionKey'

const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
)

let signTypedData: jest.Mock

// The grant is the only production path to the serialize step: a good approval
// is the one the backend received, not a value handed back to the caller.
const expectApprovalStored = (out: unknown) => {
    expect(out).toEqual({ ok: true, overviewFresh: true })
    expect(rainApi.submitWithdrawSessionApproval).toHaveBeenCalledWith({ serializedApproval: 'SERIALIZED_APPROVAL' })
}

beforeEach(() => {
    jest.clearAllMocks()
    signTypedData = jest.fn().mockResolvedValue('0xENABLESIG')
    ;(useKernelClient as jest.Mock).mockReturnValue({
        ensureClientForChain: jest.fn().mockResolvedValue({ account: { address: ACCOUNT } }),
        getClientForChain: () => ({
            account: { address: ACCOUNT },
        }),
        // The enable approval signs with the v0.0.3 patched validator (#2368),
        // not the client's possibly-stale kernelPluginManager.sudoValidator.
        getPatchedSudoValidator: jest.fn().mockResolvedValue({ signTypedData }),
    })
    const overview = {
        status: { contractAddress: COLLATERAL, coordinatorAddress: COORDINATOR },
        cards: [{ id: 'card-1', status: 'ACTIVE' }],
    }
    ;(useRainCardOverview as jest.Mock).mockReturnValue({
        overview,
        // The grant reads the coordinator off a FRESH refetch (TASK-22734).
        refetch: jest.fn().mockResolvedValue({ isSuccess: true, data: overview }),
    })
    // a managed account: the withdrawal permission only
    ;(rainApi.getFundingAccess as jest.Mock).mockResolvedValue({ fundingMode: 'managed', enrollmentAllowed: false })
    ;(rainApi.submitWithdrawSessionApproval as jest.Mock).mockResolvedValue(undefined)
    ;(rainApi.getSessionKeyAddress as jest.Mock).mockResolvedValue({
        address: '0x4300F803a281e257F3C1de001512e68972f8d022',
    })
    ;(toCallPolicy as jest.Mock).mockResolvedValue({ __policy: true })
    ;(toSignatureCallerPolicy as jest.Mock).mockResolvedValue({ __sigPolicy: true })
    ;(toECDSASigner as jest.Mock).mockResolvedValue({ __signer: true })
    ;(toPermissionValidator as jest.Mock).mockResolvedValue({ __permission: true })
    ;(createKernelAccount as jest.Mock).mockResolvedValue({
        address: ACCOUNT,
        kernelPluginManager: { getAction: () => ({ selector: '0xe9ae5c53', address: ACCOUNT }), hook: undefined },
    })
    ;(getPluginsEnableTypedData as jest.Mock).mockResolvedValue({ primaryType: 'Enable', message: {} })
    ;(accountMetadata as jest.Mock).mockResolvedValue({ name: 'Kernel', version: '0.3.1', chainId: 42161n })
    ;(serializePermissionAccount as jest.Mock).mockResolvedValue('SERIALIZED_APPROVAL')
    // deployed account by default; individual tests override for counterfactual
    ;(peanutPublicClient.getCode as jest.Mock).mockResolvedValue('0xdeadbeef')
})

describe('useGrantSessionKey — session-key scope', () => {
    it('a managed account gets withdrawAsset on the coordinator only — no token transfer permission', async () => {
        ;(peanutPublicClient.readContract as jest.Mock).mockResolvedValue(1n)

        const { result } = renderHook(() => useGrantSessionKey(), { wrapper })
        await act(async () => {
            await result.current.grant()
        })

        const { permissions } = (toCallPolicy as jest.Mock).mock.calls[0][0]
        expect(permissions).toHaveLength(1)
        expect(permissions[0].target).toBe(COORDINATOR)
        expect(permissions[0].rules).toBeUndefined()
        expect(toSignatureCallerPolicy).toHaveBeenCalledWith({ allowedCallers: [] })
        expect(toPermissionValidator).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ policies: [{ __policy: true }, { __sigPolicy: true }] })
        )
    })
})

describe('useGrantSessionKey — enable approval binds to the live currentNonce', () => {
    it('reads currentNonce and binds the enable approval to it, injecting the signature', async () => {
        ;(peanutPublicClient.readContract as jest.Mock).mockResolvedValue(2n) // migrated account, nonce advanced past 1

        const { result } = renderHook(() => useGrantSessionKey(), { wrapper })
        let out: Awaited<ReturnType<typeof result.current.grant>>
        await act(async () => {
            out = await result.current.grant()
        })

        // currentNonce was read on the account…
        expect(peanutPublicClient.readContract).toHaveBeenCalledWith(
            expect.objectContaining({ address: ACCOUNT, functionName: 'currentNonce' })
        )
        // …the enable typed data was built for THAT nonce (2), not a fallback (1),
        // over the account's live EIP-712 domain version…
        expect(getPluginsEnableTypedData).toHaveBeenCalledWith(
            expect.objectContaining({ validatorNonce: 2, kernelVersion: '0.3.1' })
        )
        // …signed by the sudo (passkey) validator, and injected into serialize.
        expect(signTypedData).toHaveBeenCalledWith({ primaryType: 'Enable', message: {} })
        expect(serializePermissionAccount).toHaveBeenCalledWith(expect.anything(), undefined, '0xENABLESIG')
        expectApprovalStored(out!)
    })

    it('aborts the grant when currentNonce cannot be read on a DEPLOYED account — no approval is produced', async () => {
        ;(peanutPublicClient.readContract as jest.Mock).mockRejectedValue(new Error('RPC read failed'))

        const { result } = renderHook(() => useGrantSessionKey(), { wrapper })
        let out: Awaited<ReturnType<typeof result.current.grant>>
        await act(async () => {
            out = await result.current.grant()
        })

        // The old silent fallback would have minted a nonce-1 approval here.
        expect(getPluginsEnableTypedData).not.toHaveBeenCalled()
        expect(serializePermissionAccount).not.toHaveBeenCalled()
        expect(rainApi.submitWithdrawSessionApproval).not.toHaveBeenCalled()
        expect(out!.ok).toBe(false)
    })

    it('grants with nonce 1 for a counterfactual (never-deployed) account — the read reverting is expected there', async () => {
        // No code at the address: the currentNonce read reverts, but 1 is exact
        // (the kernel initializes currentNonce to 1 at deployment), so the grant
        // must succeed rather than block card issuance for fresh wallets.
        ;(peanutPublicClient.getCode as jest.Mock).mockResolvedValue(undefined)
        ;(peanutPublicClient.readContract as jest.Mock).mockRejectedValue(new Error('returned no data ("0x")'))

        const { result } = renderHook(() => useGrantSessionKey(), { wrapper })
        let out: Awaited<ReturnType<typeof result.current.grant>>
        await act(async () => {
            out = await result.current.grant()
        })

        expect(getPluginsEnableTypedData).toHaveBeenCalledWith(expect.objectContaining({ validatorNonce: 1 }))
        expectApprovalStored(out!)
    })

    it('normalizes a deployed-but-uninitialized nonce of 0 to 1, the way the SDK does', async () => {
        ;(peanutPublicClient.readContract as jest.Mock).mockResolvedValue(0n)

        const { result } = renderHook(() => useGrantSessionKey(), { wrapper })
        await act(async () => {
            await result.current.grant()
        })

        expect(getPluginsEnableTypedData).toHaveBeenCalledWith(expect.objectContaining({ validatorNonce: 1 }))
    })

    it('repairs a nonce-floored account (validNonceFrom > currentNonce) before signing and binds the fresh nonce', async () => {
        // The 2025-09-18 migration-wave state: an approval signed without repair
        // would fail AA23 InvalidNonce on every backend replay, forever.
        ;(peanutPublicClient.readContract as jest.Mock).mockImplementation(({ functionName }) =>
            Promise.resolve(functionName === 'validNonceFrom' ? 3n : 2n)
        )
        mockRepairEnableNonce.mockResolvedValue({ validatorNonce: 4 })

        const { result } = renderHook(() => useGrantSessionKey(), { wrapper })
        let out: Awaited<ReturnType<typeof result.current.grant>>
        await act(async () => {
            out = await result.current.grant()
        })

        expect(mockRepairEnableNonce).toHaveBeenCalledWith(
            expect.objectContaining({ validNonceFrom: 3, accountAddress: ACCOUNT })
        )
        expect(getPluginsEnableTypedData).toHaveBeenCalledWith(expect.objectContaining({ validatorNonce: 4 }))
        expectApprovalStored(out!)
    })

    it('deploys an undeployed pre-cutoff (migration-wrapper) account via the migration gate before granting — its approval would AA14 otherwise', async () => {
        ;(useKernelClient as jest.Mock).mockReturnValue({
            ensureClientForChain: jest
                .fn()
                .mockResolvedValue({ account: { address: ACCOUNT, getRootValidatorMigrationStatus: jest.fn() } }),
            getClientForChain: () => ({
                // getRootValidatorMigrationStatus marks the migration wrapper.
                account: { address: ACCOUNT, getRootValidatorMigrationStatus: jest.fn() },
            }),
            getPatchedSudoValidator: jest.fn().mockResolvedValue({ signTypedData }),
            rebuildClientForChain: jest.fn(),
        })
        ;(peanutPublicClient.getCode as jest.Mock).mockResolvedValue(undefined)
        // Pre-deploy reads revert; after the migration gate runs (deploy lands),
        // the fresh currentNonce read returns 1.
        let migrated = false
        mockEnsureRootValidatorMigrated.mockImplementation(async () => {
            migrated = true
            return {}
        })
        ;(peanutPublicClient.readContract as jest.Mock).mockImplementation(() =>
            migrated ? Promise.resolve(1n) : Promise.reject(new Error('returned no data ("0x")'))
        )

        const { result } = renderHook(() => useGrantSessionKey(), { wrapper })
        let out: Awaited<ReturnType<typeof result.current.grant>>
        await act(async () => {
            out = await result.current.grant()
        })

        expect(mockEnsureRootValidatorMigrated).toHaveBeenCalled()
        expect(mockRepairEnableNonce).not.toHaveBeenCalled()
        expect(getPluginsEnableTypedData).toHaveBeenCalledWith(expect.objectContaining({ validatorNonce: 1 }))
        expectApprovalStored(out!)
    })
})

it('awaits an in-flight kernel build before signing the session-key grant', async () => {
    let finishBuild!: (value: unknown) => void
    const ensure = jest.fn(
        () =>
            new Promise((resolve) => {
                finishBuild = resolve
            })
    )
    ;(useKernelClient as jest.Mock).mockReturnValue({
        ensureClientForChain: ensure,
        getClientForChain: () => {
            throw new Error('Available chains: none')
        },
        getPatchedSudoValidator: jest.fn().mockResolvedValue({ signTypedData }),
    })
    ;(peanutPublicClient.getCode as jest.Mock).mockResolvedValue('0x1234')
    ;(peanutPublicClient.readContract as jest.Mock).mockResolvedValue(1n)
    const { result } = renderHook(() => useGrantSessionKey(), { wrapper })
    let pending!: ReturnType<typeof result.current.grant>
    await act(async () => {
        pending = result.current.grant()
    })
    expect(ensure).toHaveBeenCalledWith('42161')
    expect(signTypedData).not.toHaveBeenCalled()
    await act(async () => {
        finishBuild({ account: { address: ACCOUNT } })
        await pending
    })
    expect(signTypedData).toHaveBeenCalledTimes(1)
})

// TASK-24237: a native passkey sheet reports a dismissal as a localised platform
// code, not the word "cancelled". A dismissal must read as user-cancelled, so the
// card step says "cancelled" rather than "setup failed".
describe('useGrantSessionKey — a dismissed native passkey sheet is a cancellation', () => {
    const grantFailingWith = async (message: string) => {
        ;(peanutPublicClient.readContract as jest.Mock).mockResolvedValue(1n)
        signTypedData.mockRejectedValue(Object.assign(new Error(message), { name: 'NotAllowedError' }))
        const { result } = renderHook(() => useGrantSessionKey(), { wrapper })
        let out: Awaited<ReturnType<typeof result.current.grant>>
        await act(async () => {
            out = await result.current.grant()
        })
        expect(rainApi.submitWithdrawSessionApproval).not.toHaveBeenCalled()
        return out!
    }

    it.each([
        'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)',
        'No se ha podido completar la operación. (com.apple.AuthenticationServices.AuthorizationError 1001).',
        'Não foi possível concluir a operação. (com.apple.AuthenticationServices.AuthorizationError erro 1001.)',
        'User canceled the request',
    ])('%s → user-cancelled', async (message) => {
        expect(await grantFailingWith(message)).toEqual({ ok: false, error: { kind: 'user-cancelled' } })
    })

    it('a passkey failure that is not a dismissal stays unexpected', async () => {
        const message =
            'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1004.)'
        expect(await grantFailingWith(message)).toEqual({ ok: false, error: { kind: 'unexpected', message } })
    })
})
