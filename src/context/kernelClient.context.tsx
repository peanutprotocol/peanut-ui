'use client'
import { HARNESS_ENABLED, HARNESS_STORAGE_KEYS, harnessPasskeyBypass } from '@/constants/harness.consts'
import {
    assertZeroDevBundlerUrl,
    assertZeroDevRpcUrls,
    PEANUT_WALLET_CHAIN,
    USER_OP_ENTRY_POINT,
    ZERODEV_KERNEL_VERSION,
    ZERODEV_RPC_TIMEOUT_MS,
} from '@/constants/zerodev.consts'
import { useAuth } from '@/context/authContext'
import { createKernelMigrationAccount } from '@zerodev/sdk/accounts'
import { zeroDevFlowActions } from '@/hooks/useZeroDevFlow'
import { getFromCookie, updateUserPreferences, getUserPreferences, isIntentionalLogout } from '@/utils/general.utils'
import { PasskeyValidatorContractVersion, toPasskeyValidator, toWebAuthnKey } from '@zerodev/passkey-validator'
import { signerToEcdsaValidator } from '@zerodev/ecdsa-validator'
import {
    createKernelAccount,
    createKernelAccountClient,
    createZeroDevPaymasterClient,
    type KernelAccountClient,
} from '@zerodev/sdk'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState, useMemo } from 'react'
import { type Chain, http, type PublicClient, type Transport } from 'viem'
import { AccountType } from '@/interfaces/interfaces'
import type { Address, Hash } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { isDemoMode } from '@/utils/demo'
import { DEMO_ADDRESS } from '@/constants/demo-data'
import { ensureActiveFixture } from '@/dev/fixtures/active'
import { captureException, captureMessage } from '@sentry/nextjs'
import { retryAsync } from '@/utils/retry.utils'
import { onReconnect } from '@/utils/reconnect.utils'
import { isStaleClientForUser, isStaleKeyError, createStaleSessionError } from '@/utils/walletCredential.utils'
import { isAndroidNative, getNativeRpId } from '@/utils/capacitor'
import { createNativeSignMessageCallback } from '@/utils/native-webauthn'
import { withPasskeySignatureCheck } from '@/utils/passkey-signature-check'
import { PUBLIC_CLIENTS_BY_CHAIN } from '@/app/actions/clients'
import { sponsorUserOperationArgs } from '@/hooks/wallet/paymasterSponsorship'

interface KernelClientContextType {
    setWebAuthnKey: (webAuthnKey: WebAuthnKey) => void
    getClientForChain: (chainId: string) => GenericSmartAccountClient
    // Lazy-builds (and caches) a kernel client for `chainId` if it isn't already
    // ready. Awaiting this before `getClientForChain` is what lets us skip
    // eager-init for non-Arb chains (mainnet/base/linea — recovery-only).
    // Cached chains resolve immediately; concurrent calls dedupe via inFlightRef.
    ensureClientForChain: (chainId: string) => Promise<GenericSmartAccountClient>
    // Resolve the v0.0.3 PATCHED passkey sudo validator for the logged-in user's
    // account. Callers that serialize a permission approval (Rain card session
    // key) MUST bind their sudo plugin to THIS validator — see
    // `resolvePatchedSudoValidator` for why binding to the migration client's
    // stale v0.0.2 validator wapk-blocks the backend replay.
    getPatchedSudoValidator: (publicClient: PublicClient) => Promise<Awaited<ReturnType<typeof createPasskeyValidator>>>
    // Drops the cached client for `chainId` and builds a fresh one. Needed when
    // the account's on-chain validator set changes mid-session (root-validator
    // migration): the cached migration account keeps SIGNING via the v0.0.2
    // validator it was built with, so its EIP-1271 signatures are rejected once
    // the on-chain root flips to v0.0.3. The rebuilt client lands in the
    // ref-backed cache, so every consumer — including closures captured before
    // the rebuild — sees it immediately.
    rebuildClientForChain: (chainId: string) => Promise<GenericSmartAccountClient>
}

type GenericSmartAccountClient<C extends Chain = Chain> = KernelAccountClient<Transport, C>

type WebAuthnKey = Awaited<ReturnType<typeof toWebAuthnKey>>

const WEB_AUTHN_COOKIE_KEY = 'web-authn-key'

const KernelClientContext = createContext<KernelClientContextType | undefined>(undefined)

export const createPasskeyValidator = async (
    publicClient: PublicClient,
    webAuthnKey: WebAuthnKey,
    validatorContractVersion: PasskeyValidatorContractVersion = PasskeyValidatorContractVersion.V0_0_3_PATCHED
) => {
    const validator = await toPasskeyValidator(publicClient, {
        webAuthnKey,
        entryPoint: USER_OP_ENTRY_POINT,
        kernelVersion: ZERODEV_KERNEL_VERSION,
        validatorContractVersion,
    })
    // Every validator the app builds is made here, so every passkey signature passes this check.
    return withPasskeySignatureCheck(validator, {
        publicKey: { x: webAuthnKey.pubX, y: webAuthnKey.pubY },
        chainId: publicClient.chain?.id,
        entryPoint: USER_OP_ENTRY_POINT,
    })
}

