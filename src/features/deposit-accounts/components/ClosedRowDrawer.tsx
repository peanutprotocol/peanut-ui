'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { useAuth } from '@/context/authContext'
import { useModalsContext } from '@/context/ModalsContext'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { findPixRoute, pixRefusalCopy } from '@/features/pix/pixRoute.utils'
import { usePixRouteRefusalLine } from '@/features/pix/usePixRouteRefusalLine'
import { useResidenceDoor } from '@/hooks/useResidenceDoor'
import { useResidenceRestrictions } from '@/hooks/useResidenceRestrictions'
import { useTranslations } from 'next-intl'
import { DRAWER_CLOSE_MS } from '../drawer'
import type { ClosedRow } from '../hubRows'
import { DEPOSIT_RAILS } from '../rails'
import type { DepositCorridor } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { kycFeatureRefusalCopy } from '@/utils/kyc-feature-outcome.utils'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import { buildContactSupportMessage } from '@/utils/contact-support.utils'
import { identityRejection, rejectionSupportMessage } from '@/utils/identity-rejection.utils'
import type { WorkingRouteKind } from '@/features/add-money/workingRoute'
import { CorridorFlag } from './CorridorFlag'

/** the residence-gated corridors' own copy, keyed by corridor */
const RESIDENCE_COPY = {
    PIX_BR: 'corridors.PIX_BR',
    BANK_TRANSFER_AR: 'corridors.BANK_TRANSFER_AR',
} as const

/**
 * Why a row cannot be used, and the one thing that changes it where one exists.
 *
 * No row on the money screens is a dead end (Hugo, 2026-09-24): a rail the user
 * cannot use stays in the list, sorts last, and a tap opens this drawer with the
 * specific reason. Support is offered only where a person can change the answer.
 * It mirrors `CorridorGateDrawer`, which explains the rows that can be unblocked.
 */
