'use client'

import { useEffect, useReducer, useRef } from 'react'
import { isAddress, isAddressEqual } from 'viem'
import { PEANUT_WALLET_CHAIN } from '@/constants/zerodev.consts'
import { useAuth } from '@/context/authContext'
import { useKernelClient, ZERODEV_MIGRATION_DATE } from '@/context/kernelClient.context'
import { ensureActiveFixture } from '@/dev/fixtures/active'
import { useZeroDevFlow } from '@/hooks/useZeroDevFlow'
import { AccountType } from '@/interfaces/interfaces'
import { isDemoMode } from '@/utils/demo'
import { isExpectedCancellation } from '@/utils/expected-exception'
import { isMigrationWrapperAccount } from '@/utils/kernelMigration.utils'
import { retryAsync } from '@/utils/retry.utils'
import { withCeremonyPurpose } from '@/utils/webauthn-ceremony-telemetry'
import { classifyPasskeyError } from '@/utils/webauthn.utils'
import { legacyValidatorCall, readLegacyValidator, type LegacyValidatorAction } from './legacyValidatorUpgrade'

const chainId = String(PEANUT_WALLET_CHAIN.id)
type Status = LegacyValidatorAction | 'checking' | 'safe' | 'updating' | 'error'
type State = { key: string; status: Status; deployed: boolean }
type Event = { key: string; status: Status | 'undeployed' }

function transition(state: State, event: Event): State {
    const { key, status } = event
    if (status === 'checking') return { key, status, deployed: false }
    if (key !== state.key) return state
    // Once we have seen a deployment, an empty RPC response cannot prove repair.
    if (status === 'undeployed') return { ...state, status: state.deployed ? 'error' : 'safe' }
    return {
        ...state,
        status,
        deployed: state.deployed || status === 'needs_migration' || status === 'needs_uninstall',
    }
}

export function useLegacyValidatorUpgrade() {
    const { user } = useAuth()
    const { isKernelClientReady } = useZeroDevFlow()
    const { getClientForChain, rebuildClientForChain } = useKernelClient()
    const wallet = user?.accounts
        .find((account) => account.type === AccountType.PEANUT_WALLET)
        ?.identifier.toLowerCase()
    const eligible = user?.user.userId && user.user.createdAt && new Date(user.user.createdAt) <= ZERODEV_MIGRATION_DATE
    const address =
        eligible && isKernelClientReady && wallet && isAddress(wallet) && !isDemoMode() && !ensureActiveFixture()
            ? wallet
            : undefined
    const key = address ? `${user?.user.userId}:${address}` : ''
    const [state, dispatch] = useReducer(transition, { key, status: 'checking', deployed: false })
    const status = !address ? 'safe' : state.key === key ? state.status : 'checking'
    const session = useRef<{ busy: boolean } | null>(null)

    useEffect(() => {
        dispatch({ key, status: 'checking' })
        if (!address) return
        const current = { busy: false }
        session.current = current
        void readLegacyValidator(address).then(
            (result) => {
                if (session.current === current) dispatch({ key, status: result })
            },
            () => {
                if (session.current === current) dispatch({ key, status: 'error' })
            }
        )
        return () => {
            session.current = null
        }
    }, [address, key])

    async function update() {
        const current = session.current
        if (!address || !current || current.busy || status === 'checking' || status === 'safe' || status === 'updating')
            return
        current.busy = true
        dispatch({ key, status: 'updating' })
        try {
            let client = getClientForChain(chainId)
            // The SDK can retain the old signer if its own root read failed or another device migrated.
            async function alignClient(needsMigration: boolean) {
                if (isMigrationWrapperAccount(client.account) !== needsMigration) {
                    client = await rebuildClientForChain(chainId)
                    if (isMigrationWrapperAccount(client.account) !== needsMigration)
                        throw new Error('Stale wallet client')
                }
            }

            // Retry reconciles an uncertain receipt before asking for another signature.
            if (status !== 'error') {
                await alignClient(status === 'needs_migration')
                if (session.current !== current) return
                const account = client.account
                if (
                    !account ||
                    !isAddressEqual(account.address, address) ||
                    client.chain.id !== PEANUT_WALLET_CHAIN.id
                ) {
                    throw new Error('Wallet changed')
                }
                const call = await legacyValidatorCall(account.address, status)
                if (session.current !== current) return
                const hash = await withCeremonyPurpose('kernel_migration', () =>
                    client.sendUserOperation({ account, calls: [call] })
                )
                const receipt = await client.waitForUserOperationReceipt({ hash, timeout: 60_000 })
                if (!receipt.success || receipt.receipt.status !== 'success') throw new Error('Wallet update failed')
                if (session.current !== current) return
            }

            const next = await retryAsync(
                async () => {
                    const result = await readLegacyValidator(address)
                    if (result === status) throw new Error('Wallet update pending')
                    return result
                },
                { maxRetries: 2, shouldRetry: () => session.current === current }
            )
            if (session.current !== current) return
            if (next !== 'undeployed') await alignClient(next === 'needs_migration')
            if (session.current === current) dispatch({ key, status: next })
        } catch (error) {
            if (session.current !== current) return
            const cancelled =
                classifyPasskeyError(error).code === 'LOGIN_CANCELED' ||
                (error instanceof Error && isExpectedCancellation(error.message))
            dispatch({ key, status: cancelled ? status : 'error' })
        } finally {
            current.busy = false
        }
    }

    return { status, update } as const
}
