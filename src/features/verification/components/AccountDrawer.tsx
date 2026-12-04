'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { ProviderRow } from '@/components/Provider/ProviderRow'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import type { WorkingRouteKind } from '@/features/add-money/workingRoute'
import type { ActionSummaryKey } from '@/features/kyc-features/actionSummary'
import type { StatusWord } from '@/features/kyc-features/report'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'
import { waitIsLate } from '../waitIsLate'
import { DrawerStatusHeader } from './DrawerStatusHeader'

/** The words the one-account drawer has a body for (spec 5.2); the others open their own screens. */
export type AccountDrawerWord = Extract<
    StatusWord,
    'getting_ready' | 'under_review' | 'action_needed' | 'not_approved' | 'closed'
>

export function isAccountDrawerWord(word: StatusWord | null): word is AccountDrawerWord {
    return (
        word === 'getting_ready' ||
        word === 'under_review' ||
        word === 'action_needed' ||
        word === 'not_approved' ||
        word === 'closed'
    )
}

/**
 * One account that waits, asks for a step, was refused or was closed (spec 5.2). Copy says "our provider"; the
 * provider's name is the one detail line, with its (?) sheet.
 */
export function AccountDrawer({
    open,
    onClose,
    title,
    word,
    providerId,
    addressStep,
    postalStep = false,
    actionSummary,
    reasonCode,
    since,
    workingRoute,
    onStep,
    onOtherWays,
    onContactSupport,
}: {
    open: boolean
    onClose: () => void
    title: string
    word: AccountDrawerWord
    providerId: ProviderId
    /** the step is the proof of address */
    addressStep: boolean
    /** the step is the Bridge postal code correction */
    postalStep?: boolean
    /** one-line action summary fallback when `reasonCode` has no catalog sentence */
    actionSummary?: ActionSummaryKey | null
    /** the account's reason code: a step the provider names (a tax ID, a new ID) reads as its own line */
    reasonCode?: string
    /** the report's `since`: when the wait last changed; a week without change offers support */
    since?: string
    /** the one add-money route that works for this user now (crypto deposit, or enabled local rail) */
    workingRoute?: WorkingRouteKind
    onStep: () => void
    onOtherWays: () => void
    onContactSupport: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tAction = useTranslations('verification.actionSummary')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    const late = (word === 'getting_ready' || word === 'under_review') && waitIsLate(since)
    const wait = late ? tRoot('verification.late.body') : t('nothingToDo')
    const tIdentity = useTranslations('identity')
    // A step the provider names gets its catalog line, so the person knows what to have ready (journey bet B5).
    // The postal code needs no sentence: its button says it ("Correct postal code").
    const reasonKey = reasonCodeKey(reasonCode)
    const stepBody = addressStep
        ? t('proofOfAddressBody')
        : !postalStep
          ? reasonKey
              ? tIdentity(reasonKey)
              : actionSummary
                ? tAction(actionSummary)
                : null
          : null
    const body = {
        getting_ready: `${t('settingUp')} ${wait}`,
        under_review: late
            ? `${t('reviewing')} ${tRoot('verification.late.body')}`
            : `${t('reviewing')} ${t('reviewTypicalWait')} ${t('nothingToDo')}`,
        action_needed: stepBody,
        not_approved: t('refusedBody'),
        // the Closed pill says it, and Contact support is the one way on; a sentence would break the word budget
        closed: null,
    }[word]

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-account-drawer">
                    <DrawerStatusHeader title={title} word={word} />
                    {body && <p className="text-body-m text-foreground-primary">{body}</p>}
                    <Card position="solo" className="px-4 py-0">
                        <ProviderRow label="accountProvider" providerId={providerId} nested />
                    </Card>
                    {word === 'not_approved' && !workingRoute && (
                        <div>
                            <LinkButton onClick={onOtherWays}>{t('otherWays')}</LinkButton>
                        </div>
                    )}
                    {late && !(word === 'under_review' && workingRoute) && (
                        <div>
                            <LinkButton onClick={onContactSupport}>{tRoot('verification.late.messageUs')}</LinkButton>
                        </div>
                    )}
                    {word === 'action_needed' ? (
                        <>
                            <Button variant="primary" className="w-full" onClick={onStep}>
                                {addressStep
                                    ? tRoot('kyc.supplement.proofOfAddressCta')
                                    : postalStep
                                      ? tRoot('depositAccounts.postalCorrection.title')
                                      : t('stepCta')}
                            </Button>
                            <div className="mt-2 flex justify-center">
                                <LinkButton onClick={onClose}>{t('notNow')}</LinkButton>
                            </div>
                        </>
                    ) : word === 'not_approved' && workingRoute ? (
                        <>
                            <Button
                                variant="primary"
                                className="w-full"
                                onClick={onOtherWays}
                                data-testid="account-drawer-working-route"
                            >
                                {tRoot('addMoney.workingRoute.primary', { kind: workingRoute })}
                            </Button>
                            <div className="mt-2 flex justify-center">
                                <LinkButton onClick={onContactSupport}>{tCommon('contactSupport')}</LinkButton>
                            </div>
                        </>
                    ) : word === 'under_review' && workingRoute ? (
                        <>
                            <Button
                                variant="primary"
                                className="w-full"
                                onClick={onOtherWays}
                                data-testid="account-drawer-working-route"
                            >
                                {tRoot('addMoney.workingRoute.primary', { kind: workingRoute })}
                            </Button>
                            {late && (
                                <div className="mt-2 flex justify-center">
                                    <LinkButton onClick={onContactSupport}>
                                        {tRoot('verification.late.messageUs')}
                                    </LinkButton>
                                </div>
                            )}
                        </>
                    ) : word === 'not_approved' || word === 'closed' ? (
                        <>
                            <Button variant="primary" className="w-full" onClick={onContactSupport}>
                                {tCommon('contactSupport')}
                            </Button>
                            {word === 'closed' && workingRoute && (
                                <div className="mt-2 flex justify-center">
                                    <LinkButton onClick={onOtherWays}>
                                        {tRoot('addMoney.workingRoute.instead', { kind: workingRoute })}
                                    </LinkButton>
                                </div>
                            )}
                        </>
                    ) : (
                        <Button variant="primary" className="w-full" onClick={onClose}>
                            {tCommon('gotIt')}
                        </Button>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