/**
 * Build the v0.0.3 PATCHED passkey validator that owns `webAuthnKey`'s account.
 *
 * This is the single source of truth for "the correct sudo validator for this
 * user". It is the validator the migration client migrates *to*, and the ONLY
 * validator a serialized permission approval (Rain card session key) may bind
 * its sudo plugin to.
 *
 * Why it matters: accounts created before 2025-09-18 were born on the v0.0.2
 * UNPATCHED validator (`0xbA45…`) and are migrated in place to v0.0.3
 * (`0x7ab1…`). Their migration kernel client still exposes the *stale* v0.0.2
 * validator via `account.kernelPluginManager.sudoValidator` (the migration
 * account is constructed with `sudo: fromValidator` until the on-chain root
 * validator flips — see `createKernelMigrationAccount`). Serializing a Rain
 * approval against that v0.0.2 validator makes ZeroDev's paymaster reject
 * ("Unauthorized: wapk", HTTP 403) every backend-replayed sweep/withdraw
 * userOp. Resolving the sudo validator through here — a freshly built v0.0.3
 * validator, never the plugin-manager internal — guarantees the patched
 * binding for every user, migrated or not.
 *
 * TODO(follow-up): thread this through the remaining kernel-construction sites
 * (e.g. recover-funds) so the whole app has one chokepoint — separate PR.
 */
export const resolvePatchedSudoValidator = (publicClient: PublicClient, webAuthnKey: WebAuthnKey) =>
    // `createPasskeyValidator` already defaults to V0_0_3_PATCHED — keep it that
    // way; this named helper makes the "always patched" intent explicit at both
    // call sites (migration-client build + Rain grant).
    createPasskeyValidator(publicClient, webAuthnKey)

// Harness-only: when the playwright session sets window.__harness_ecdsa_pk,
// build the kernel client with an ECDSA validator over that private key
// instead of the passkey validator. This lets Playwright drive real userops
// end-to-end (no way to sign WebAuthn passkeys headlessly). The rest of the
// kernel client code path — bundler, kernel factory — is unchanged.
// Gated on __harness_skip_passkey = 'true' so the code is unreachable in prod.
//
// Sponsorship: if window.__harness_ecdsa_sponsored === 'true' (default), use
// the ZeroDev paymaster. If set to 'false', smart account pays its own gas
// (requires ETH on the SA). Use unsponsored when the sandbox ZeroDev project
// has no sponsor policy configured — which is the case for Arb Sepolia today.
export const createHarnessEcdsaKernelClient = async <C extends Chain>(
    publicClient: PublicClient,
    chain: C,
    privateKey: `0x${string}`,
    { bundlerUrl, paymasterUrl }: { bundlerUrl: string; paymasterUrl: string }
): Promise<GenericSmartAccountClient<C>> => {
    // Bundler on BOTH paths: http(undefined) silently falls back to the chain's
    // public RPC, which has no ERC-4337 methods, so an unsponsored run would
    // report ready and then fail every userOp.
    assertZeroDevBundlerUrl(bundlerUrl)
    const signer = privateKeyToAccount(privateKey)
    const validator = await signerToEcdsaValidator(publicClient, {
        signer,
        entryPoint: USER_OP_ENTRY_POINT,
        kernelVersion: ZERODEV_KERNEL_VERSION,
    })
    const kernelAccount = await createKernelAccount(publicClient, {
        plugins: { sudo: validator },
        entryPoint: USER_OP_ENTRY_POINT,
        kernelVersion: ZERODEV_KERNEL_VERSION,
    })

    const sponsored =
        typeof window !== 'undefined' && window.localStorage?.getItem(HARNESS_STORAGE_KEYS.ecdsaSponsored) !== 'false'

    const clientConfig: Parameters<typeof createKernelAccountClient>[0] = {
        account: kernelAccount,
        chain,
        bundlerTransport: http(bundlerUrl),
        pollingInterval: 500,
    }

    if (sponsored) {
        // Only the sponsored branch reads paymasterUrl, so validating it up
        // front rejected a deliberately unsponsored harness run that never
        // needed one.
        assertZeroDevRpcUrls(bundlerUrl, paymasterUrl)
        // Single callback on purpose: viem then invokes it exactly once per
        // preparation. A pre-Pay preview request does not consume the
        // sponsorship policy (see paymasterSponsorship.ts, TASK-22692).
        clientConfig.paymaster = {
            getPaymasterData: async (userOperation) => {
                const zerodevPaymaster = createZeroDevPaymasterClient({
                    chain,
                    transport: http(paymasterUrl),
                })
                return zerodevPaymaster.sponsorUserOperation(sponsorUserOperationArgs(userOperation))
            },
        }
    } else {
        // Unsponsored: SA pays gas. Bundler's eth_estimateUserOperationGas
        // chokes on userops without maxFee, and viem's default estimation path
        // expects paymaster-filled gas limits. Intercept at sendUserOperation
        // itself — the free-function `prepareUserOperation` in the actions
        // chain bypasses method overrides, but everything goes through
        // `client.sendUserOperation`, so we wrap that. Conservative limits
        // match qa/lib/zerodev.mjs UNSPONSORED_GAS: ~150-300k typical USDC
        // transfer + factory-deploy headroom.
        const kernelClient = createKernelAccountClient(clientConfig)
        const originalSend = kernelClient.sendUserOperation.bind(kernelClient)
        kernelClient.sendUserOperation = (async (args: unknown) => {
            return originalSend({
                ...(args as object),
                callGasLimit: 500_000n,
                verificationGasLimit: 800_000n,
                preVerificationGas: 500_000n,
                // Arb Sepolia public bundler demands >= 0.024 gwei. Use 0.05 for
                // headroom (fee is small in absolute terms on testnet anyway).
                maxFeePerGas: 50_000_000n,
                maxPriorityFeePerGas: 1_000_000n,
            } as never)
        }) as typeof kernelClient.sendUserOperation
        return kernelClient as unknown as GenericSmartAccountClient<C>
    }

    return createKernelAccountClient(clientConfig) as unknown as GenericSmartAccountClient<C>
}

