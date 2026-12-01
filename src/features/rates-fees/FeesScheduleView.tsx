'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Card } from '@/components/0_Bruddle/Card'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import DocsLink from '@/components/Global/DocsLink'
import { CHAIN_REGISTRY } from '@/constants/chainRegistry.consts'
import { formatAmountNumber } from '@/utils/currency'
import { formatFeePercent } from '@/utils/fee-percent'
import type { FxFeeSchedule } from '@/utils/fx.utils'

interface FeesScheduleViewProps {
    schedule: FxFeeSchedule
}

const CHAIN_DISPLAY_NAMES: Readonly<Record<string, string>> = {
    ARBITRUM: 'Arbitrum',
    BASE: 'Base',
    OPTIMISM: 'Optimism',
    POLYGON: 'Polygon',
    BNB: 'BNB',
    GNOSIS: 'Gnosis',
    AVALANCHE: 'Avalanche',
    LINEA: 'Linea',
    MANTLE: 'Mantle',
    TEMPO: 'Tempo',
    SOLANA: 'Solana',
    TRON: 'Tron',
    ETHEREUM: 'Ethereum',
}

function formatMoneyFee(amountStr: string, symbol: string, locale: string): string {
    const n = Number(amountStr)
    if (!Number.isFinite(n) || n === 0) return `${symbol}0`
    const hasCents = Math.abs(n % 1) > 1e-6
    return `${symbol}${formatAmountNumber(n, hasCents ? 2 : 0, hasCents ? 2 : 0, locale)}`
}

function formatCryptoNetworkFee(flatFeeUsd: string, pctFee: string): string {
    return `$${flatFeeUsd} + ${formatFeePercent(Number(pctFee) * 100)}`
}

/**
 * Derive a clean representative list of quote-priced L2/other withdrawal chains
 * straight from `CHAIN_REGISTRY` (excluding Arbitrum and the fixed-fee networks),
 * so adding/removing a chain in the registry keeps the Fees tab honest.
 */
function buildQuotedChainsPreview(excludedChains: ReadonlySet<string>): string {
    const names: string[] = []
    for (const entry of CHAIN_REGISTRY) {
        if (!entry.rhinoName || !entry.withdraw) continue
        if (excludedChains.has(entry.rhinoName)) continue
        const key = entry.displayName ?? entry.rhinoName
        const label = CHAIN_DISPLAY_NAMES[key]
        if (label && !names.includes(label)) names.push(label)
    }
    return names.slice(0, 9).join(', ')
}

export function FeesScheduleView({ schedule }: FeesScheduleViewProps) {
    const t = useTranslations('exchangeRate.fees')
    const locale = useLocale()

    const byId = new Map(schedule.bankTransfers.map((row) => [row.id, row]))
    const usdAchFee = formatMoneyFee(byId.get('usd-ach-out')?.flatFee ?? '0', '$', locale)
    const usdWireFee = formatMoneyFee(byId.get('usd-wire-out')?.flatFee ?? '20.00', '$', locale)
    const eurSepaFee = formatMoneyFee(byId.get('eur-sepa')?.flatFee ?? '0', '€', locale)
    // Peanut's fee on euros coming in; absent while it is off
    const eurDepositPctFee = byId.get('eur-sepa')?.depositPctFee
    const pixBrRaw = Number(byId.get('brl-pix-br')?.flatFee ?? '0.75')
    const pixBrFee = `R$ ${formatAmountNumber(pixBrRaw, 2, 2, locale)}`

    const excludedFromQuotedList = new Set([
        'ARBITRUM',
        ...schedule.crypto.networkFeeWithdrawals.map((row) => row.chain.toUpperCase()),
    ])
    const quotedChainsPreview = buildQuotedChainsPreview(excludedFromQuotedList)

    return (
        <div className="flex flex-col gap-4">
            {/* Bank transfers & Pix */}
            <div className="flex flex-col gap-2">
                <h2 className="px-0.5 text-label-l text-foreground-primary">{t('sections.bankTransfers')}</h2>
                <Card className="divide-y divide-dashed divide-border-default px-4">
                    <DataRow label="USD · ACH / FedNow" value={usdAchFee} />
                    <DataRow label={t('rows.usdWireOut')} value={usdWireFee} />
                    {eurDepositPctFee ? (
                        <>
                            <DataRow
                                label={t('rows.eurSepaIn')}
                                value={formatFeePercent(Number(eurDepositPctFee) * 100)}
                            />
                            <DataRow label={t('rows.eurSepaOut')} value={eurSepaFee} />
                        </>
                    ) : (
                        <DataRow label="EUR · SEPA" value={eurSepaFee} />
                    )}
                    <DataRow label="GBP · MXN · COP · ARS" value="$0" />
                    <DataRow label={t('rows.brlPixBr')} value={pixBrFee} />
                </Card>
                <p className="px-0.5 text-body-xs text-foreground-secondary">
                    {t('notes.bankTransfers', { wireFee: usdWireFee, pixFee: pixBrFee })}
                </p>
            </div>

            {/* Peanut Card (Visa) */}
            <div className="flex flex-col gap-2">
                <h2 className="px-0.5 text-label-l text-foreground-primary">{t('sections.card')}</h2>
                <Card className="divide-y divide-dashed divide-border-default px-4">
                    <DataRow label={t('rows.cardIssuance')} value="$0" />
                    <DataRow label={t('rows.cardPayments')} value={`${schedule.card.peanutPaymentFeePct}%`} />
                </Card>
                <p className="px-0.5 text-body-xs text-foreground-secondary">{t('notes.cardVisa')}</p>
            </div>

            {/* Crypto withdrawals: a deposit fee depends on the network, so it has no flat row */}
            <div className="flex flex-col gap-2">
                <h2 className="px-0.5 text-label-l text-foreground-primary">{t('sections.crypto')}</h2>
                <Card className="divide-y divide-dashed divide-border-default px-4">
                    <DataRow label="Arbitrum" value="$0" />
                    <DataRow label={t('rows.cryptoL2Withdrawals')} value={t('rows.cryptoL2Quoted')} />
                    {schedule.crypto.networkFeeWithdrawals.map((row) => (
                        <DataRow
                            key={row.chain}
                            label={CHAIN_DISPLAY_NAMES[row.chain.toUpperCase()] ?? row.chain}
                            value={formatCryptoNetworkFee(row.flatFeeUsd, row.pctFee)}
                        />
                    ))}
                </Card>
                <p className="px-0.5 text-body-xs text-foreground-secondary">
                    {t('notes.cryptoNetworks', { networks: quotedChainsPreview })}
                </p>
            </div>

            <div className="pt-1 text-center">
                <DocsLink href="/en/help/fees-pricing" className="text-body-xs text-foreground-secondary underline">
                    {t('fullScheduleLink')}
                </DocsLink>
            </div>
        </div>
    )
}
