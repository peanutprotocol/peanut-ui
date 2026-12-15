'use client'

/** The /dev/kyc-gate body. Loaded only behind DEV_TOOLS_ENABLED: see the route. */

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { parseAsString, useQueryState } from 'nuqs'
import DevPageShell from '@/app/(mobile-ui)/dev/_components/DevPageShell'
import { Callout } from '@/components/0_Bruddle/Callout'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { KycGateIntro } from '@/components/Setup/redesign/KycGate/KycGateIntro'
import { VerifyStartIntro } from '@/components/Setup/redesign/VerifyStart/VerifyStartIntro'
import { formatGateUsd, kycGateMode } from '@/features/paperwork-verification/kycGate'
import { KYC_GATE_PREVIEW_STATES, type KycGatePreviewState } from './states'

const noop = () => {}

function State({ state }: { state: KycGatePreviewState }) {
    const t = useTranslations('setupRedesign.kycGate')
    if (state.screen === 'gate')
        return <KycGateIntro gate={state.gate} dismiss={state.dismiss ?? 'link'} onContinue={noop} onLater={noop} />
    return (
        <VerifyStartIntro
            controlScreen="steps-overview"
            questions
            done={t(`${kycGateMode(state.gate)}.doneRow`, { amount: formatGateUsd(state.gate.requiredUsd) })}
            onVerify={noop}
            onLater={noop}
        />
    )
}

export default function KycGatePreview() {
    const [id] = useQueryState('state', parseAsString)
    if (!id)
        return (
            <DevPageShell
                title="ID check gate"
                description="The gate before the first ID check: both variants of the A/B test, every state."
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
