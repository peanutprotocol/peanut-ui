'use client'

import { useTranslations } from 'next-intl'
import { Card } from '@/components/0_Bruddle/Card'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import {
    formatGateUsd,
    gatePercent,
    gateUsdLeft,
    kycGateMode,
    type KycGate,
} from '@/features/paperwork-verification/kycGate'

/**
 * The money facts under the gate's steps, one card per variant. Deposit: how much is in, the bar, and that
 * Peanut charges nothing; the same anatomy at $0 and part way, so the card never resizes. Fee: the receipt rows
 * of the one charge.
 */
export function KycGateCard({ gate }: { gate: KycGate }) {
    const t = useTranslations('setupRedesign.kycGate')
    const required = formatGateUsd(gate.requiredUsd)

    if (kycGateMode(gate) === 'fee')
        return (
            <Card className="divide-y divide-dashed divide-border-default px-4" data-testid="kyc-gate-card">
                <DataRow label={t('fee.coversLabel')} value={t('fee.coversValue')} />
                <DataRow label={t('fee.againLabel')} value={t('fee.againValue')} />
            </Card>
        )

    return (
        <Card className="gap-3 p-4" data-testid="kyc-gate-card">
            <div className="flex items-baseline justify-between gap-3">
                <span className="text-body-m-semibold text-foreground-primary">
                    {t('progress', { added: formatGateUsd(gate.depositedUsd), required })}
                </span>
                <span className="text-body-s text-foreground-secondary">
                    {t('toGo', { left: formatGateUsd(gateUsdLeft(gate)) })}
                </span>
            </div>
            <ProgressBar value={gatePercent(gate)} fillClassName="bg-background-icon-bubble-yellow" />
            <p className="text-body-xs text-balance text-foreground-secondary">{t('deposit.cardNote')}</p>
        </Card>
    )
}