export interface KernelClientOptions {
    bundlerUrl: string
    paymasterUrl: string
}

export const createKernelClientForChain = async <C extends Chain>(
    publicClient: PublicClient,
    chain: C,
    shouldUseNewKernel: boolean = false,
    webAuthnKey: WebAuthnKey,
    address: Address | undefined,
    options: KernelClientOptions
): Promise<GenericSmartAccountClient<C>> => {
    console.log(`Creating new kernel client for chain ${chain.name}...`)

    const { bundlerUrl, paymasterUrl } = options
    assertZeroDevRpcUrls(bundlerUrl, paymasterUrl)

    let kernelAccount: Awaited<ReturnType<typeof createKernelAccount>>
    // The v0.0.3 PATCHED validator this account migrates *to* — the same
    // validator the Rain grant binds its serialized approval to (single source
    // of truth, see `resolvePatchedSudoValidator`).
    const newValidator = await resolvePatchedSudoValidator(publicClient, webAuthnKey)
    if (!shouldUseNewKernel) {
        if (!address) {
            throw new Error('Address is required for migration kernel')
        }
        const oldValidator = await createPasskeyValidator(
            publicClient,
            webAuthnKey,
            PasskeyValidatorContractVersion.V0_0_2_UNPATCHED
        )
        kernelAccount = await createKernelMigrationAccount(publicClient, {
            address,
            plugins: {
                sudo: {
                    migrate: {
                        from: oldValidator,
                        to: newValidator,
                    },
                },
            },
            entryPoint: USER_OP_ENTRY_POINT,
            kernelVersion: ZERODEV_KERNEL_VERSION,
        })
    } else {
        kernelAccount = await createKernelAccount(publicClient, {
            plugins: {
                sudo: newValidator,
            },
            entryPoint: USER_OP_ENTRY_POINT,
            kernelVersion: ZERODEV_KERNEL_VERSION,
        })
    }

    // Testnet chains don't have ZeroDev UltraRelay — their bundler rejects
    // userops with maxFeePerGas=0 ("must be at least N — use
    // pimlico_getUserOperationGasPrice"). Only use the zero-fee UltraRelay
    // shortcut on mainnet Arb One (42161). On Arb Sepolia (421614) or any
    // other testnet, fall through to standard gas estimation.
    const TESTNET_CHAIN_IDS = new Set([421614, 11155111, 84532])
    const isMainnetPeanutChain =
        chain.id.toString() === PEANUT_WALLET_CHAIN.id.toString() && !TESTNET_CHAIN_IDS.has(chain.id)

    const kernelClient = createKernelAccountClient({
        account: kernelAccount,
        chain: chain,
        bundlerTransport: http(bundlerUrl, { timeout: ZERODEV_RPC_TIMEOUT_MS }),
        pollingInterval: 500,
        userOperation: isMainnetPeanutChain
            ? {
                  // UltraRelay shortcut — Arbitrum One prod only.
                  // https://docs.zerodev.app/sdk/core-api/sponsor-gas#ultrarelay
                  estimateFeesPerGas: async ({ bundlerClient: _ }) => {
                      return {
                          maxFeePerGas: BigInt(0),
                          maxPriorityFeePerGas: BigInt(0),
                      }
                  },
              }
            : undefined,
        paymaster: {
            // Single callback on purpose: viem then invokes it exactly once
            // per preparation. A pre-Pay preview request does not consume the
            // sponsorship policy (see paymasterSponsorship.ts, TASK-22692).
            getPaymasterData: async (userOperation) => {
                const zerodevPaymaster = createZeroDevPaymasterClient({
                    chain: chain,
                    transport: http(paymasterUrl, { timeout: ZERODEV_RPC_TIMEOUT_MS }),
                })

                // The flow captures a failed sponsorship with payment context.
                // Logging and rethrowing here counted the same failure twice.
                return zerodevPaymaster.sponsorUserOperation(sponsorUserOperationArgs(userOperation))
            },
        },
    })

    // demo mode hard-stop: no UserOp from any flow can reach the chain.
    const realSendUserOperation = kernelClient.sendUserOperation.bind(kernelClient)
    kernelClient.sendUserOperation = (async (args: unknown) => {
        if (isDemoMode()) return `0x${'de'.repeat(32)}` as Hash
        return realSendUserOperation(args as never)
    }) as typeof kernelClient.sendUserOperation

    return kernelClient
}

