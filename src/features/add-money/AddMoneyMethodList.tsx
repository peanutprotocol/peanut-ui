'use client'

import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import Badge from '@/components/Global/Badges/Badge'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { trackAddMoney } from './analytics'
import { useAddMoneyReadiness } from './useAddMoneyReadiness'
import type { WorkingRouteKind } from './workingRoute'
import {
    addMoneyMethodHref,
    displayedAddMoneyMethods,
    isBlockedOrReviewWord,
    type AddMoneyPickerMethod,
    type BankRowState,
    type LocalRowState,
} from './addMoneyMethods'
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
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useRef, useState, type ReactNode } from 'react'
import { BankSetupLauncher } from '@/features/paperwork-verification/components/BankSetupLauncher'

const ARS_RAIL = DEPOSIT_RAILS.BANK_TRANSFER_AR

/** A row whose account asks for a step: a local transfer by its currency, or the bank row. */
export type StepSubject = 'ARS' | 'BRL' | 'bank'

/** What a row does on a tap: opens a page, opens a verification drawer, starts an action step, or accepts Bridge terms directly. */
type RowTap =
    | { href: string }
    | { drawer: VerificationDrawer; subject?: DrawerSubject }
    | { step: StepSubject }
    | { acceptTerms: { currency?: string; actionKey?: string } }
    /** bank not set up: set it up here, or open Bridge's terms first (`useBankSetup`); `href` for an older identity */
    | { setUpBank: { href: string } }

/** A row's state: its pill and its tap. */
interface Row {
    word?: StatusWord | null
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
    inDrawer = false,
    workingRoute,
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
    /** the list sits inside a drawer (Home's Add drawer): Bridge's terms open as a nested drawer */
    inDrawer?: boolean
    /** the way to add money that works now (the page after the ID check): when the bank row first reads
     *  "Not approved", this row leads and the bank row goes last */
    workingRoute?: WorkingRouteKind
}) {
    const t = useTranslations('addMoney.methods')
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
    // a new launcher per tap: it sets bank up, or opens Bridge's terms (BankSetupLauncher)
    const [bankSetup, setBankSetup] = useState<{ tap: number; href: string } | null>(null)
    const { pickerMethods, pixPaused, arsRefused, pixRefused, isLoading, residenceIso2s, rows } = useAddMoneyReadiness(
        false,
        true,
        identityVerified
    )
    // set once, with the first rows shown: a status that changes later must not move a row under a finger
    const firstOrder = useRef<AddMoneyPickerMethod[] | null>(null)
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
            // Set up here: the row then reads "Getting ready", or Bridge's terms open first (Aleks, 2026-12-04)
            case 'not-asked':
                return { tap: { setUpBank: { href: hub } } }
            // The hub, never one claim screen: a claim opened from outside has no list behind it, so Back left
            // Add money and no other currency was reachable, and a residence whose account is paused (COP) landed
            // on the pause (Release 171 review round 2). The hub leads with the residence's own account.
            case 'works':
            case 'unknown':
                return { tap: { href: hub } }
            case 'status':
                return {
                    word: state.word,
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
                if (arsRefused) return localRow({ word: 'not_approved', beforeIdCheck: false }, 'ars', 'ARS')
                return localRow(rows.ars, 'ars', 'ARS')
            case 'pix':
                // the Pix page shows the pause and its reason
                if (pixPaused)
                    return { word: 'paused', tap: { href: addMoneyMethodHref('pix', returnTo, bankReturnTo) } }
                if (pixRefused) return localRow({ word: 'not_approved', beforeIdCheck: false }, 'pix', 'BRL')
                return localRow(rows.pix, 'pix', 'BRL')
            case 'bank':
                return bankRow(rows.bank)
            case 'crypto':
                return { tap: { href: addMoneyMethodHref('crypto', returnTo, bankReturnTo) } }
        }
    }

    const open = (key: AddMoneyPickerMethod, tap: RowTap) => {
        // bank sends this event later, with the country picked
        if (key === 'crypto') trackAddMoney(ANALYTICS_EVENTS.DEPOSIT_METHOD_SELECTED, { method_type: 'crypto' })
        onSelect?.(key)
        if ('step' in tap) onStep?.(tap.step)
        else if ('setUpBank' in tap) setBankSetup((last) => ({ tap: (last?.tap ?? 0) + 1, href: tap.setUpBank.href }))
        else if ('acceptTerms' in tap) {
            if (onLeave) void onLeave().then(() => onAcceptTerms?.(tap.acceptTerms))
            else onAcceptTerms?.(tap.acceptTerms)
        } else if ('drawer' in tap) {
            // one URL holds both: the verification drawer opens while the caller closes its own
            void verificationDrawer.open(tap.drawer, tap.subject)
            void onLeave?.()
        } else go(tap.href)
    }
    const go = (href: string) => {
        const beforePush = onNavigate ?? onLeave
        if (beforePush) void beforePush().then(() => router.push(href))
        else router.push(href)
    }

    // Keep refused or paused local rows visible in their normal slot so a failure never looks like a missing row.
    let methods = displayedAddMoneyMethods({ pickerMethods, arsRefused, pixRefused, pixPaused })
    if (workingRoute) {
        const bankRefused = rows.bank.kind === 'status' && rows.bank.word === 'not_approved'
        const between = methods.filter((key) => key !== workingRoute && key !== 'bank')
        const first = (firstOrder.current ??= bankRefused ? [workingRoute, ...between, 'bank'] : methods)
        methods = [...first.filter((key) => methods.includes(key)), ...methods.filter((key) => !first.includes(key))]
    }
    const { lastUsed: lead, others } = splitLastUsed(methods, lastUsed?.method)
    const ordered = lead ? [lead, ...others] : others

    return (
        <>
            <ListGroup>
                {ordered.map((key) => {
                    const row = rowFor(key)
                    const { title, body, icon } = methodRows[key]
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
                            body={body}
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
            {bankSetup && (
                <BankSetupLauncher
                    key={bankSetup.tap}
                    nested={inDrawer}
                    openPage={() => {
                        const href = bankSetup.href
                        setBankSetup(null)
                        go(href)
                    }}
                    onDone={() => setBankSetup(null)}
                />
            )}
        </>
    )
}