export function ClosedRowDrawer({
    closed,
    onClose,
    returnTo,
    onPayQr,
    onRetry,
    heldAccounts = [],
    onOpenAccount,
    workingRoute,
}: {
    /** the tapped row and why it is closed; null keeps the drawer shut */
    closed: ClosedRow | null
    onClose: () => void
    /** where Back from the residence screen lands, when the residence door is offered */
    returnTo?: string
    onPayQr?: () => void
    /** reads the accounts again, for a row the backend could not check */
    onRetry?: () => void
    /** the accounts the user holds: at the limit they are the way to add money */
    heldAccounts?: DepositCorridor[]
    /** opens a held account's details */
    onOpenAccount?: (corridor: DepositCorridor) => void
    /** One add-money route that works for this user right now (local rail or crypto). */
    workingRoute?: { kind: WorkingRouteKind; onOpen: () => void }
}) {
    const { t } = useDepositAccountCopy()
    const tCommon = useTranslations('common')
    const tRoot = useTranslations()
    const tAccounts = useTranslations('profile.unlockPayments')
    const tKyc = useTranslations('kyc')
    const tIdentity = useTranslations('identity')
    const { openSupportWithMessage } = useModalsContext()
    const restrictions = useResidenceRestrictions()
    const { capabilities } = useCapabilities()
    const pixRefusalLine = usePixRouteRefusalLine()
    const { user } = useAuth()
    // For a US residence the only card geo rule is rain.us-state; a pending change elsewhere can be the refusal.
    const residences = [user?.residence?.verified?.country, user?.residence?.declared?.country].filter(Boolean)
    const livesInUs =
        residences.length > 0 && residences.every((country) => ['US', 'USA'].includes(country!.toUpperCase()))
    const { identity } = useIdentityVerification()
    const residenceDoor = useResidenceDoor()

    const content = closed ? drawerContent(closed) : null

    function drawerContent(row: ClosedRow): {
        title: string
        body?: string
        /** absent where the held accounts are the way on */
        cta?: { label: string; act?: () => void }
        /** the held accounts, each opening its details */
        accounts?: DepositCorridor[]
        /** a tertiary link under the primary */
        link?: { label: string; act: () => void }
        /** optional second tertiary link when both residence update and support stay available */
        extraLink?: { label: string; act: () => void }
    } {
        const routeCta = workingRoute
            ? { label: tRoot('addMoney.workingRoute.primary', { kind: workingRoute.kind }), act: workingRoute.onOpen }
            : undefined
        switch (row.kind) {
            case 'residence': {
                const base = RESIDENCE_COPY[row.corridor]
                return {
                    title: t(`${base}.residenceTitle`),
                    // paying a QR code or a Pix key needs no residence, so that way stays open
                    body: `${t(`${base}.residenceRequired`)} ${t(`${base}.qrPay`)}`,
                    cta: { label: residenceDoor.label, act: () => residenceDoor.open(returnTo) },
                    link: onPayQr ? { label: t('details.qrPayCta'), act: onPayQr } : undefined,
                }
            }
            case 'not-offered': {
                const support = {
                    label: tCommon('contactSupport'),
                    // English on purpose: it is for the support agent, not the user
                    act: () => openSupportWithMessage(`Account not offered: ${row.corridor}`),
                }
                return {
                    title: t('list.badgeNotOffered'),
                    body: t('list.notOfferedBody', { currency: DEPOSIT_RAILS[row.corridor].currency }),
                    cta: routeCta ?? support,
                    link: routeCta ? support : undefined,
                }
            }
            // names card issuing only where the residence closes the card too:
            // a banking-only residence keeps its card (the Accounts note, ui#3506)
            case 'restricted-country':
                return {
                    title: t('list.badgeNotOffered'),
                    body: tAccounts(restrictions.card ? 'bankNotAvailableNote' : 'bankOnlyNotAvailableNote'),
                    cta: routeCta ?? { label: tCommon('gotIt') },
                }
            // the provider's own refusal, worded as the currency refusal screen words it (TASK-24969)
            case 'refused': {
                const key = reasonCodeKey(row.reason)
                return {
                    title: t('list.badgeNotOffered'),
                    body:
                        row.reason === 'bridge_region_unavailable' && row.currency
                            ? t('list.regionUnavailableBody', { currency: row.currency })
                            : key
                              ? tIdentity(key)
                              : tKyc(kycFeatureRefusalCopy(row.reason), { feature: tKyc('documents.bank') }),
                    cta: routeCta ?? { label: tCommon('gotIt') },
                }
            }
            // the route's own reason (an outage, the rollout, a pause), as the Pix pages word it; a refusal
            // only support can lift offers support with the reason, as the Pix page does
            case 'pix-route': {
                const reason = findPixRoute(capabilities.routes, 'deposit')?.reason
                const kind = pixRefusalCopy(reason)
                const support =
                    kind === 'rejected' || kind === 'setup-failed'
                        ? {
                              label: tCommon('contactSupport'),
                              act: () =>
                                  openSupportWithMessage(
                                      buildContactSupportMessage({ reason, userId: user?.user?.userId })
                                  ),
                          }
                        : undefined
                return {
                    title: t('list.badgeNotOffered'),
                    body: pixRefusalLine(reason),
                    cta: routeCta ?? support ?? { label: tCommon('gotIt') },
                    link: routeCta ? support : undefined,
                }
            }
            case 'card-restricted':
                return {
                    title: t('list.badgeNotOffered'),
                    body:
                        row.reason === 'geo-blocked'
                            ? tAccounts(livesInUs ? 'cardNotAvailableStateNote' : 'cardNotAvailableNote')
                            : reasonCodeKey(row.reason)
                              ? tIdentity(reasonCodeKey(row.reason)!)
                              : tKyc(kycFeatureRefusalCopy(row.reason), { feature: tKyc('documents.card') }),
                    cta: { label: tCommon('gotIt') },
                }
            // the claim step's limit title, so the two cannot drift. The accounts already held are how
            // money comes in, so they lead and support follows (TASK-25508); with none to list, only
            // support can change it
            case 'account-limit': {
                const title = t('gate.limitTitle', { count: row.limit })
                const support = {
                    label: tCommon('contactSupport'),
                    // English on purpose: it is for the support agent, not the user
                    act: () => openSupportWithMessage(`Account limit reached (${row.limit})`),
                }
                return heldAccounts.length > 0 && onOpenAccount
                    ? { title, body: t('gate.limitBodyHeld'), accounts: heldAccounts, link: support }
                    : { title, cta: support }
            }
            // the API cannot tell a region refusal from "not opened yet", so the
            // drawer names both: support can check, and a move is one tap away
            case 'not-offered-here': {
                const support = {
                    label: tCommon('contactSupport'),
                    // English on purpose: it is for the support agent, not the user
                    act: () => openSupportWithMessage(`Account not offered: ${row.corridor}`),
                }
                const residenceLink = { label: residenceDoor.label, act: () => residenceDoor.open(returnTo) }
                return {
                    title: t('gate.blockedTitle', { currency: DEPOSIT_RAILS[row.corridor].currency }),
                    body: t('list.notOfferedHereBody'),
                    cta: routeCta ?? support,
                    link: residenceLink,
                    extraLink: routeCta ? support : undefined,
                }
            }
            // a residence rule, not something support can change: the one fix is
            // a move, and the residence row is where that is said
            case 'residence-restricted':
                return {
                    title: t('gate.blockedTitle', { currency: DEPOSIT_RAILS[row.corridor].currency }),
                    body: t('list.residenceRestrictedBody', { currency: DEPOSIT_RAILS[row.corridor].currency }),
                    cta: routeCta ?? { label: tCommon('gotIt') },
                    link: { label: residenceDoor.label, act: () => residenceDoor.open(returnTo) },
                }
            // nothing about the user: the corridor is not open to them yet
            case 'not-open':
                return {
                    title: t('list.notOpenTitle'),
                    body: t('list.notOpenBody', { currency: DEPOSIT_RAILS[row.corridor].currency }),
                    cta: routeCta ?? { label: tCommon('gotIt') },
                }
            case 'paused': {
                const currency = DEPOSIT_RAILS[row.corridor].currency
                // our payment partner's request holds only this user's deposits; support takes the answer
                if (row.pauseReason === 'information-request') {
                    const support = {
                        label: tCommon('contactSupport'),
                        // English on purpose: it is for the support agent, not the user
                        act: () =>
                            openSupportWithMessage(`Deposits paused, information request to answer: ${row.corridor}`),
                    }
                    return {
                        title: t('list.railPausedTitle', { currency }),
                        body: t('list.informationRequestPausedBody'),
                        cta: routeCta ?? support,
                        link: routeCta ? support : undefined,
                    }
                }
                const support = {
                    label: tCommon('contactSupport'),
                    // English on purpose: it is for the support agent, not the user
                    act: () => openSupportWithMessage(`Accounts paused: ${row.corridor}`),
                }
                return {
                    title: t('list.railPausedTitle', { currency }),
                    body: t('list.railPausedBody', { currency }),
                    // held accounts are paused too, so a holder may well have questions
                    cta: routeCta ?? support,
                    link: routeCta ? support : undefined,
                }
            }
            case 'residence-missing':
                return {
                    title: tAccounts('residence.unknown'),
                    body: t('list.residenceMissingBody', { currency: DEPOSIT_RAILS[row.corridor].currency }),
                    cta: { label: residenceDoor.label, act: () => residenceDoor.open(returnTo) },
                }
            // the provider preview failed: say so, blame nothing, and read again
            case 'unchecked':
                return {
                    title: t('list.uncheckedTitle', { currency: DEPOSIT_RAILS[row.corridor].currency }),
                    body: t('list.uncheckedBody'),
                    cta: { label: t('list.errorRetry'), act: onRetry },
                }
            // the Home "Verification issue" card's words and its support prefill
            // the Home "Verification issue" card's words: why it failed and the way on
            case 'identity-rejected': {
                const reason = row.reason ?? identity.reason
                const rejection = identityRejection({
                    rejectLabels: identity.rejectLabels,
                    reason,
                    retryable: false,
                })
                const support = rejection.support
                return {
                    title: tRoot((rejection.titleKey ?? 'home.activation.verificationIssue.title') as never),
                    body: tRoot(rejection.descriptionKey as never),
                    cta: {
                        label: tCommon('contactSupport'),
                        act: () =>
                            openSupportWithMessage(
                                support
                                    ? rejectionSupportMessage(
                                          support,
                                          tRoot(support.messageKey as never),
                                          reason,
                                          user?.user?.userId
                                      )
                                    : buildContactSupportMessage({ reason, userId: user?.user?.userId })
                            ),
                    },
                }
            }
            case 'verification-down':
                return {
                    title: tAccounts('degraded.title'),
                    body: tAccounts('degraded.body'),
                    cta: { label: tCommon('gotIt') },
                }
        }
    }

    return (
        <Drawer open={!!closed} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="pb-4" data-testid="closed-row-drawer">
                {content && (
                    <div className="flex flex-col items-center text-center">
                        <IconBubble icon="globe-lock" color="gray" className="mb-4" />
                        <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                            <DrawerTitle data-testid="closed-row-title">{content.title}</DrawerTitle>
                            {content.body && <DrawerDescription>{content.body}</DrawerDescription>}
                        </DrawerHeader>
                        <div className="mt-6 flex w-full flex-col items-center gap-6">
                            {content.accounts && (
                                <ListGroup className="w-full text-left">
                                    {content.accounts.map((corridor) => (
                                        <ListItem
                                            key={corridor}
                                            leading={<CorridorFlag iso2={DEPOSIT_RAILS[corridor].flagIso2} />}
                                            title={DEPOSIT_RAILS[corridor].currency}
                                            chevron
                                            onClick={() => {
                                                onClose()
                                                setTimeout(() => onOpenAccount?.(corridor), DRAWER_CLOSE_MS)
                                            }}
                                            data-testid={`limit-held-${corridor}`}
                                        />
                                    ))}
                                </ListGroup>
                            )}
                            {content.cta && (
                                <Button
                                    variant="primary"
                                    className="w-full"
                                    onClick={() => {
                                        onClose()
                                        // the next sheet opens once this one has slid out
                                        const act = content.cta?.act
                                        if (act) setTimeout(act, DRAWER_CLOSE_MS)
                                    }}
                                >
                                    {content.cta.label}
                                </Button>
                            )}
                            {content.link && (
                                <LinkButton
                                    onClick={() => {
                                        onClose()
                                        setTimeout(content.link!.act, DRAWER_CLOSE_MS)
                                    }}
                                >
                                    {content.link.label}
                                </LinkButton>
                            )}
                            {content.extraLink && (
                                <LinkButton
                                    onClick={() => {
                                        onClose()
                                        setTimeout(content.extraLink!.act, DRAWER_CLOSE_MS)
                                    }}
                                >
                                    {content.extraLink.label}
                                </LinkButton>
                            )}
                        </div>
                    </div>
                )}
            </DrawerContent>
        </Drawer>
    )
}
