'use client'

import { useTranslations } from 'next-intl'
import { Card } from '@/components/0_Bruddle/Card'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import Badge from '@/components/Global/Badges/Badge'
import { AddMoneyMethodList } from '@/features/add-money/AddMoneyMethodList'
import type { FeatureReportEntry } from '@/types/capabilities'
import { twMerge } from '@/utils/tw'
import { useKycControl } from '../analytics'
import type { FollowUpStep } from '../followUps'
import { useInsetColor } from '../useInsetColor'
import { BankRefusalNotice } from './BankRefusalNotice'

const SCREEN_HEIGHT = 'min-h-[calc(100dvh_-_var(--safe-top)_-_var(--safe-bottom))]'

/**
 * Where a first-time ID check ends once approved (TASK-25133, Kushagra's proposal): the ways to add money, with
 * what a feature still asks for above them. The screen id stays `id-confirmed`, which the funnels read.
 */
export function IdVerifiedScreen({
    followUps,
    bankRefusal,
    returnTo,
    onFollowUp,
    onLater,
}: {
    /** the steps a feature still asks for (followUps.ts), each a row above the ways to add money */
    followUps: readonly FollowUpStep[]
    /** bank accounts a provider refused for good: said above the rows */
    bankRefusal?: FeatureReportEntry | null
    /** where a deposit started from a row goes back to */
    returnTo: string
    onFollowUp: (followUp: FollowUpStep) => void
    onLater: () => void
}) {
    const t = useTranslations('kyc.paperworkVerification')
    const tRoot = useTranslations()
    useInsetColor(false)
    const control = useKycControl('id-confirmed')
    return (
        <div
            className={twMerge('flex w-full flex-col gap-6 bg-background-page px-6 pt-4 pb-6', SCREEN_HEIGHT)}
            data-testid="verify-verified"
        >
            <Card className="items-center gap-3 bg-background-brand px-4 pt-7 pb-6 text-center">
                <Badge status="completed" customText={tRoot('kyc.verified')} />
                <h1 className="text-heading-m text-balance text-foreground-primary">{t('verified.title')}</h1>
            </Card>
            {bankRefusal && <BankRefusalNotice refusal={bankRefusal} />}
            {followUps.length > 0 && (
                <ListGroup>
                    {followUps.map((followUp) => (
                        <ListItem
                            key={followUp.label}
                            title={t(`steps.followUp.${followUp.label}`)}
                            body={tRoot(followUp.note)}
                            bodyWrap
                            chevron
                            data-testid={`verify-follow-up-${followUp.label}`}
                            onClick={() => {
                                control.track('follow_up', 'tap', followUp.label)
                                onFollowUp(followUp)
                            }}
                        />
                    ))}
                </ListGroup>
            )}
            <AddMoneyMethodList returnTo={returnTo} onSelect={(method) => control.track('add_money', 'tap', method)} />
            <div className="mt-auto flex justify-center pt-2">
                <LinkButton
                    onClick={() => {
                        control.track('later', 'tap')
                        onLater()
                    }}
                    data-testid="verify-verified-later"
                >
                    {tRoot('common.maybeLater')}
                </LinkButton>
            </div>
        </div>
    )
}
