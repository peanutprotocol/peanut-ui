'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { type IconName } from '@/components/Global/Icons/Icon'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { useTranslations } from 'next-intl'
import { reasonCodeKey, refusalTitleKey } from '@/constants/capability-reason-labels.consts'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import type { WorkingRouteKind } from '@/features/add-money/workingRoute'
import type { DepositGateView } from '../depositGate'
import type { DepositRail } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'

const TITLES = {
    support: 'gate.blockedTitle',
    'accept-tos': 'gate.tosTitle',
    'provide-email': 'gate.emailTitle',
    none: 'gate.waitTitle',
    verify: 'gate.verifyTitle',
    'resume-id': 'gate.verifyTitle',
    'account-limit': 'gate.limitTitle',
    'pending-review': 'gate.reviewTitle',
    'finish-review': 'gate.finishReviewTitle',
    'finish-review-support': 'gate.finishReviewTitle',
    'provider-review': 'gate.finishReviewTitle',
    'provide-address': 'gate.addressTitle',
    'address-retry': 'gate.addressRetryTitle',
    'address-in-review': 'gate.addressReviewTitle',
} as const

const BODIES = {
    none: 'gate.waitBody',
    'provide-email': 'gate.emailBody',
    // The title and the button already say it: one document to read and
    // agree to. The identity sentence that used to sit here was about a
    // different step (konrad review, 2026-09-23).
    'accept-tos': null,
    // Support is offered to users who are already verified: a terminal
    // rejection, or a block the backend could not explain. The identity
    // sentence is false for both.
    support: 'gate.blockedBody',
    verify: 'gate.verifyBody',
    'resume-id': 'gate.verifyBody',
    'id-in-review': null,
    'account-limit': 'gate.limitBody',
    'pending-review': 'gate.reviewBody',
    'finish-review': 'gate.finishReviewBody',
    'finish-review-support': 'gate.finishReviewSupportBody',
    'provider-review': 'gate.providerReviewBody',
    'provide-address': 'gate.addressBody',
    'address-retry': 'gate.addressRetryBody',
    'address-in-review': 'gate.addressReviewBody',
} as const

const LABELS = {
    'accept-tos': 'gate.tosCta',
    'provide-email': 'gate.emailCta',
    support: 'gate.supportCta',
    verify: 'gate.verifyCta',
    // "Continue", the Verification screen's word for an ID check left part way
    'resume-id': null,
    'id-in-review': null,
    none: 'details.unavailableCta',
    // The same shared support entry point, and the same label, as every other
    // screen that offers a person — never a second wording for one door.
    'account-limit': 'gate.supportCta',
    'pending-review': 'gate.reviewCta',
    'finish-review': 'gate.finishReviewCta',
    'finish-review-support': 'gate.supportCta',
    'provider-review': 'gate.finishReviewCta',
    'provide-address': 'gate.addressCta',
    'address-retry': 'gate.addressRetryCta',
    // a wait on Sumsub, on Add money and the Accounts page alike: the shared "Got it" closes it
    'address-in-review': null,
} as const

/** the picture each reason gets; the default says "closed to you", which a wait is not */
const ICONS = {
    none: 'clock',
    'pending-review': 'clock',
    'id-in-review': 'clock',
    'account-limit': 'peanut-support',
    'finish-review': 'user-id',
    'finish-review-support': 'peanut-support',
    'provider-review': 'user-id',
    'provide-address': 'home',
    'address-retry': 'home',
    'address-in-review': 'clock',
} as const

/** Reasons with nothing to press: the button closes the drawer, and the drawer updates by itself. */
const WAITS: ReadonlySet<string> = new Set(['none', 'pending-review', 'address-in-review', 'id-in-review'])

/** Refused/blocked gates where no bank action clears the block now: lead with a working add-money route instead of a dead end. Under-review / wait drawers keep action: none per design.md. */
const WORKING_ROUTE_ACTIONS: ReadonlySet<string> = new Set(['finish-review-support', 'support', 'residence-restricted'])

