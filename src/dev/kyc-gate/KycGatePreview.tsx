'use client'

/** The /dev/kyc-gate body. Loaded only behind DEV_TOOLS_ENABLED: see the route. */

import Link from 'next/link'
import { parseAsString, useQueryState } from 'nuqs'
import DevPageShell from '@/app/(mobile-ui)/dev/_components/DevPageShell'
import { Callout } from '@/components/0_Bruddle/Callout'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { KycGateOnVerify } from '@/components/Setup/redesign/KycGate/KycGateOnVerify'
import { KycGateUnlockedOnVerify } from '@/components/Setup/redesign/KycGate/KycGateUnlockedOnVerify'
import { KYC_GATE_PREVIEW_STATES, type KycGatePreviewState } from './states'

const noop = () => {}

function State({ state }: { state: KycGatePreviewState }) {
    if (state.screen === 'flow') return <KycGateOnVerify gate={state.gate} onExit={noop} />
    if (state.screen === 'checkout')
        return (
            // /dev strips the app shell's inset; an app page keeps it, so the checkout gets it back here
            <div className="min-h-dvh bg-background-page p-4">
                <KycGateOnVerify gate={state.gate} onExit={noop} initialCheckout />
            </div>
        )
    return <KycGateUnlockedOnVerify gate={state.gate} onVerify={noop} onExit={noop} />
}

export default function KycGatePreview() {
    const [id] = useQueryState('state', parseAsString)
    if (!id)
        return (
            <DevPageShell
                title="ID check gate"
                description="The gate before the account is unlocked: both arms of the test, every state."
                width="prose"
            >
                {Object.entries(KYC_GATE_PREVIEW_STATES).map(([stateId, state]) => (
                    <Link key={stateId} href={`/dev/kyc-gate?state=${stateId}`}>
                        <ListItem
                            leading={<IconBubble icon="docs" size="s" color="gray" />}
                            title={state.name}
                            body={stateId}
                            chevron
                        />
                    </Link>
                ))}
            </DevPageShell>
        )
    const state = KYC_GATE_PREVIEW_STATES[id]
    if (!state)
        return (
            <Callout priority="error" className="m-4">
                Unknown state: {id}
            </Callout>
        )
    return <State state={state} />
}
