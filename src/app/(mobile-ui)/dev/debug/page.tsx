'use client'

/**
 * Debug — comprehensive sandbox/dev panel.
 *
 * Wraps peanut-api-ts `/dev/cheats/*` endpoints (which delegate to the
 * Nutcracker harness library) and groups them so you don't have to remember
 * the right call sequence. Sections:
 *   - Presets   one-click chains (full setup, complete pending, kyc-all)
 *   - Funding   USDC top-ups
 *   - KYC       per-provider approvals
 *   - Bridge    deposits + impersonator completers
 *   - State     whoami / reset
 *
 * Mounts only on localhost (DevLayout gate). Endpoints require
 * NEXT_PUBLIC_TEST_HARNESS_SECRET.
 */

import { useEffect, useState, useCallback, useRef } from 'react'
import Link from 'next/link'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { isRecord } from '@/utils/is-record'
import BaseInput from '@/components/0_Bruddle/BaseInput'

const devCheatBodyDecoder = customDecoder<Record<string, unknown>>('DevCheatResponse', (body) =>
    isRecord(body) ? body : null
)
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { Field } from '@/components/0_Bruddle/Field'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Callout } from '@/components/0_Bruddle/Callout'
import { Section } from '@/components/0_Bruddle/Section'
import ActionModal from '@/components/Global/ActionModal'
import { useAuth } from '@/context/authContext'
import { PEANUT_API_URL } from '@/constants/general.consts'
import { debugLog } from '@/utils/debug-console'
import DevPageShell from '../_components/DevPageShell'

type ActionResult = { ok: boolean; raw: any; ms: number }

const DEBUG_DESCRIPTION =
    'Sandbox-only cheats: one-click full setup, fund USDC, fast-forward KYC, and complete pending intents. Every action also logs to the console.'

interface DebugAction {
    key: string
    label: string
    description: string
    run: () => Promise<unknown>
}

interface DebugSection {
    title: string
    actions: DebugAction[]
}

interface DebugPromptRequest {
    key: string
    title: string
    label: string
    endpoint: string
    bodyKey: 'code' | 'intentOrTransferId'
    defaultValue?: string
    asksForReason?: boolean
}