export const ZERODEV_MIGRATION_DATE = new Date('2025-09-18T14:00:00.000Z')

export const KernelClientProvider = ({ children }: { children: ReactNode }) => {
    const [clientsByChain, setClientsByChain] = useState<Record<string, GenericSmartAccountClient>>({})
    const [webAuthnKey, setWebAuthnKey] = useState<WebAuthnKey | undefined>(undefined)
    const [initAttempt, setInitAttempt] = useState(0)
    const { fetchUser, logoutUser, user } = useAuth()
    // Every forced re-auth below is about this device's stored passkey key, not
    // the session, so it must not revoke the account's sessions on other devices.
    const signOutThisDevice = useCallback(() => logoutUser({ skipBackendCall: true }), [logoutUser])
    // In-flight kernel-client builds keyed by chainId. Lets concurrent
    // ensureClientForChain() callers dedupe to a single build, and lets the
    // primary-init effect register itself so a recover-funds page mount that
    // races primary login doesn't kick off a duplicate Arb build.
    const inFlightRef = useRef<Map<string, Promise<GenericSmartAccountClient>>>(new Map())
    // Ref mirror of `clientsByChain`. Reads go through the ref so that closures
    // captured before a cache update (e.g. a spend flow that rebuilds the client
    // mid-flight after a root-validator migration) resolve to the CURRENT client
    // instead of a stale one. State stays the source of re-renders; the ref is
    // the source of truth for lookups. Always write both via storeClient/clearClients.
    const clientsRef = useRef<Record<string, GenericSmartAccountClient>>({})

    const storeClient = useCallback((chainId: string, client: GenericSmartAccountClient) => {
        clientsRef.current = { ...clientsRef.current, [chainId]: client }
        setClientsByChain((prev) => ({ ...prev, [chainId]: client }))
    }, [])

    // Drops the stored passkey ahead of a forced logout. User preferences live
    // in localStorage keyed by userId and survive the logout, so a credential
    // the chain has already rejected — wrong owner, or stale on-chain — has to
    // be purged with the session; otherwise the next restore on this device
    // pairs the account with the same dead key and bounces the user again.
    const purgeStoredCredential = useCallback(() => {
        if (user?.user.userId) updateUserPreferences(user.user.userId, { webAuthnKey: undefined })
    }, [user?.user.userId])

    // Monotonic build sequence per chain. A build may only store its result if
    // it is still the LATEST build for that chain — otherwise a slow, stale
    // build (started pre-logout, or superseded by rebuildClientForChain after
    // a root-validator migration) would clobber the cache with a client built
    // against old state: the previous user's account after logout, or a
    // pre-migration wrapper that signs with the wrong validator.
    const buildSeqRef = useRef(0)
    const latestBuildSeqRef = useRef<Map<string, number>>(new Map())

    const clearClients = useCallback(() => {
        clientsRef.current = {}
        setClientsByChain({})
        // Orphan every in-flight build: none is "latest" anymore, so their
        // .then(storeClient) becomes a no-op instead of resurrecting the
        // logged-out user's client into the freshly cleared cache.
        latestBuildSeqRef.current.clear()
    }, [])

    const isAfterZeroDevMigration = useMemo<boolean>(() => {
        if (!user?.user?.createdAt) {
            return true
        }
        return new Date(user.user.createdAt) > ZERODEV_MIGRATION_DATE
    }, [user?.user?.createdAt])

    // lifecycle hooks
    useEffect(() => {
        if (!user?.user.userId) {
            // clear webauthn key and clients when user logs out
            console.log('[KernelClient] No user found, clearing webAuthnKey, clients, and address')
            setWebAuthnKey(undefined)
            clearClients()
            // Drop any in-flight lazy builds — their results would be useless
            // (and re-applying them would write into a fresh post-logout state).
            inFlightRef.current.clear()
            zeroDevFlowActions.setAddress(undefined) // explicitly clear the published address
            return
        }

        // Demo mode, and dev fixtures: no passkey/kernel client — synthesize the
        // address and report ready. Without this a fixture screen waits forever
        // on a kernel address it can never get.
        if (isDemoMode() || ensureActiveFixture()) {
            zeroDevFlowActions.setAddress(DEMO_ADDRESS)
            zeroDevFlowActions.setIsKernelClientReady(true)
            return
        }

        const userPreferences = getUserPreferences(user.user.userId)
        const storedWebAuthnKey = userPreferences?.webAuthnKey ?? getFromCookie(WEB_AUTHN_COOKIE_KEY)
        if (storedWebAuthnKey) {
            // signMessageCallback can't be serialized to cookie/localStorage — it's a function.
            // on web, zerodev recreates it using browser WebAuthn API.
            // on android native, browser WebAuthn doesn't work in the webview — re-attach
            // the native capacitor plugin callback so signing works after restore.
            if (isAndroidNative() && !storedWebAuthnKey.signMessageCallback) {
                const rpId = storedWebAuthnKey.rpID || getNativeRpId()
                // Pin the native signing ceremony to THIS kernel's own credential
                // so a second peanut.me passkey on the device can't be substituted
                // (see createNativeSignMessageCallback + PR #2189).
                storedWebAuthnKey.signMessageCallback = createNativeSignMessageCallback(
                    rpId,
                    storedWebAuthnKey.authenticatorId
                )
            }
            // Only update if the key actually changed to avoid re-triggering kernel client init
            // Note: WebAuthnKey contains BigInt fields (pubX, pubY) which JSON.stringify cannot handle,
            // so we use a custom replacer that converts BigInts to strings for comparison purposes.
            const bigIntSafeStringify = (obj: unknown) =>
                JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
            setWebAuthnKey((prev) =>
                prev && bigIntSafeStringify(prev) === bigIntSafeStringify(storedWebAuthnKey) ? prev : storedWebAuthnKey
            )
        } else if (harnessPasskeyBypass()) {
            // Harness-only: skip auto-logout so playwright can screenshot the
            // authenticated UI with a seeded user that has no real passkey.
        } else {
            // Only force re-auth OUTSIDE the setup flow. During signup/login the
            // user/key state legitimately oscillates: React Query refetches the user
            // while the freshly-created webAuthnKey is still being persisted to
            // userPreferences, and the native web-authn-key cookie is cross-origin
            // empty — so `storedWebAuthnKey` is transiently null even though the
            // signup is healthy. Acting here (a logoutUser() hard-bounce, or clearing
            // the JWT) either kicks the user back to the start of setup or wipes the
            // just-captured session token mid-signup, which 400s POST /add-account.
            // The setup flow + mobile-ui layout own routing for genuinely stale
            // sessions; the kernel client must not interfere during setup.
            const inSetupFlow = typeof window !== 'undefined' && window.location.pathname.startsWith('/setup')
            // A logout already in progress clears the key itself, then refetches the
            // profile before the token is gone (account deletion does this every time).
            if (!inSetupFlow && !isIntentionalLogout()) {
                // This hard-bounces the user to /setup. It's correct for genuinely
                // stale sessions but has masqueraded as an onboarding bug when an
                // upstream flow lands here with a half-valid session. Record it so
                // the cause is visible in Sentry (no exception is otherwise thrown).
                captureMessage('kernel-client: no wallet key outside setup — forcing re-auth', {
                    level: 'warning',
                    extra: {
                        userId: user.user.userId,
                        pathname: typeof window !== 'undefined' ? window.location.pathname : undefined,
                    },
                })
                signOutThisDevice()
            }
        }
    }, [user?.user.userId, signOutThisDevice, clearClients])

    // Harness-only: when __harness_ecdsa_pk is set in localStorage, bypass the
    // passkey-webAuthnKey path and use an ECDSA validator instead. This is how
    // Playwright drives real userops. Gated on HARNESS_ENABLED (build-time)
    // AND the localStorage flag (runtime) — prod tree-shakes the whole block.
    useEffect(() => {
        if (!HARNESS_ENABLED) return
        if (!harnessPasskeyBypass()) return
        const pk = window.localStorage.getItem(HARNESS_STORAGE_KEYS.ecdsaPk)
        if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) return
        if (!user?.user.userId) return

        let cancelled = false
        ;(async () => {
            const clients: Record<string, GenericSmartAccountClient> = {}
            for (const [chainId, { client, chain, bundlerUrl, paymasterUrl }] of Object.entries(
                PUBLIC_CLIENTS_BY_CHAIN
            )) {
                try {
                    const kernelClient = await createHarnessEcdsaKernelClient(client, chain, pk as `0x${string}`, {
                        bundlerUrl,
                        paymasterUrl,
                    })
                    clients[chainId] = kernelClient
                } catch (e) {
                    console.error(`[harness] ECDSA kernel init failed for chain ${chainId}:`, e)
                }
            }
            if (cancelled) return
            if (!clients[PEANUT_WALLET_CHAIN.id.toString()]) {
                console.error('[harness] primary ECDSA kernel client failed')
                return
            }
            clientsRef.current = { ...clientsRef.current, ...clients }
            setClientsByChain((prev) => ({ ...prev, ...clients }))
            zeroDevFlowActions.setIsKernelClientReady(true)
            zeroDevFlowActions.setIsRegistering(false)
            zeroDevFlowActions.setIsLoggingIn(false)
        })()
        return () => {
            cancelled = true
        }
    }, [user?.user.userId])

    useEffect(() => {
        let isMounted = true

        if (!webAuthnKey) {
            return () => {
                isMounted = false
            }
        }

        // No caller may sign with a cached client from the previous key
        // while this credential is being initialized.
        clearClients()
        inFlightRef.current.clear()
        zeroDevFlowActions.setIsKernelClientReady(false)
        zeroDevFlowActions.setAddress(undefined)
        const primaryChainId = PEANUT_WALLET_CHAIN.id.toString()
        const seq = ++buildSeqRef.current
        const buildSequences = latestBuildSeqRef.current
        buildSequences.set(primaryChainId, seq)
        const isCurrentBuild = () => isMounted && buildSequences.get(primaryChainId) === seq

        const initializeClients = async () => {
            if (!isCurrentBuild()) return
            // Recovery chains (mainnet/base/linea) are lazy-built via
            // ensureClientForChain — only /recover-funds needs them.
            const entry = PUBLIC_CLIENTS_BY_CHAIN[primaryChainId]
            if (!entry) {
                throw new Error(`Primary chain ${primaryChainId} missing from PUBLIC_CLIENTS_BY_CHAIN`)
            }

            // Register in inFlightRef so a concurrent ensureClientForChain
            // (e.g. route mounted before login completes) dedupes here.
            const buildPromise = createKernelClientForChain(
                entry.client,
                entry.chain,
                isAfterZeroDevMigration,
                webAuthnKey,
                isAfterZeroDevMigration
                    ? undefined
                    : (user?.accounts.find((a) => a.type === AccountType.PEANUT_WALLET)?.identifier as
                          | Address
                          | undefined),
                { bundlerUrl: entry.bundlerUrl, paymasterUrl: entry.paymasterUrl }
            ).then((client) => {
                if (!isCurrentBuild()) throw new DOMException('The operation was aborted.', 'AbortError')
                return client
            })
            inFlightRef.current.set(primaryChainId, buildPromise as Promise<GenericSmartAccountClient>)

            let kernelClient: GenericSmartAccountClient
            try {
                kernelClient = (await buildPromise) as GenericSmartAccountClient
            } finally {
                if (inFlightRef.current.get(primaryChainId) === buildPromise) {
                    inFlightRef.current.delete(primaryChainId)
                }
            }
            if (!isCurrentBuild()) return

            // Guard: the restored WebAuthnKey must belong to the logged-in user.
            // On a shared device with two Peanut accounts (two passkeys for the
            // same RP), the restore path can pair this session with the OTHER
            // account's credential. The derived kernel address then differs from
            // the user's real smart-wallet address, and any server-bound ERC-1271
            // check (Rain card withdraw) rejects the signature as "invalid admin
            // signature". Purge the poisoned key and force a clean re-auth rather
            // than silently signing with the wrong credential. Skipped when the
            // user has no smart-wallet account yet (mid-registration) and for
            // pre-migration users (address is passed in, so it always matches).
            const expectedAddress = user?.accounts.find((a) => a.type === AccountType.PEANUT_WALLET)?.identifier
            const derivedAddress = kernelClient.account?.address
            if (expectedAddress && derivedAddress && derivedAddress.toLowerCase() !== expectedAddress.toLowerCase()) {
                console.error('[KernelClient] restored WebAuthnKey does not match the logged-in user — purging', {
                    userId: user?.user.userId,
                    derivedAddress,
                    expectedAddress,
                })
                purgeStoredCredential()
                signOutThisDevice()
                return
            }

            // Only update state after primary succeeds — avoids
            // registering→not→registering UI flicker between retries.
            if (isMounted) {
                storeClient(primaryChainId, kernelClient)
                // Persist after the current build passes the wallet ownership check.
                // A user-id effect can pair the new user with the old key.
                // Legacy builds inject the profile address; equality proves no key ownership.
                // Their fresh ceremony keys are already saved against the authenticated user.
                if (user?.user.userId && isAfterZeroDevMigration && expectedAddress && derivedAddress) {
                    updateUserPreferences(user.user.userId, { webAuthnKey })
                }
                fetchUser()
                zeroDevFlowActions.setIsKernelClientReady(true)
                zeroDevFlowActions.setIsRegistering(false)
                zeroDevFlowActions.setIsLoggingIn(false)
            }
        }

        let stopWaitingForReconnect: (() => void) | undefined
        retryAsync(initializeClients, { maxRetries: 4, baseDelay: 1000, maxDelay: 15000 }).catch((error: unknown) => {
            if (!isCurrentBuild()) return
            zeroDevFlowActions.setIsRegistering(false)
            zeroDevFlowActions.setIsLoggingIn(false)
            if (isStaleKeyError(error)) {
                console.error('[KernelClient] Primary chain client rejected the stored key — forcing logout')
                // The rejected credential must not outlive the session: user
                // preferences are localStorage keyed by userId, so leaving it
                // there lets the next restore pair the account with the same
                // dead key and log the user straight back out.
                purgeStoredCredential()
                signOutThisDevice()
                return
            }
            // A transient RPC/bundler outage must not cost the user their session
            // (it logged out 8 production users in Aug 2026). Keep the API session,
            // mark the wallet unavailable and rebuild once the device reconnects.
            console.warn('[KernelClient] Primary chain client failed after retries — keeping session', error)
            captureException(error, { tags: { error_type: 'kernel_client_init_failed' } })
            zeroDevFlowActions.setIsKernelClientReady(false)
            stopWaitingForReconnect = onReconnect(() => setInitAttempt((attempt) => attempt + 1))
        })

        return () => {
            isMounted = false
            if (buildSequences.get(primaryChainId) === seq) buildSequences.delete(primaryChainId)
            stopWaitingForReconnect?.()
        }
        // Intentionally excluding `user` from deps: `useUserQuery` refetches on
        // window focus / mount and produces new refs on any content change
        // (invites, KYC status, JWT sliding refresh). Adding `user` here would
        // rebuild the Arb kernel on every such refetch — and since the effect
        // calls fetchUser() at the end, it can self-trigger into a loop. The
        // closure reads user.accounts.find('peanut-wallet').identifier, which
        // is stable for an authenticated user, and isAfterZeroDevMigration
        // captures any user.createdAt change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [webAuthnKey, user?.user.userId, isAfterZeroDevMigration, initAttempt])

    useEffect(() => {
        const peanutClient = clientsByChain[PEANUT_WALLET_CHAIN.id]
        if (peanutClient) {
            zeroDevFlowActions.setAddress(peanutClient.account!.address)
        }
    }, [clientsByChain])

    // Refuse to hand out a kernel client whose smart-account address doesn't
    // match the logged-in user, then force a clean re-auth. On a shared device
    // with two passkeys for the same RP, the restore path can pair this session
    // with the OTHER account's credential; signing with it yields a wrong-owner
    // signature the EntryPoint rejects (AA24) — or Rain's ERC-1271 check rejects
    // as invalid admin signature. Every sign site reads through here, so one
    // check covers them all (and the next one written). Skipped when the user
    // has no smart-wallet account yet (mid-registration); also a no-op for
    // pre-migration accounts, whose address is injected rather than derived from
    // the key, so a mismatch can't be detected here for them.
    const assertClientOwnedByUser = useCallback(
        (client: GenericSmartAccountClient): GenericSmartAccountClient => {
            const expectedAddress = user?.accounts.find((a) => a.type === AccountType.PEANUT_WALLET)?.identifier
            const derivedAddress = client.account?.address
            if (isStaleClientForUser(derivedAddress, expectedAddress)) {
                console.error('[KernelClient] active client does not match logged-in user — forcing logout', {
                    userId: user?.user.userId,
                    derivedAddress,
                    expectedAddress,
                })
                purgeStoredCredential()
                signOutThisDevice()
                throw createStaleSessionError()
            }
            return client
        },
        [user, signOutThisDevice, purgeStoredCredential]
    )

    const getPatchedSudoValidator = useCallback(
        async (publicClient: PublicClient) => {
            if (!webAuthnKey) {
                throw new Error('Cannot resolve sudo validator: not authenticated (no webAuthnKey)')
            }
            return resolvePatchedSudoValidator(publicClient, webAuthnKey)
        },
        [webAuthnKey]
    )

    const getClientForChain = useCallback(
        (chainId: string) => {
            // Read through the ref so closures captured before a mid-session
            // rebuild (root-validator migration) still resolve the fresh client.
            const client = clientsRef.current[chainId]
            if (!client) {
                const availableChains = Object.keys(clientsRef.current).join(', ')
                console.error(
                    `[KernelClient] No client found for chain ${chainId}. Available chains: ${availableChains || 'none'}`
                )
                throw new Error(
                    `No client found for chain ${chainId}. This chain may not be configured for wallet operations.`
                )
            }
            return assertClientOwnedByUser(client)
        },
        [assertClientOwnedByUser]
    )

    // Kicks off a fresh client build for `chainId`, stores the result in the
    // ref-backed cache, and registers itself in inFlightRef for dedupe. Shared
    // by ensureClientForChain (cache-first) and rebuildClientForChain (cache-
    // busting).
    const startClientBuild = useCallback(
        (chainId: string): Promise<GenericSmartAccountClient> => {
            if (!webAuthnKey) {
                throw new Error(`Cannot build kernel client for chain ${chainId}: not authenticated`)
            }
            const entry = PUBLIC_CLIENTS_BY_CHAIN[chainId]
            if (!entry) {
                throw new Error(
                    `No PUBLIC_CLIENTS_BY_CHAIN entry for chain ${chainId} — chain not configured for wallet operations`
                )
            }

            const seq = ++buildSeqRef.current
            latestBuildSeqRef.current.set(chainId, seq)
            const promise = createKernelClientForChain(
                entry.client,
                entry.chain,
                isAfterZeroDevMigration,
                webAuthnKey,
                isAfterZeroDevMigration
                    ? undefined
                    : (user?.accounts.find((a) => a.type === AccountType.PEANUT_WALLET)?.identifier as
                          | Address
                          | undefined),
                { bundlerUrl: entry.bundlerUrl, paymasterUrl: entry.paymasterUrl }
            )
                .then((kernelClient) => {
                    // A superseded build must neither publish a stale signing
                    // client nor invalidate the session that replaced it.
                    if (latestBuildSeqRef.current.get(chainId) !== seq) {
                        throw new DOMException('The operation was aborted.', 'AbortError')
                    }
                    const ownedClient = assertClientOwnedByUser(kernelClient)
                    storeClient(chainId, ownedClient)
                    if (chainId === PEANUT_WALLET_CHAIN.id.toString()) {
                        zeroDevFlowActions.setIsKernelClientReady(true)
                        zeroDevFlowActions.setIsRegistering(false)
                        zeroDevFlowActions.setIsLoggingIn(false)
                    }
                    return ownedClient
                })
                .catch((error) => {
                    if (latestBuildSeqRef.current.get(chainId) !== seq) throw error
                    console.error(`Error lazy-building kernel client for chain ${chainId}:`, error)
                    if (isStaleKeyError(error)) {
                        purgeStoredCredential()
                        signOutThisDevice()
                    } else {
                        captureException(error)
                    }
                    throw error
                })
                .finally(() => {
                    // Only clear the dedupe slot if it is still OURS — a newer
                    // build may have replaced it, and deleting that entry would
                    // silently break dedupe for its concurrent awaiters.
                    if (inFlightRef.current.get(chainId) === promise) {
                        inFlightRef.current.delete(chainId)
                    }
                })

            inFlightRef.current.set(chainId, promise)
            return promise
        },
        [
            webAuthnKey,
            isAfterZeroDevMigration,
            user,
            assertClientOwnedByUser,
            signOutThisDevice,
            purgeStoredCredential,
            storeClient,
        ]
    )

    const ensureClientForChain = useCallback(
        async (chainId: string): Promise<GenericSmartAccountClient> => {
            const cached = clientsRef.current[chainId]
            if (cached) return assertClientOwnedByUser(cached)

            const inFlight = inFlightRef.current.get(chainId)
            if (inFlight) return inFlight.then(assertClientOwnedByUser)

            return startClientBuild(chainId)
        },
        [assertClientOwnedByUser, startClientBuild]
    )

    const rebuildClientForChain = useCallback(
        async (chainId: string): Promise<GenericSmartAccountClient> => {
            // Deliberately ignores cache AND any in-flight build: those were
            // constructed against the pre-migration on-chain state. storeClient
            // in startClientBuild overwrites the stale cache entry for every
            // future getClientForChain reader (including stale closures — they
            // read through clientsRef).
            return startClientBuild(chainId)
        },
        [startClientBuild]
    )

    return (
        <KernelClientContext.Provider
            value={{
                setWebAuthnKey,
                getClientForChain,
                ensureClientForChain,
                getPatchedSudoValidator,
                rebuildClientForChain,
            }}
        >
            {children}
        </KernelClientContext.Provider>
    )
}

export const useKernelClient = (): KernelClientContextType => {
    const context = useContext(KernelClientContext)
    if (context === undefined) {
        throw new Error('useKernelClient must be used within a KernelClientProvider')
    }
    return context
}
