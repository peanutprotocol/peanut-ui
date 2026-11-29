'use client'

import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import Badge from '@/components/Global/Badges/Badge'
import { useAddMoneyReadiness } from './useAddMoneyReadiness'
import { addMoneyMethodHref, type AddMoneyPickerMethod, type BankRowState, type LocalRowState } from './addMoneyMethods'
import { splitLastUsed } from './lastUsedAddMethod'
import { DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import { CorridorFlag } from '@/features/deposit-accounts/components/CorridorFlag'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import type { StatusWord } from '@/features/kyc-features/report'
import {
    useVerificationDrawer,
    type DrawerSubject,
    type VerificationDrawer,
} from '@/features/verification/verificationDrawerParams'
import { withReturnTo } from '@/utils/return-to.utils'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import type { ReactNode } from 'react'

const ARS_RAIL = DEPOSIT_RAILS.BANK_TRANSFER_AR
/** today's claim screen for the US dollar account the bank row offers (spec 5.2: no new consent drawer) */
const USD_CLAIM_PATH = `/add-money?method=bank&step=claim&corridor=${DEPOSIT_RAILS.ACH_US.corridor}`

/** A row whose account asks for a step: a local transfer by its currency, or the bank row. */
export type StepSubject = 'ARS' | 'BRL' | 'bank'

/**
 * What a row does on a tap: opens a page, opens a verification drawer, starts the step its account asks for, or
 * nothing while it gets ready.
 */
type RowTap = { href: string } | { drawer: VerificationDrawer; subject?: DrawerSubject } | { step: StepSubject } | null

interface Row {
    title: string
    body?: string
    word?: StatusWord | null
    icon: ReactNode
    tap: RowTap
}

/**
 * The Add rows, in the order the methods resolve: ARS leads for a resident of Argentina, and Pix where the
 * route offers it on Avenia. The Add picker, Home's Add drawer and the page after the ID check show these
 * rows; each row says where its account stands in the six words of the verification screens (TASK-25133,
 * spec 6.5).
 */
export function AddMoneyMethodList({
    returnTo,
    bankReturnTo = returnTo,
    identityVerified,
    testIdPrefix = 'add-money-method',
    lastUsed,
    onSelect,
    onLeave,
    onStep,
}: {
    /** where the deposit a row opens goes back to */
    returnTo: string
    /** the bank hub's own origin; the picker passes its origin, because the hub shares the picker's path */
    bankReturnTo?: string | null
    /** the screen knows the ID check passed (the page after it), before the user is read again */
    identityVerified?: boolean
    testIdPrefix?: string
    /** the stored method of the last completed deposit and its pill's words (Home's Add drawer): that row leads */
    lastUsed?: { method: unknown; label: string }
    onSelect?: (method: AddMoneyPickerMethod) => void
    /** runs before a row opens a page or a drawer: Home closes its own drawer first */
    onLeave?: () => Promise<unknown>
    /** an "Action needed" row starts its step at once (the page after the ID check), not the drawer before it */
    onStep?: (subject: StepSubject) => void
}) {
    const t = useTranslations('addMoney.methods')
    const tStatus = useTranslations('verification.status')
    const tRoot = useTranslations()
    // titles and icons only: a row's second line is its state (spec 6.5)
    const methodRows: Record<AddMoneyPickerMethod, { title: string; icon: ReactNode }> = {
        ars: { title: ARS_RAIL.currency, icon: <CorridorFlag iso2={ARS_RAIL.flagIso2} /> },
        pix: { title: t('pix'), icon: <IconBubble {...CONCEPT_ICONS.pix} size="s" /> },
        bank: { title: t('bankTransfer'), icon: <IconBubble {...CONCEPT_ICONS.bank} size="s" /> },
        crypto: { title: t('crypto'), icon: <IconBubble {...CONCEPT_ICONS.crypto} size="s" /> },
    }
    const router = useRouter()
    const verificationDrawer = useVerificationDrawer()
    const back = (href: string, to: string | null | undefined) => (to ? withReturnTo(href, to) : href)
    const { pickerMethods, isLoading, residenceIso2s, rows, standingEnabled } = useAddMoneyReadiness(
        false,
        true,
        identityVerified
    )
    // Hold the rows until the methods resolve: ARS or Pix would otherwise appear above a row the user may
    // already be tapping (Aleks, 26 Nov, TASK-25444)
    if (isLoading) {
        // as many placeholders as rows to come (design.md, skeletons): ARS needs a residence in Argentina and
        // Pix mostly goes to residents of Brazil, so they get three rows and anybody else two
        const placeholders = residenceIso2s.some((iso2) => iso2 === 'AR' || iso2 === 'BR') ? 3 : 2
        return (
            <ListGroup aria-busy data-testid="add-money-methods-loading">
                {Array.from({ length: placeholders }, (_, index) => (
                    <ListItem
                        key={index}
                        leading={<div className="size-8 animate-pulse rounded-full bg-background-skeleton" />}
                        title={<div className="h-4 w-32 animate-pulse rounded bg-background-skeleton" />}
                        body={<div className="h-4 w-48 animate-pulse rounded bg-background-skeleton" />}
                        chevron
                    />
                ))}
            </ListGroup>
        )
    }

    /** A local transfer: Not set up as its line, a pill for every other state but Available (spec 6.5). */
    const localRow = (state: LocalRowState, method: 'ars' | 'pix', currency: 'ARS' | 'BRL'): Row => {
        const { title, icon } = methodRows[method]
        const href = addMoneyMethodHref(method, returnTo, bankReturnTo)
        if (state.beforeIdCheck)
            return { title, icon, body: t('afterIdCheck'), tap: { drawer: 'after-id-check', subject: currency } }
        switch (state.word) {
            case 'not_set_up':
                return { title, icon, body: tStatus('notSetUp'), tap: { href } }
            case 'getting_ready':
                return {
                    title,
                    icon,
                    body: tRoot('kyc.progress.accountReviewNotification'),
                    word: state.word,
                    tap: null,
                }
            case 'action_needed':
                return {
                    title,
                    icon,
                    word: state.word,
                    tap: onStep ? { step: currency } : { drawer: 'account', subject: currency },
                }
            case 'under_review':
            case 'not_approved':
                return { title, icon, word: state.word, tap: { drawer: 'account', subject: currency } }
            default:
                return { title, icon, tap: { href } }
        }
    }

    const bankRow = (state: BankRowState): Row => {
        const { title, icon } = methodRows.bank
        const hub = addMoneyMethodHref('bank', returnTo, bankReturnTo)
        switch (state.kind) {
            case 'before-id-check':
                return {
                    title: t('openUsdAccount'),
                    body: t('afterIdCheck'),
                    icon,
                    tap: { drawer: 'after-id-check', subject: 'bank' },
                }
            case 'not-asked': {
                // without standing accounts there is no account to claim: the hub's one-time transfer is today's flow
                const claim = back(USD_CLAIM_PATH, bankReturnTo)
                return {
                    title: t('openUsdAccount'),
                    body: t('openUsdAccountBody'),
                    icon,
                    tap: { href: standingEnabled ? claim : hub },
                }
            }
            case 'works':
                return { title, body: state.currencies.join(', '), icon, tap: { href: hub } }
            case 'status':
                return {
                    title: state.usd ? t('usdAccount') : t('bankAccount'),
                    body: state.word === 'getting_ready' ? tRoot('kyc.progress.accountReviewNotification') : undefined,
                    word: state.word,
                    icon,
                    tap:
                        state.word === 'getting_ready'
                            ? null
                            : state.word === 'action_needed' && onStep
                              ? { step: 'bank' }
                              : { drawer: 'accounts' },
                }
            case 'unknown':
                return { title, icon, tap: { href: hub } }
        }
    }

    const rowFor = (method: AddMoneyPickerMethod): Row => {
        switch (method) {
            case 'ars':
                return localRow(rows.ars, 'ars', 'ARS')
            case 'pix':
                return localRow(rows.pix, 'pix', 'BRL')
            case 'bank':
                return bankRow(rows.bank)
            case 'crypto':
                return {
                    title: methodRows.crypto.title,
                    icon: methodRows.crypto.icon,
                    tap: { href: addMoneyMethodHref('crypto', returnTo, bankReturnTo) },
                }
        }
    }

    const open = (key: AddMoneyPickerMethod, tap: NonNullable<RowTap>) => {
        onSelect?.(key)
        if ('step' in tap) onStep?.(tap.step)
        else if ('drawer' in tap) {
            // one URL holds both: the verification drawer opens while the caller closes its own
            void verificationDrawer.open(tap.drawer, tap.subject)
            void onLeave?.()
        } else if (onLeave) void onLeave().then(() => router.push(tap.href))
        else router.push(tap.href)
    }

    const { lastUsed: lead, others } = splitLastUsed(pickerMethods, lastUsed?.method)

    return (
        <ListGroup>
            {(lead ? [lead, ...others] : others).map((key) => {
                const row = rowFor(key)
                const tap = row.tap
                // one pill per row: a state outranks "Last used", which is neutral, a fact with no tone (design.md)
                const pill = row.word ? (
                    <StatusPill word={row.word} />
                ) : key === lead && lastUsed ? (
                    <Badge status="neutral" customText={lastUsed.label} />
                ) : undefined
                return (
                    <ListItem
                        key={key}
                        title={row.title}
                        body={row.body}
                        bodyWrap
                        leading={row.icon}
                        trailing={pill}
                        chevron={!!tap}
                        data-testid={`${testIdPrefix}-${key}`}
                        onClick={tap ? () => open(key, tap) : undefined}
                    />
                )
            })}
        </ListGroup>
    )
}
