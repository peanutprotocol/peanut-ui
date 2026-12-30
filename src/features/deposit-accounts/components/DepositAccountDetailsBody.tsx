'use client'

import { Accordion } from '@/components/0_Bruddle/Accordion'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { useBridgeProviderId } from '@/hooks/useBridgeProviderId'
import { instructionRows } from '../instructionRows'
import type { DepositAccountView, DepositRail } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { DepositDetailsCard } from './DepositDetailsCard'
import { DepositDetailsSkeleton } from './DepositDetailsSkeleton'
import { DepositLimitsAccordionItem } from './DepositLimitsAccordionItem'

/**
 * One account's details as its holder reads them: heading, the numbers (or
 * their skeleton while the provider opens the account) and "Limits and fees",
 * closed, with every rule in it. The details screen
 * and the card's add-money drawer both render it, so the two never disagree.
 * The caller owns the revoked and timed-out states, which have no details.
 * The drawer names the account in its own title, so it drops the heading here.
 */
export function DepositAccountDetailsBody({
    rail,
    account,
    userName,
    withHeading = true,
}: {
    rail: DepositRail
    account: DepositAccountView
    /** the name a payer reads when the account is NOT in the user's own name */
    userName: string
    withHeading?: boolean
}) {
    const { t, rowLabels, railLabels, accountRailName, ruleLines } = useDepositAccountCopy()
    const bridgeProviderId = useBridgeProviderId()

    const provisioning = account.status === 'provisioning'
    // The heading names this account's own rails, so the card does not repeat them.
    const rows = account.instructions
        ? instructionRows(account.instructions, rowLabels, railLabels).filter((row) => row.key !== 'accepts')
        : []
    const rules = ruleLines(account.matching, account.rules, userName)

    return (
        <div className="flex flex-col gap-6">
            {withHeading ? (
                <TitleBlock
                    size="s"
                    title={t('details.heading', {
                        currency: rail.currency,
                        rail: accountRailName(rail.corridor, account.instructions),
                    })}
                    description={provisioning ? t('details.provisioning') : undefined}
                />
            ) : (
                provisioning && <p className="text-body-m text-foreground-secondary">{t('details.provisioning')}</p>
            )}

            {provisioning ? (
                <DepositDetailsSkeleton rows={rail.detailRowCount} />
            ) : (
                <>
                    <div className="flex flex-col gap-2">
                        <DepositDetailsCard
                            rows={rows}
                            providerId={rail.provider === 'bridge' ? bridgeProviderId : null}
                        />
                        {/* it belongs to the reference in the card: without it a transfer is not matched */}
                        {account.instructions?.depositMessage && (
                            <p className="text-body-xs text-foreground-secondary">{t('details.referenceRequired')}</p>
                        )}
                    </div>

                    {/* Everything a holder reads once and a payer never needs
                        stays one tap away, so the numbers are the screen. */}
                    <Accordion type="single" collapsible>
                        <DepositLimitsAccordionItem
                            rail={rail}
                            rules={rules}
                            paymentRails={account.instructions?.paymentRails ?? []}
                        />
                    </Accordion>
                </>
            )}
        </div>
    )
}