export default function DebugPage() {
    const { user, isFetchingUser } = useAuth()
    const [busy, setBusy] = useState<string | null>(null)
    const [results, setResults] = useState<Record<string, ActionResult>>({})
    const [whoami, setWhoami] = useState<any>(null)
    const [isResetOpen, setIsResetOpen] = useState(false)
    const [promptRequest, setPromptRequest] = useState<DebugPromptRequest | null>(null)
    const [promptValue, setPromptValue] = useState('')
    const [promptReason, setPromptReason] = useState('manual debug failure')
    // Single-flight guard for non-idempotent endpoints (fund-sa, simulate-
    // deposit, reset-user). Button disabling alone doesn't survive a fast
    // double-tap before the next paint — the synchronous ref check does.
    const inFlightRef = useRef(false)

    const userId = user?.user?.userId ?? null
    const username = user?.user?.username ?? null

    const harnessSecret = process.env.NEXT_PUBLIC_TEST_HARNESS_SECRET ?? ''

    const call = useCallback(
        async (key: string, path: string, body?: object, method: 'GET' | 'POST' = 'POST') => {
            // Synchronous single-flight guard. Button disabling sets `busy`
            // via React state — a fast double-tap can fire two `call()`s
            // before the disabled prop renders. The ref check survives that
            // race so we never double-POST to fund-sa, reset-user, etc.
            if (inFlightRef.current) {
                debugLog(`SKIP ${method} ${path} — another debug action in flight`)
                return { ok: false, raw: { error: 'another debug action is already running' }, ms: 0 }
            }
            inFlightRef.current = true
            setBusy(key)
            const start = performance.now()
            debugLog(`→ ${method} ${path}`, body ?? '')
            try {
                const url =
                    method === 'GET' && body
                        ? `${PEANUT_API_URL}${path}?${new URLSearchParams(body as any).toString()}`
                        : `${PEANUT_API_URL}${path}`
                const res = await fetch(url, {
                    method,
                    headers: {
                        'content-type': 'application/json',
                        'x-test-harness-secret': harnessSecret || '',
                    },
                    body: method === 'POST' && body ? JSON.stringify(body) : undefined,
                })
                const decoded = await decodeApiResponse(res, devCheatBodyDecoder, {
                    route: path,
                    method,
                    fallbackMessage: 'Invalid JSON response',
                })
                const raw: Record<string, unknown> = decoded.ok
                    ? decoded.data
                    : decoded.kind === 'http' && isRecord(decoded.body)
                      ? decoded.body
                      : { error: decoded.error }
                const ms = Math.round(performance.now() - start)
                const ok = decoded.ok && raw.ok !== false
                debugLog(`${ok ? '✓' : '✗'} ${method} ${path} (${ms}ms)`, raw)
                setResults((r) => ({ ...r, [key]: { ok, raw, ms } }))
                return { ok, raw, ms }
            } catch (err: any) {
                const ms = Math.round(performance.now() - start)
                debugLog(`✗ ${method} ${path} threw (${ms}ms)`, err)
                setResults((r) => ({ ...r, [key]: { ok: false, raw: { error: err?.message ?? 'network error' }, ms } }))
                return { ok: false, raw: { error: err?.message }, ms }
            } finally {
                inFlightRef.current = false
                setBusy(null)
            }
        },
        [harnessSecret]
    )

    const refreshWhoami = useCallback(async () => {
        if (!userId) return
        const r = await call('whoami', '/dev/cheats/whoami', { userId }, 'GET')
        if (r.ok) setWhoami(r.raw)
    }, [userId, call])

    const openPrompt = (request: DebugPromptRequest) => {
        setPromptValue(request.defaultValue ?? '')
        setPromptReason('manual debug failure')
        setPromptRequest(request)
    }

    const submitPrompt = async () => {
        if (!promptRequest || !promptValue.trim() || !userId) return
        const body: Record<string, string> = { [promptRequest.bodyKey]: promptValue.trim() }
        if (promptRequest.bodyKey === 'code') body.userId = userId
        if (promptRequest.asksForReason) body.reason = promptReason.trim() || 'manual debug failure'
        const request = promptRequest
        setPromptRequest(null)
        await call(request.key, request.endpoint, body)
    }

    useEffect(() => {
        if (userId) refreshWhoami()
    }, [userId, refreshWhoami])

    if (isFetchingUser)
        return (
            <DevPageShell title="Debug" description={DEBUG_DESCRIPTION} width="prose">
                <p className="font-mono text-body-s">loading user…</p>
            </DevPageShell>
        )
    if (!userId) {
        return (
            <DevPageShell title="Debug" description={DEBUG_DESCRIPTION} width="prose">
                <p className="font-mono text-body-s">
                    Not signed in. Sign up via{' '}
                    <Link className="text-foreground-primary underline" href="/setup">
                        /setup
                    </Link>{' '}
                    first, then come back.
                </p>
            </DevPageShell>
        )
    }

    const sections: DebugSection[] = [
        {
            title: 'Presets — one click, full chain',
            actions: [
                {
                    key: 'fullSetup',
                    label: 'Full setup → activated user',
                    description:
                        'KYC bridge + manteca + sumsub, grant Rain card access, fund $5 real testnet USDC (Peanut wallet), fund $5 real testnet USDCR (Rain card collateral — different ERC-20), simulate $25 Bridge sandbox deposit (synthetic — no chain movement), complete every PROCESSING intent. After this you should see activationStep=completed, identity verification cleared, and /card routing to AddCardEntryScreen.',
                    run: async () => {
                        await call('fullSetup', '/dev/cheats/full-setup', { userId })
                        await refreshWhoami()
                    },
                },
                {
                    key: 'autoComplete',
                    label: 'Complete every pending intent',
                    description:
                        'Find every PROCESSING TransactionIntent for me and run the matching impersonator (Bridge ONRAMP/OFFRAMP). Use this to flush stuck transfers from a previous session.',
                    run: async () => {
                        await call('autoComplete', '/dev/cheats/auto-complete-pending', { userId })
                        await refreshWhoami()
                    },
                },
                {
                    key: 'kycAll',
                    label: 'Approve KYC everywhere',
                    description:
                        'Bridge (US) + Manteca (AR) + Sumsub (US) in sequence. Use after signup if Full setup is too aggressive (no funding, no deposit simulation).',
                    run: async () => {
                        await call('kycAllBridge', '/dev/cheats/approve-kyc', {
                            userId,
                            provider: 'bridge',
                            country: 'US',
                        })
                        await call('kycAllManteca', '/dev/cheats/approve-kyc', {
                            userId,
                            provider: 'manteca',
                            country: 'AR',
                        })
                        await call('kycAllSumsub', '/dev/cheats/approve-kyc', {
                            userId,
                            provider: 'sumsub',
                            country: 'US',
                        })
                        await refreshWhoami()
                    },
                },
            ],
        },
        {
            title: 'Funding',
            actions: [
                {
                    key: 'fund10',
                    label: 'Send me $10 USDC',
                    description: 'Harness EOA → my Peanut SA on Arb Sepolia.',
                    run: () => call('fund10', '/dev/cheats/fund-sa', { userId, usdc: '10000000' }),
                },
                {
                    key: 'fund25',
                    label: 'Send me $25 USDC',
                    description: 'Mid-size top-up — covers a few QR payments.',
                    run: () => call('fund25', '/dev/cheats/fund-sa', { userId, usdc: '25000000' }),
                },
                {
                    key: 'fund100',
                    label: 'Send me $100 USDC',
                    description: 'Bigger top-up for multi-transaction testing.',
                    run: () => call('fund100', '/dev/cheats/fund-sa', { userId, usdc: '100000000' }),
                },
                {
                    key: 'simBridge25',
                    label: 'Simulate Bridge $25 deposit',
                    description:
                        'Requires Bridge KYC. Fires sandbox simulate_deposit on the VA. Does NOT advance the intent — pair with "Complete every pending intent" or use Full setup.',
                    run: () =>
                        call('simBridge25', '/dev/cheats/simulate-bridge-deposit', { userId, amountUsd: '25.00' }),
                },
            ],
        },
        {
            title: 'KYC (per-provider)',
            actions: [
                {
                    key: 'kycBridge',
                    label: 'Approve KYC · Bridge · US',
                    description: 'Real Bridge sandbox customer + activates US rails (ACH/Wire).',
                    run: () =>
                        call('kycBridge', '/dev/cheats/approve-kyc', { userId, provider: 'bridge', country: 'US' }),
                },
                {
                    key: 'kycBridgeEU',
                    label: 'Approve KYC · Bridge · EU',
                    description: 'Real Bridge customer with EU rails (SEPA).',
                    run: () =>
                        call('kycBridgeEU', '/dev/cheats/approve-kyc', { userId, provider: 'bridge', country: 'DE' }),
                },
                {
                    key: 'kycManteca',
                    label: 'Approve KYC · Manteca · AR',
                    description:
                        'Binds to MANTECA_TEST_ACTIVE_USER_ID (pre-provisioned ACTIVE sandbox user). Manteca sandbox has no synthetic-activation endpoint.',
                    run: () =>
                        call('kycManteca', '/dev/cheats/approve-kyc', { userId, provider: 'manteca', country: 'AR' }),
                },
                {
                    key: 'kycSumsub',
                    label: 'Create Sumsub applicant',
                    description: 'Real Sumsub sandbox applicant. Seeds user_kyc_verifications row.',
                    run: () =>
                        call('kycSumsub', '/dev/cheats/approve-kyc', { userId, provider: 'sumsub', country: 'US' }),
                },
            ],
        },
        {
            title: 'Card',
            actions: [
                {
                    key: 'fundRainCollateral',
                    label: 'Fund me $5 Rain USDCR (collateral)',
                    description:
                        'Real on-chain transfer of Rain testnet USDCR (RAIN_TOKEN_ADDRESS) from harness EOA → my SA. Different ERC-20 from the Peanut wallet USDC — card spend reads/transfers this token, so the SA must hold it for card flows to work end-to-end.',
                    run: () =>
                        call('fundRainCollateral', '/dev/cheats/fund-rain-collateral', {
                            userId,
                            amountMicros: '5000000',
                        }),
                },
                {
                    key: 'resetCard',
                    label: 'Reset card → re-walk activation flow',
                    description:
                        "Resets the user's Rain cards so /card returns to the application screen. Use between activation-funnel iterations. KYC + ledger + wallet state untouched.",
                    run: async () => {
                        await call('resetCard', '/dev/cheats/reset-card', { userId })
                        await refreshWhoami()
                    },
                },
            ],
        },
        {
            title: 'Badges — waitlist gate testing',
            actions: [
                {
                    key: 'promptGrantBadge',
                    label: 'Prompt: grant any badge code',
                    description:
                        'Type any badge code (BETA_TESTER, CARD_PIONEER, FOUNDER_HOUSE, SUPPORT_SURVIVOR, …). Useful for testing the badge-modal styling without restarting the user.',
                    run: async () => {
                        openPrompt({
                            key: 'promptGrantBadge',
                            title: 'Grant a badge',
                            label: 'Badge code',
                            endpoint: '/dev/cheats/grant-badge',
                            bodyKey: 'code',
                            defaultValue: 'CARD_PIONEER',
                        })
                    },
                },
            ],
        },
        {
            title: 'Bridge — granular impersonator',
            actions: [
                {
                    key: 'completeBridgeOnramp',
                    label: 'Prompt: complete a specific Bridge ONRAMP',
                    description:
                        'Pastes intent or transfer id. Use the Auto-complete preset instead unless targeting one transfer.',
                    run: async () => {
                        openPrompt({
                            key: 'completeBridgeOnramp',
                            title: 'Complete Bridge onramp',
                            label: 'Intent or transfer ID',
                            endpoint: '/dev/cheats/complete-bridge-onramp',
                            bodyKey: 'intentOrTransferId',
                        })
                    },
                },
                {
                    key: 'completeBridgeOfframp',
                    label: 'Prompt: complete a specific Bridge OFFRAMP',
                    description: 'Same as above but for offramps.',
                    run: async () => {
                        openPrompt({
                            key: 'completeBridgeOfframp',
                            title: 'Complete Bridge offramp',
                            label: 'Intent or transfer ID',
                            endpoint: '/dev/cheats/complete-bridge-offramp',
                            bodyKey: 'intentOrTransferId',
                        })
                    },
                },
                {
                    key: 'failBridge',
                    label: 'Prompt: fail a Bridge transfer',
                    description: 'Drives a transfer to terminal error. Pasting intent or transfer id.',
                    run: async () => {
                        openPrompt({
                            key: 'failBridge',
                            title: 'Fail Bridge transfer',
                            label: 'Intent or transfer ID',
                            endpoint: '/dev/cheats/fail-bridge-transfer',
                            bodyKey: 'intentOrTransferId',
                            asksForReason: true,
                        })
                    },
                },
            ],
        },
        {
            title: 'State',
            actions: [
                {
                    key: 'refreshWhoami',
                    label: 'Refresh state panel',
                    description: 'Re-runs whoami. Auto-runs after every preset, but here for ad-hoc.',
                    run: async () => {
                        await refreshWhoami()
                    },
                },
                {
                    key: 'reset',
                    label: 'Reset my provider state',
                    description:
                        'Wipes my Bridge/Manteca customer ids, KYC verifications, and ledger intents. Keeps passkey + user row. Useful when a previous run left bad state.',
                    run: async () => {
                        setIsResetOpen(true)
                    },
                },
            ],
        },
    ]

    return (
        <DevPageShell title="Debug" description={DEBUG_DESCRIPTION} width="prose">
            <div className="space-y-4">
                <Card className="p-3 font-mono text-body-xs">
                    <Card.Title>User</Card.Title>
                    <div>
                        <b>user_id:</b> <code>{userId}</code>
                    </div>
                    <div>
                        <b>username:</b> <code>{username ?? '(unset)'}</code>
                    </div>
                    <div>
                        <b>api:</b> <code>{PEANUT_API_URL}</code>
                    </div>
                    {whoami && (
                        <>
                            <div className="mt-2 text-label-l">Live state (whoami)</div>
                            <div>
                                <b>bridgeKyc:</b> <code>{whoami.bridgeKycStatus ?? '(none)'}</code>{' '}
                                {whoami.hasBridgeCustomerId ? 'customer: yes' : 'customer: no'}
                            </div>
                            <div>
                                <b>manteca:</b> {whoami.hasMantecaUserId ? 'user_id bound' : 'no user_id'}
                            </div>
                            <div>
                                <b>kycVerifications:</b>{' '}
                                <code>
                                    {whoami.kycVerifications?.length
                                        ? whoami.kycVerifications
                                              .map((v: any) => `${v.provider}=${v.status}`)
                                              .join(', ')
                                        : '(none)'}
                                </code>
                            </div>
                            <div>
                                <b>walletAddresses:</b>{' '}
                                <code className="break-all">
                                    {whoami.walletAddresses?.length ? whoami.walletAddresses.join(', ') : '(none)'}
                                </code>
                            </div>
                        </>
                    )}
                </Card>

                {sections.map((section) => (
                    <Section key={section.title} title={section.title}>
                        <div className="space-y-2">
                            {section.actions.map((a) => {
                                const r = results[a.key]
                                const isBusy = busy === a.key
                                return (
                                    <Card key={a.key} className="p-3">
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex-1">
                                                <div className="font-mono text-label-l">{a.label}</div>
                                                <div className="text-body-xs text-foreground-secondary">
                                                    {a.description}
                                                </div>
                                            </div>
                                            <Button
                                                variant="primary"
                                                size="small"
                                                onClick={a.run}
                                                disabled={busy !== null}
                                            >
                                                {isBusy ? 'running…' : 'run'}
                                            </Button>
                                        </div>
                                        {r && (
                                            <Callout
                                                className="mt-2"
                                                priority={r.ok ? 'success' : 'error'}
                                                title={r.ok ? `Completed in ${r.ms}ms` : `Failed after ${r.ms}ms`}
                                            >
                                                <pre className="max-h-48 overflow-auto font-mono text-body-xs leading-tight break-words whitespace-pre-wrap">
                                                    {JSON.stringify(r.raw, null, 2)}
                                                </pre>
                                            </Callout>
                                        )}
                                    </Card>
                                )
                            })}
                        </div>
                    </Section>
                ))}

                <Section title="Shortcuts" className="pt-4">
                    <div className="flex flex-col gap-4 font-mono text-body-xs">
                        <div>
                            <LinkButton href="/home">/home</LinkButton> — check balance + activity
                        </div>
                        <div>
                            <LinkButton href="/history">/history</LinkButton> — full activity feed
                        </div>
                        <div>
                            <LinkButton href="/add-money">/add-money</LinkButton> — Bridge onramp instructions (after
                            KYC)
                        </div>
                        <div>
                            <LinkButton href={`${PEANUT_API_URL}/dev/ledger/history?userId=${userId}`} external icon>
                                ledger history (raw JSON)
                            </LinkButton>
                        </div>
                        <div className="pt-2 text-foreground-secondary">
                            All actions also fire <code>console.log</code>. Open DevTools to follow along.
                        </div>
                    </div>
                </Section>
            </div>

            <ActionModal
                visible={Boolean(promptRequest)}
                onClose={() => setPromptRequest(null)}
                tone="info"
                title={promptRequest?.title ?? 'Enter debug value'}
                content={
                    <div className="flex flex-col gap-3">
                        <Field label={promptRequest?.label}>
                            <BaseInput value={promptValue} onChange={(event) => setPromptValue(event.target.value)} />
                        </Field>
                        {promptRequest?.asksForReason && (
                            <Field label="Reason">
                                <BaseInput
                                    value={promptReason}
                                    onChange={(event) => setPromptReason(event.target.value)}
                                />
                            </Field>
                        )}
                    </div>
                }
                ctas={[
                    {
                        text: 'Run action',
                        variant: 'primary',
                        disabled: !promptValue.trim(),
                        onClick: submitPrompt,
                    },
                ]}
                tertiaryCta={{ text: 'Cancel', onClick: () => setPromptRequest(null) }}
            />

            <ActionModal
                visible={isResetOpen}
                onClose={() => setIsResetOpen(false)}
                tone="attention"
                title="Reset provider state?"
                description="This removes your provider IDs, KYC verifications, and ledger intents. Your passkey and user account stay."
                ctas={[
                    {
                        text: 'Reset state',
                        variant: 'primary',
                        onClick: async () => {
                            setIsResetOpen(false)
                            await call('reset', '/dev/cheats/reset-user', { userId })
                            await refreshWhoami()
                        },
                    },
                ]}
                tertiaryCta={{ text: 'Cancel', onClick: () => setIsResetOpen(false) }}
            />
        </DevPageShell>
    )
}
