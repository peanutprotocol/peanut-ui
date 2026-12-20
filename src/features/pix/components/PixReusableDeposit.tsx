'use client'

import { useCallback, useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { Accordion } from '@/components/0_Bruddle/Accordion'
import { BulletList } from '@/components/0_Bruddle/BulletList'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import CopyToClipboard from '@/components/Global/CopyToClipboard'
import NavHeader from '@/components/Global/NavHeader'
import QRCodeWrapper from '@/components/Global/QRCodeWrapper'
import AvatarWithBadge from '@/components/Profile/AvatarWithBadge'
import { ProviderFinePrint } from '@/components/Provider/ProviderFinePrint'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useAuth } from '@/context/authContext'
import type { PixReusableDepositCode } from '@/services/pix'
import { formatBankAmount } from '@/utils/currency'
import { pixProviderId } from '@/utils/provider.utils'

type AvailableReusableCode = Extract<PixReusableDepositCode, { available: true }>

/** Never dump raw BCB cooperative lists inline; cap displayed bank names for readability. */
const MAX_DISPLAYED_BLOCKED_BANKS = 4

/**
 * Reusable zero-amount Pix deposit code (TASK-26157): the user scans or copies the full EMVCo
 * BR Code and picks the amount in their bank app. Viewing this screen opens no pending deposit
 * intent and shows no upfront quote — rate and fees appear once the Pix lands. Never displays
 * the provider's bare pooled Pix key.
 */
export function PixReusableDeposit({
    code,
    onBack,
    onUseFixedAmount,
}: {
    code: AvailableReusableCode
    onBack: () => void
    onUseFixedAmount: () => void
}) {
    const t = useTranslations('addMoney')
    const locale = useLocale()
    const tDeposit = useTranslations('pix.deposit')
    const { user } = useAuth()
    const providerId = pixProviderId(code.provider)

    const handleCopy = useCallback(() => {
        posthog.capture(ANALYTICS_EVENTS.DEPOSIT_DETAILS_COPIED, {
            field: 'br_code',
            method_type: code.provider,
            country: 'brazil',
        })
    }, [code.provider])

    const detailItems = useMemo(() => {
        const items: string[] = [
            tDeposit('reusableMinimum', {
                amount: formatBankAmount(code.minAmountBrl, 'BRL', locale),
            }),
        ]
        if (code.recipientName) {
            items.push(tDeposit('reusableRecipient', { name: code.recipientName }))
        }
        items.push(tDeposit('reusableRateNote'))
        if (code.blockedBanks.length > 0) {
            const uniqueNames = Array.from(
                new Set(code.blockedBanks.map((bank) => bank.name).filter((name): name is string => Boolean(name)))
            )
            const displayed = uniqueNames.slice(0, MAX_DISPLAYED_BLOCKED_BANKS)
            if (displayed.length === 0) {
                items.push(tDeposit('reusableBlockedBanksSome'))
            } else if (code.blockedBanks.length > displayed.length) {
                items.push(tDeposit('reusableBlockedBanksAndMore', { banks: displayed.join(', ') }))
            } else {
                items.push(tDeposit('reusableBlockedBanks', { banks: displayed.join(', ') }))
            }
        }
        return items
    }, [code.minAmountBrl, code.recipientName, code.blockedBanks, locale, tDeposit])

    return (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onBack} />
            <PageStack.Center>
                <QRCodeWrapper url={code.brCode} className="mx-auto max-w-[280px]" />

                <div className="flex flex-col gap-3">
                    <p className="text-center text-body-s text-foreground-secondary">{tDeposit('reusablePrompt')}</p>
                    <CopyToClipboard textToCopy={code.brCode} type="button" className="w-full" onCopy={handleCopy} />
                </div>

                {code.payerCpfMasked && (
                    <div className="flex items-center gap-2">
                        {user?.user?.fullName && <AvatarWithBadge name={user.user.fullName} size="s" />}
                        <p className="text-body-s text-foreground-secondary">
                            {tDeposit('ownCpf', { cpf: code.payerCpfMasked })}
                        </p>
                    </div>
                )}

                <Accordion type="single" collapsible variant="link">
                    <Accordion.Item value="details">
                        <Accordion.Trigger>{tDeposit('reusableDetailsTrigger')}</Accordion.Trigger>
                        <Accordion.Content>
                            <BulletList items={detailItems} />
                        </Accordion.Content>
                    </Accordion.Item>
                </Accordion>

                {/* mb-2 adds 8px onto PageStack's 24px gap -> 32px separation so LinkButton's
                    14px bottom hit-target overhang cannot overlap ProviderHelp's 14px top overhang. */}
                <div className="mb-2 flex justify-center">
                    <LinkButton onClick={onUseFixedAmount}>{tDeposit('useFixedAmount')}</LinkButton>
                </div>

                {providerId && <ProviderFinePrint providerId={providerId} />}
            </PageStack.Center>
        </PageStack>
    )
}