/**
 * A corridor the user cannot open yet, and the one thing that changes it.
 *
 * This used to be a banner over the whole list, which told a user holding two
 * working accounts to go and verify their identity. The gate belongs to the
 * corridor: the row stays tappable, and the tap opens this drawer with the
 * reason and the button that clears it.
 *
 * It is a drawer over the list rather than a page of its own: most reasons are
 * one sentence and one button, which left a full page half empty, and the list
 * the user tapped from stays mounted underneath (TASK-22762). Screens for an
 * account the user holds stay full pages.
 *
 * Each kind gets its own words and its own button, because they are not the
 * same problem: `pending` and `waiting-on-provider` are a wait with nothing to
 * press, `accept-tos` is a document to agree to, `provide-email` is one missing
 * address on an already-verified user, a terminal rejection needs a person, and
 * a provider review that waits on the user needs the provider's own hosted
 * check — identity verification cannot clear it.
 * The provider's own message wins over ours whenever it sent one — it knows why
 * it said no.
 */
export function CorridorGateDrawer({
    open,
    rail,
    notice,
    slotsHeld = 0,
    isActing = false,
    actFailed = false,
    onClose,
    onDismiss = onClose,
    onAct,
    onTopUp,
    workingRoute,
}: {
    open: boolean
    rail: DepositRail
    notice: NonNullable<DepositGateView['notice']>
    /** how many accounts the cap drawer says the user has — their own count, never a default */
    slotsHeld?: number
    /** the button's action is in flight */
    isActing?: boolean
    /** the button's action failed for a reason a retry may clear */
    actFailed?: boolean
    /** the wait button: back to the list underneath */
    onClose: () => void
    /** the user swiped or tapped the drawer away: back where they came from */
    onDismiss?: () => void
    onAct: () => void
    /**
     * The other way in: a transfer the user sends themselves on this same
     * rail. It needs no account, so it works while the account does not.
     * Absent where the corridor has no country live for it.
     */
    onTopUp?: () => void
    /** One add-money route that works for this user now, shown on in-review and refused gates. */
    workingRoute?: { kind: WorkingRouteKind; onOpen: () => void }
}) {
    const { t } = useDepositAccountCopy()
    const tCommon = useTranslations('common')
    const tIdentity = useTranslations('identity')
    const tKyc = useTranslations('kyc')
    const tRoot = useTranslations()
    // the sent ID check is reviewed: the words Home and the send gate use for that wait
    const idInReview = notice.action === 'id-in-review'
    const waiting = WAITS.has(notice.action)
    // A residence rule: nothing clears it, so the one button closes the drawer.
    // The UK rule keeps its own words (TASK-20729); every other residence gets
    // the country-neutral line (api#1738).
    const residence = notice.action === 'residence-restricted'
    const closesOnly = waiting || residence
    /*
     * At the account cap there is nothing to unblock: the user holds every
     * account we open for them, and support opening one more is a conversation,
     * not a deposit. The transfer they can send themselves is the thing that
     * moves money today, so it leads and support follows. Every other reason
     * keeps its own button first — those DO clear the block.
     */
    const topUpLeads = !!onTopUp && notice.action === 'account-limit'
    const workingRouteLeads = !onTopUp && !!workingRoute && WORKING_ROUTE_ACTIONS.has(notice.action)
    const bodyKey = notice.action === 'residence-restricted' ? undefined : BODIES[notice.action]
    const reasonKey = reasonCodeKey(notice.reasonCode)
    const reviewBody = idInReview
        ? tKyc('processingStatusValue')
        : residence
          ? notice.ukResidence
              ? tIdentity('reasons.uk_resident_blocked')
              : t('list.residenceRestrictedBody', { currency: rail.currency })
          : ((notice.reasonCode === 'bridge_region_unavailable'
                ? t('list.regionUnavailableBody', { currency: rail.currency })
                : reasonKey
                  ? tIdentity(reasonKey)
                  : notice.message) ??
            (topUpLeads ? t('gate.limitBodyTopUp') : bodyKey ? t(bodyKey, { currency: rail.currency }) : undefined))
    // A partner review can take days, and people deleted their account to retry it (Dec 19 China wave)
    const body =
        notice.action === 'pending-review' && reviewBody ? `${reviewBody} ${t('gate.reviewDeleteNote')}` : reviewBody
    // the app's ID-check words, not this namespace's
    const title =
        notice.action === 'id-in-review'
            ? tRoot('home.gettingStarted.documentsInReview')
            : notice.action === 'residence-restricted'
              ? notice.ukResidence
                  ? tKyc('initiate.titleRegionUnavailable')
                  : t('gate.blockedTitle', { currency: rail.currency })
              : t(refusalTitleKey(notice.reasonCode) ?? TITLES[notice.action], {
                    count: slotsHeld,
                    currency: rail.currency,
                })
    const labelKey = notice.action === 'residence-restricted' ? null : LABELS[notice.action]
    const label =
        notice.reasonCode === 'invalid_bank_postal_code' && rail.provider === 'bridge'
            ? t('postalCorrection.title')
            : labelKey
              ? t(labelKey)
              : notice.action === 'resume-id'
                ? tCommon('continue')
                : tCommon('gotIt')

    const actButton = (
        <Button
            variant="primary"
            className="w-full"
            loading={isActing}
            disabled={isActing}
            onClick={closesOnly ? onClose : onAct}
            data-testid={`corridor-gate-${notice.action}`}
        >
            {label}
        </Button>
    )
    const topUpButton = onTopUp ? (
        <Button
            variant={topUpLeads ? 'primary' : 'secondary'}
            className="w-full"
            onClick={onTopUp}
            data-testid="corridor-gate-top-up"
        >
            {t('gate.topUpCta')}
        </Button>
    ) : null

    const gateIcon = ICONS[notice.action as keyof typeof ICONS] as IconName | undefined

    return (
        <Drawer
            open={open}
            onOpenChange={(isOpen) => {
                if (!isOpen) onDismiss()
            }}
        >
            <DrawerContent className="pb-4" data-testid="corridor-gate-drawer">
                <div className="flex flex-col items-center text-center">
                    {/* a provider, or the address review, checks the request: the one Under review pill */}
                    {(notice.action === 'pending-review' || notice.action === 'address-in-review') && (
                        <div className="mb-4">
                            <StatusPill word="under_review" />
                        </div>
                    )}
                    <IconBubble
                        icon={gateIcon ?? 'globe-lock'}
                        // a wait is yellow; a residence rule is closed, gray like the
                        // hub's closed rows; every other reason has a button that
                        // clears it, so it is a way forward, blue (TASK-22761)
                        color={waiting ? 'yellow' : residence ? 'gray' : 'blue'}
                        className="mb-4"
                    />
                    <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                        <DrawerTitle>{title}</DrawerTitle>
                        {body && (
                            <DrawerDescription
                                data-testid={
                                    notice.reasonCode === 'requirements_in_review'
                                        ? 'kyc-supplement-in-review'
                                        : undefined
                                }
                            >
                                {body}
                            </DrawerDescription>
                        )}
                    </DrawerHeader>
                    {/* a flow-level failure, so a Callout: it carries role="alert"
                        and the button below is the retry */}
                    {actFailed && (
                        <Callout priority="error" className="mt-4 w-full" data-testid="corridor-gate-act-failed">
                            {t('gate.actFailed')}
                        </Callout>
                    )}
                    {topUpLeads ? (
                        // support is the escape here, not a second way to add
                        // money, so it is the tertiary LinkButton under the primary
                        <div className="mt-6 flex w-full flex-col items-center gap-6">
                            {topUpButton}
                            <LinkButton
                                onClick={onAct}
                                disabled={isActing}
                                data-testid={`corridor-gate-${notice.action}`}
                            >
                                {label}
                            </LinkButton>
                        </div>
                    ) : workingRouteLeads ? (
                        <div className="mt-6 flex w-full flex-col items-center gap-6">
                            <Button
                                variant="primary"
                                className="w-full"
                                onClick={workingRoute.onOpen}
                                data-testid="corridor-gate-working-route"
                            >
                                {tRoot('addMoney.workingRoute.primary', { kind: workingRoute.kind })}
                            </Button>
                            <LinkButton
                                onClick={closesOnly ? onClose : onAct}
                                disabled={isActing}
                                data-testid={`corridor-gate-${notice.action}`}
                            >
                                {label}
                            </LinkButton>
                        </div>
                    ) : (
                        <div className="mt-6 flex w-full flex-col gap-2">
                            {actButton}
                            {topUpButton}
                        </div>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
