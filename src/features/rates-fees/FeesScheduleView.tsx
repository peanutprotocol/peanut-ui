'use client'

import { useLocale, useTranslations } from 'next-intl'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { DataRowGroup } from '@/components/0_Bruddle/DataRowGroup'
import DocsLink from '@/components/Global/DocsLink'
import { CHAIN_REGISTRY } from '@/constants/chainRegistry.consts'
import { formatAmountNumber } from '@/utils/currency'
import { formatFeePercent } from '@/utils/fee-percent'
import type { FxFeeSchedule } from '@/utils/fx.utils'
import { FeesSection } from './FeesSection'
import { formatMoneyFee, getMonthlyFreeUsd, getPctFee, getSmallPayout, usdPayoutFees } from './rates-fees.utils'

/** The local rails the list groups on one $0 row, in this order. */
const FREE_LOCAL_ROW_IDS = ['gbp-fps', 'mxn-spei', 'cop-local', 'ars-local'] as const

interface FeesScheduleViewProps {
    schedule: FxFeeSchedule
    /** Whether `schedule` is the API's present answer. Without it the card section states no price for payments. */
    source: 'api' | 'loading' | 'unavailable'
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

export function FeesScheduleView({ schedule, source }: FeesScheduleViewProps) {
    const t = useTranslations('exchangeRate.fees')
    const tStatus = useTranslations('verification.status')
    const tWithdraw = useTranslations('withdraw.bank')
    const locale = useLocale()

    const byId = new Map(schedule.bankTransfers.map((row) => [row.id, row]))
    // a paused rail starts no transfer, so its row says Paused, not a fee
    const feeOrPaused = (id: string, fee: string) => (byId.get(id)?.paused ? tStatus('paused') : fee)
    const usdFees = usdPayoutFees(schedule, locale)
    const usdPctFee = getPctFee(schedule, 'USD', 'withdraw')
    const usdFreeMonthly = getMonthlyFreeUsd(schedule, 'USD', 'withdraw')
    const smallPayout = getSmallPayout(schedule, 'USD', 'withdraw')
    const eurSepaFee = formatMoneyFee(byId.get('eur-sepa')?.flatFee ?? '0', '€', locale)
    const localRows = FREE_LOCAL_ROW_IDS.flatMap((id) => {
        const row = byId.get(id)
        return row ? [row] : []
    })
    // a paused rail starts no transfer, so the list leaves it out
    const openLocalCurrencies = localRows.filter((row) => !row.paused).map((row) => row.currency)
    // Peanut's fee on euros coming in; absent while it is off
    const eurDepositPctFee = byId.get('eur-sepa')?.depositPctFee
    const pixBrRaw = Number(byId.get('brl-pix-br')?.flatFee ?? '0.75')
    const pixBrFee = `R$\u00a0${formatAmountNumber(pixBrRaw, 2, 2, locale)}`

    const bankTransfersInfo = [
        usdPctFee !== null &&
            usdFreeMonthly > 0 &&
            t('notes.usdFreeMonthly', {
                free: formatMoneyFee(String(usdFreeMonthly), '$', locale),
                percent: formatFeePercent(usdPctFee * 100),
            }),
        t('notes.bankTransfers'),
    ]
        .filter(Boolean)
        .join(' ')

    const { peanutPaymentFeePct, paymentFeeUsd, currencyFeePct, currencyFeePeanutPct } = schedule.card
    const cardHasFee = !!paymentFeeUsd || !!currencyFeePct
    const cardInfo =
        source === 'api' && currencyFeePct && currencyFeePeanutPct
            ? t('notes.cardCurrencyFee', {
                  visa: formatFeePercent((Number(currencyFeePct) - Number(currencyFeePeanutPct)) * 100),
                  peanut: formatFeePercent(Number(currencyFeePeanutPct) * 100),
              })
            : t('notes.cardVisa')

    const excludedFromQuotedList = new Set([
        'ARBITRUM',
        ...schedule.crypto.networkFeeWithdrawals.map((row) => row.chain.toUpperCase()),
    ])
    const quotedChainsPreview = buildQuotedChainsPreview(excludedFromQuotedList)

    return (
        <div className="flex flex-col gap-4">
            <FeesSection title={t('sections.bankTransfers')} info={bankTransfersInfo}>
                {/* one group: same day and wire come on top of the first price */}
                <DataRowGroup>
                    <DataRow label={t('rows.usdToBank')} value={feeOrPaused('usd-ach-out', usdFees.ach)} />
                    <div className="pl-4">
                        {usdFees.sameDayExtra && (
                            <DataRow
                                label={tWithdraw('speedSameDayTitle')}
                                value={feeOrPaused('usd-ach-same-day-out', usdFees.sameDayExtra)}
                            />
                        )}
                        {usdFees.wireExtra && (
                            <DataRow
                                label={tWithdraw('speedWireTab')}
                                value={feeOrPaused('usd-wire-out', usdFees.wireExtra)}
                            />
                        )}
                    </div>
                </DataRowGroup>
                {eurDepositPctFee && !byId.get('eur-sepa')?.paused ? (
                    <>
                        <DataRow label={t('rows.eurSepaIn')} value={formatFeePercent(Number(eurDepositPctFee) * 100)} />
                        <DataRow label={t('rows.eurSepaOut')} value={eurSepaFee} />
                    </>
                ) : (
                    <DataRow label="EUR · SEPA" value={feeOrPaused('eur-sepa', eurSepaFee)} />
                )}
                {openLocalCurrencies.length > 0 && <DataRow label={openLocalCurrencies.join(' · ')} value="$0" />}
                <DataRow wrapLabel label={t('rows.brlPixBr')} value={pixBrFee} />
                {smallPayout && (
                    <DataRow
                        wrapLabel
                        label={t('rows.smallPayoutBanks', {
                            amount: formatMoneyFee(String(smallPayout.belowUsd), '$', locale),
                        })}
                        value={`+${formatMoneyFee(String(smallPayout.feeUsd), '$', locale)}`}
                    />
                )}
            </FeesSection>

            <FeesSection title={t('sections.card')} info={cardInfo}>
                <DataRow label={t('rows.cardIssuance')} value="$0" />
                {source !== 'unavailable' && (
                    <DataRow
                        label={t('rows.cardPayments')}
                        value={
                            cardHasFee ? formatMoneyFee(paymentFeeUsd ?? '0', '$', locale) : `${peanutPaymentFeePct}%`
                        }
                        loading={source === 'loading'}
                    />
                )}
                {source === 'api' && currencyFeePct && (
                    <DataRow
                        label={t('rows.cardOtherCurrency')}
                        value={`+${formatFeePercent(Number(currencyFeePct) * 100)}`}
                    />
                )}
            </FeesSection>

            {/* a deposit fee depends on the network, so it has no flat row */}
            <FeesSection
                title={t('sections.crypto')}
                info={t('notes.cryptoNetworks', { networks: quotedChainsPreview })}
            >
                <DataRow label="Arbitrum" value="$0" />
                <DataRow label={t('rows.cryptoL2Withdrawals')} value={t('rows.cryptoL2Quoted')} />
                {schedule.crypto.networkFeeWithdrawals.map((row) => (
                    <DataRow
                        key={row.chain}
                        label={CHAIN_DISPLAY_NAMES[row.chain.toUpperCase()] ?? row.chain}
                        value={formatCryptoNetworkFee(row.flatFeeUsd, row.pctFee)}
                    />
                ))}
            </FeesSection>

            <div className="pt-1 text-center">
                <DocsLink href="/en/help/fees-pricing" className="text-body-xs text-foreground-secondary underline">
                    {t('fullScheduleLink')}
                </DocsLink>
            </div>
        </div>
    )
}
