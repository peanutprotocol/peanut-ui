'use client'

import { useTranslations } from 'next-intl'
import { Card } from '@/components/0_Bruddle/Card'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import Badge from '@/components/Global/Badges/Badge'
import { AddMoneyMethodList } from '@/features/add-money/AddMoneyMethodList'
import { twMerge } from '@/utils/tw'
import { useKycControl } from '../analytics'
import type { FollowUpLabel, FollowUpStep } from '../followUps'
import { useInsetColor } from '../useInsetColor'

const SCREEN_HEIGHT = 'min-h-[calc(100dvh_-_var(--safe-top)_-_var(--safe-bottom))]'

/**
 * A bank document or the bank's own check makes the bank row read "Action needed", and the row opens
 * the step (spec 9.4 default), so it is not a row of its own here. The card's steps and the bank's
 * terms stay above the rows.
 */
const ON_THE_BANK_ROW: ReadonlySet<FollowUpLabel> = new Set(['bankDocument', 'bankCheck'])

/**
 * Where a first-time ID check ends once approved (TASK-25133, Kushagra's proposal): the ways to add money, with
 * what a feature still asks for above them. A refused or waiting bank account is the bank row's pill. The
 * screen id stays `id-confirmed`, which the funnels read.
 */
export function IdVerifiedScreen({
    followUps: allFollowUps,
    returnTo,
    onFollowUp,
    onLater,
}: {
    /** the steps a feature still asks for (followUps.ts), each a row above the ways to add money */
    followUps: readonly FollowUpStep[]
    /** where a deposit started from a row goes back to */
    returnTo: string
    onFollowUp: (followUp: FollowUpStep) => void
    onLater: () => void
}) {
    const t = useTranslations('kyc.paperworkVerification')
    const tRoot = useTranslations()
    useInsetColor(false)
    const control = useKycControl('id-confirmed')
    const followUps = allFollowUps.filter((followUp) => !ON_THE_BANK_ROW.has(followUp.label))
    return (
        <div
            className={twMerge('flex w-full flex-col gap-6 bg-background-page px-6 pt-4 pb-6', SCREEN_HEIGHT)}
            data-testid="verify-verified"
        >
            <Card className="items-center gap-3 bg-background-brand px-4 pt-7 pb-6 text-center">
                <Badge status="completed" customText={tRoot('kyc.verified')} />
                <h1 className="text-heading-m text-balance text-foreground-primary">{t('verified.title')}</h1>
            </Card>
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
            <AddMoneyMethodList
                returnTo={returnTo}
                identityVerified
                onSelect={(method) => control.track('add_money', 'tap', method)}
            />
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
