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
    feature,
    providerId,
    addressStep,
    postalStep = false,
    actionSummary,
    reasonCode,
    refusalKey,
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
    /** a bank account, or a local transfer (ARS, BRL): the bank review wording is not true of a transfer */
    feature: 'bank' | 'local'
    providerId: ProviderId
    /** the step is the proof of address */
    addressStep: boolean
    /** the step is the Bridge postal code correction */
    postalStep?: boolean
    /** one-line action summary fallback when `reasonCode` has no catalog sentence */
    actionSummary?: ActionSummaryKey | null
    /** the account's reason code: a step the provider names (a tax ID, a new ID) reads as its own line */
    reasonCode?: string
    /** a refusal's own line (`refusalReasonKey`); without one the provider did not approve the account */
    refusalKey?: string
    /** the report's `since`: when the wait last changed; a week without change offers support */
    since?: string
    /** the one add-money route that works for this user now (crypto deposit, or enabled local rail) */
    workingRoute?: { kind: WorkingRouteKind; onOpen: () => void }
    onStep: () => void
    onOtherWays: () => void
    onContactSupport: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tAction = useTranslations('verification.actionSummary')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    const late = (word === 'getting_ready' || word === 'under_review') && waitIsLate(since)
    // a review has no set time, so it offers the working route; "Nothing to do for now." would contradict that button
    const reviewOffersRoute = word === 'under_review' && !!workingRoute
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
        under_review: [
            feature === 'bank' ? t('bankReviewing') : t('reviewing'),
            reviewOffersRoute && !late ? null : wait,
            // a review can take days, and people deleted their account to retry it (Dec 19 China wave)
            feature === 'bank' ? tRoot('depositAccounts.gate.reviewDeleteNote') : null,
        ]
            .filter(Boolean)
            .join(' '),
        action_needed: stepBody,
        not_approved: refusalKey ? tRoot(refusalKey as never) : t('refusedBody'),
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
                        {/* Provider help uses a separate portal. Reset it when its parent closes. */}
                        <ProviderRow
                            key={open ? 'open' : 'closing'}
                            label="accountProvider"
                            providerId={providerId}
                            nested
                        />
                    </Card>
                    {word === 'not_approved' && !workingRoute && (
                        <div>
                            <LinkButton onClick={onOtherWays}>{t('otherWays')}</LinkButton>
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
                        <div className="flex flex-col gap-3">
                            <Button variant="primary" className="w-full" onClick={onContactSupport}>
                                {tCommon('contactSupport')}
                            </Button>
                            <Button
                                variant="secondary"
                                className="w-full"
                                onClick={workingRoute.onOpen}
                                data-testid="account-drawer-working-route"
                            >
                                {tRoot('addMoney.workingRoute.primary', { kind: workingRoute.kind })}
                            </Button>
                        </div>
                    ) : reviewOffersRoute && workingRoute ? (
                        <Button
                            variant="primary"
                            className="w-full"
                            onClick={workingRoute.onOpen}
                            data-testid="account-drawer-working-route"
                        >
                            {tRoot('addMoney.workingRoute.primary', { kind: workingRoute.kind })}
                        </Button>
                    ) : word === 'not_approved' || word === 'closed' ? (
                        <Button variant="primary" className="w-full" onClick={onContactSupport}>
                            {tCommon('contactSupport')}
                        </Button>
                    ) : (
                        <Button variant="primary" className="w-full" onClick={onClose}>
                            {tCommon('gotIt')}
                        </Button>
                    )}
                    {/* the support link sits under the button, as every tertiary does (design.md, tertiary CTA) */}
                    {late && (
                        <div className="mt-2 flex justify-center">
                            <LinkButton onClick={onContactSupport}>{tRoot('verification.late.messageUs')}</LinkButton>
                        </div>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
