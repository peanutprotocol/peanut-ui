'use client'

import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import Badge from '@/components/Global/Badges/Badge'
import { useAddMoneyReadiness } from './useAddMoneyReadiness'
import {
    addMoneyMethodHref,
    isBlockedOrReviewWord,
    type AddMoneyPickerMethod,
    type BankRowState,
    type LocalRowState,
} from './addMoneyMethods'
import { splitLastUsed } from './lastUsedAddMethod'
import { DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import { CorridorFlag } from '@/features/deposit-accounts/components/CorridorFlag'
import type { ActionSummaryKey } from '@/features/kyc-features/actionSummary'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import type { StatusWord } from '@/features/kyc-features/report'
import {
    useVerificationDrawer,
    type DrawerSubject,
    type VerificationDrawer,
} from '@/features/verification/verificationDrawerParams'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import type { ReactNode } from 'react'

const ARS_RAIL = DEPOSIT_RAILS.BANK_TRANSFER_AR

/** A row whose account asks for a step: a local transfer by its currency, or the bank row. */
export type StepSubject = 'ARS' | 'BRL' | 'bank'

/** What a row does on a tap: opens a page, opens a verification drawer, starts an action step, or accepts Bridge terms directly. */
type RowTap =
    | { href: string }
    | { drawer: VerificationDrawer; subject?: DrawerSubject }
    | { step: StepSubject }
    | { acceptTerms: { currency?: string; actionKey?: string } }

/** A row's state: its pill, optional action summary, and its tap. */
interface Row {
    word?: StatusWord | null
    actionSummary?: ActionSummaryKey | null
    tap: RowTap
}

/**
 * The Add rows, in the order the methods resolve: ARS leads for a resident of Argentina, and Pix where the
 * route offers it on Avenia. The Add picker, Home's Add drawer and the page after the ID check show these
 * rows. Each row keeps Kushagra's title and subtitle in every state; only its pill says where its account
 * stands, in the words of the verification screens (TASK-25133, Aleks's ruling of 29 Nov).
 */
export function AddMoneyMethodList({
    returnTo,
    bankReturnTo = returnTo,
    identityVerified,
    testIdPrefix = 'add-money-method',
    lastUsed,
    onSelect,
    onLeave,
    onNavigate,
    onStep,
    onAcceptTerms,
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
    /** runs only before a row navigates to another page (not when opening a drawer in place) */
    onNavigate?: () => Promise<unknown>
    /** an "Action needed" row starts its step at once (the page after the ID check), not the drawer before it */
    onStep?: (subject: StepSubject) => void
    /** one-tap Bridge terms flow when the bank row only needs terms acceptance */
    onAcceptTerms?: (target: { currency?: string; actionKey?: string }) => void
}) {
    const t = useTranslations('addMoney.methods')
    const tAction = useTranslations('verification.actionSummary')
    const methodRows: Record<AddMoneyPickerMethod, { title: string; body: string; icon: ReactNode }> = {
        ars: { title: ARS_RAIL.currency, body: t('arsDetails'), icon: <CorridorFlag iso2={ARS_RAIL.flagIso2} /> },
        pix: { title: t('pix'), body: t('pixDetails'), icon: <IconBubble {...CONCEPT_ICONS.pix} size="s" /> },
        bank: {
            title: t('bankTransfer'),
            body: t('bankDetails'),
            icon: <IconBubble {...CONCEPT_ICONS.bank} size="s" />,
        },
        crypto: {
            title: t('crypto'),
            body: t('cryptoDetails'),
            icon: <IconBubble {...CONCEPT_ICONS.crypto} size="s" />,
        },
    }
    const router = useRouter()
    const verificationDrawer = useVerificationDrawer()
    const { pickerMethods, pixPaused, isLoading, residenceIso2s, rows } = useAddMoneyReadiness(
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

    /** A local transfer: a pill for every state but Available and Not set up (spec 6.5). */
    const localRow = (state: LocalRowState, method: 'ars' | 'pix', currency: 'ARS' | 'BRL'): Row => {
        const href = addMoneyMethodHref(method, returnTo, bankReturnTo)
        if (state.beforeIdCheck) return { tap: { drawer: 'after-id-check', subject: currency } }
        switch (state.word) {
            case 'action_needed':
                return {
                    word: state.word,
                    actionSummary: state.actionSummary,
                    tap: onStep ? { step: currency } : { drawer: 'account', subject: currency },
                }
            // a wait opens the drawer that says who is on it, and escalates once it is late (Release 171 UX audit R2)
            case 'getting_ready':
            case 'under_review':
            case 'not_approved':
                return { word: state.word, tap: { drawer: 'account', subject: currency } }
            default:
                return { tap: { href } }
        }
    }

    const bankRow = (state: BankRowState): Row => {
        const hub = addMoneyMethodHref('bank', returnTo, bankReturnTo)
        switch (state.kind) {
            case 'before-id-check':
                return { tap: { drawer: 'after-id-check', subject: 'bank' } }
            // The hub, never one claim screen: a claim opened from outside has no list behind it, so Back left
            // Add money and no other currency was reachable, and a residence whose account is paused (COP) landed
            // on the pause (Release 171 review round 2). The hub leads with the residence's own account.
            case 'not-asked':
            case 'works':
            case 'unknown':
                return { tap: { href: hub } }
            case 'status':
                return {
                    word: state.word,
                    actionSummary: state.actionSummary,
                    tap:
                        state.word === 'action_needed' && onStep
                            ? { step: 'bank' }
                            : state.word === 'action_needed' && state.actionSummary === 'acceptTerms' && onAcceptTerms
                              ? { acceptTerms: { currency: state.actionCurrency, actionKey: state.actionKey } }
                              : { drawer: 'accounts' },
                }
        }
    }

    const rowFor = (method: AddMoneyPickerMethod): Row => {
        switch (method) {
            case 'ars':
                return localRow(rows.ars, 'ars', 'ARS')
            case 'pix':
                // the Pix page shows the pause and its reason
                if (pixPaused)
                    return { word: 'paused', tap: { href: addMoneyMethodHref('pix', returnTo, bankReturnTo) } }
                return localRow(rows.pix, 'pix', 'BRL')
            case 'bank':
                return bankRow(rows.bank)
            case 'crypto':
                return { tap: { href: addMoneyMethodHref('crypto', returnTo, bankReturnTo) } }
        }
    }

    const open = (key: AddMoneyPickerMethod, tap: RowTap) => {
        onSelect?.(key)
        if ('step' in tap) onStep?.(tap.step)
        else if ('acceptTerms' in tap) {
            if (onLeave) void onLeave().then(() => onAcceptTerms?.(tap.acceptTerms))
            else onAcceptTerms?.(tap.acceptTerms)
        } else if ('drawer' in tap) {
            // one URL holds both: the verification drawer opens while the caller closes its own
            void verificationDrawer.open(tap.drawer, tap.subject)
            void onLeave?.()
        } else {
            const beforePush = onNavigate ?? onLeave
            if (beforePush) void beforePush().then(() => router.push(tap.href))
            else router.push(tap.href)
        }
    }

    // a paused Pix sits where an open one would for its user: after the bank row
    const methods = pixPaused
        ? pickerMethods.flatMap((key) => (key === 'bank' ? ['bank' as const, 'pix' as const] : [key]))
        : pickerMethods
    const { lastUsed: rawLead, others } = splitLastUsed(methods, lastUsed?.method)
    const initialOrder = rawLead ? [rawLead, ...others] : others
    const rowByKey = Object.fromEntries(initialOrder.map((key) => [key, rowFor(key)])) as Record<
        AddMoneyPickerMethod,
        Row
    >
    // Put working and actionable routes ahead of rails that are under review or refused, so the first row
    // a user sees on Home Add drawer / Add money / /verified actually works now (Release 172 bank row states).
    const ordered = [
        ...initialOrder.filter((key) => !isBlockedOrReviewWord(rowByKey[key].word)),
        ...initialOrder.filter((key) => isBlockedOrReviewWord(rowByKey[key].word)),
    ]
    const lead = rawLead && !isBlockedOrReviewWord(rowByKey[rawLead].word) ? rawLead : null

    const bodyFor = (key: AddMoneyPickerMethod, row: Row): string => {
        if (row.word === 'under_review') return t('underReviewDetails')
        if (row.word === 'not_approved') return t('notApprovedDetails')
        if (row.word === 'action_needed') return tAction(row.actionSummary ?? 'oneMoreStep')
        return methodRows[key].body
    }

    return (
        <ListGroup>
            {ordered.map((key) => {
                const row = rowByKey[key]
                const { title, icon } = methodRows[key]
                // one pill per row: a state outranks "Last used", which is neutral, a fact with no tone (design.md)
                const pill = row.word ? (
                    <StatusPill word={row.word} />
                ) : key === lead && lastUsed ? (
                    <Badge status="neutral" customText={lastUsed.label} />
                ) : undefined
                // Rows under partner review or refused keep a tap target to open their explanation + working route,
                // but drop the navigation chevron so they never look like they open a bank account.
                const showChevron = !isBlockedOrReviewWord(row.word)
                return (
                    <ListItem
                        key={key}
                        title={title}
                        body={bodyFor(key, row)}
                        bodyWrap
                        leading={icon}
                        trailing={pill}
                        chevron={showChevron}
                        data-testid={`${testIdPrefix}-${key}`}
                        onClick={() => open(key, row.tap)}
                    />
                )
            })}
        </ListGroup>
    )
}
