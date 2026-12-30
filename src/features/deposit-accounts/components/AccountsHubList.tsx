'use client'

import { Accordion } from '@/components/0_Bruddle/Accordion'
import { Callout } from '@/components/0_Bruddle/Callout'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Section } from '@/components/0_Bruddle/Section'
import { isBlockedOrReviewWord } from '@/features/add-money/addMoneyMethods'
import { workingAddMoneyRoute } from '@/features/add-money/workingRoute'
import { useKillSwitches } from '@/features/kill-switches/useKillSwitches'
import {
    accountEntry,
    heldAccountWord,
    statusWord,
    UNKNOWN_REPORT,
    type StatusWord,
} from '@/features/kyc-features/report'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import type { UnlockRow } from '@/utils/unlock-payments.utils'
import { formatBankAmount } from '@/utils/currency'
import { formatEffectiveDate } from '@/utils/format.utils'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { accountHolder } from '../accountHolder'
import { addressStepOf } from '../addressStep'
import { trackAddressStepViewed } from '../analytics'
import { residenceAccountCorridor } from '../countryCorridor'
import {
    bankRowRefusedByIdentity,
    closedBankRow,
    closedOpenRow,
    closedRowCurrency,
    corridorMatchesSearch,
    otherWaysRows,
    virtualAccountRows,
    type ClosedRow,
    type HubAccounts,
    type OpenAccountRow,
} from '../hubRows'
import { unfinishedPayment } from '../accountOrder'
import { opensAtLimit } from '../depositGate'
import { endKey } from '../endKey'
import { isPausedCorridor } from '../pausedCorridor'
import { DEFAULT_ACCOUNT_LIMIT, DEPOSIT_RAILS, DEPOSIT_RAIL_ORDER, isClaimable } from '../rails'
import { Skeleton } from '@/components/0_Bruddle/Skeleton'
import type { DepositCorridor } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { useResidenceIso2s } from '../useResidenceIso2s'
import { AccountCounter } from './AccountCounter'
import { ClosedRowDrawer } from './ClosedRowDrawer'
import { PaymentRows } from './PaymentRows'
import { CorridorFlag } from './CorridorFlag'

/**
 * The one list of ways money gets into Peanut, shared by Add money and the
 * profile Accounts page (Hugo, 2026-09-24: Add money is a subset of Accounts,
 * with one copy and one design).
 *
 * Three sections: the accounts the user holds, the ones they could open, and
 * the other ways — bank rails and, on Add money, crypto and the countries.
 * Once the user holds an account, the ones they could open fold into one
 * closed row at the foot of the held list, one card with it (Hugo,
 * 2026-09-25): a list of "Not set up" rows under a held account read as a
 * checklist, and working through it runs into the account limit. It lists
 * every account the user does not hold; one they cannot open says why on tap,
 * the limit first (Hugo, 2026-09-25). Each screen decides what a tap does; the rows, their order, their
 * words and the reason behind a row that cannot be used are the same on both.
 * A row is titled by its currency alone; the rail's name is on the screen or
 * drawer behind the tap.
 */
export function AccountsHubList({
    accounts,
    claimsEnabled,
    bankRows,
    onBankRowClick,
    onVerifyPix,
    returnTo,
    isKycDegraded = false,
    searchTerm = '',
    extraRows = [],
    footer,
    topUpAtLimit,
    onOpenWorkingRoute,
}: {
    /** absent where the virtual accounts are not read (their rollout flag is off) */
    accounts?: HubAccounts
    /** may a new virtual account be opened — the rollout flag */
    claimsEnabled: boolean
    /** `useBankRows().rows` */
    bankRows: UnlockRow[]
    /** a bank row the user can use or unlock */
    onBankRowClick: (row: UnlockRow) => void
    /** The Bank account list can open a verification drawer for the Pix top-up. */
    onVerifyPix?: () => void
    /** where Back from the residence screen lands */
    returnTo?: string
    /** verification is down, so a bank row that needs it explains that instead */
    isKycDegraded?: boolean
    /** filters every row; the caller owns the field */
    searchTerm?: string
    /** rows the caller appends to the other ways (crypto) */
    extraRows?: ReactElement[]
    /** under the other ways (the countries accordion) */
    footer?: ReactNode
    /**
     * Add money only: the one-time transfer on a corridor's rail, where one exists. At the account limit an
     * account row opens it in place of the limit (the owner, 25 Nov), as Add money's country list does.
     */
    topUpAtLimit?: (corridor: DepositCorridor) => (() => void) | undefined
    /** Opens a working add-money route (local rail or crypto) from a refused or paused row drawer. */
    onOpenWorkingRoute?: (href: string) => void
}) {
    const { t, railName } = useDepositAccountCopy()
    const tRows = useTranslations('profile.unlockPayments')
    const locale = useLocale()
    const [closed, setClosed] = useState<ClosedRow | null>(null)
    const residenceIso2s = useResidenceIso2s()
    const { isTerminalFailure: identityFailed } = useIdentityVerification()
    const { capabilities } = useCapabilities()
    const { disabledMantecaCurrencies } = useKillSwitches()

    const isLoading = !!accounts?.isLoading
    const isError = !!accounts?.isError
    const matches = (corridor: DepositCorridor, name: string) =>
        corridorMatchesSearch(corridor, searchTerm, locale, name)

    const { held, open } = accounts
        ? virtualAccountRows(accounts, claimsEnabled, identityFailed, residenceAccountCorridor(residenceIso2s))
        : { held: [], open: [] }
    const { offer, payments = [] } = accounts ?? {}
    // a payment for an account that is not open yet has its own row; more months of an open one do not need one
    const heldIds = new Set(held.map((corridor) => accounts?.accounts[corridor]?.id))
    const paymentRows = payments.filter(
        ({ depositAccountId, status }) =>
            status === 'refund_owed' || status === 'refunded' || !depositAccountId || !heldIds.has(depositAccountId)
    )
    const shownHeld = held.filter((corridor) => matches(corridor, railName(corridor)))
    const shownOpen = open.filter(
        (row) => matches(row.corridor, railName(row.corridor)) && !unfinishedPayment(payments, row.corridor)
    )
    // Each corridor the address step holds, reported once per state while the list is on screen (TASK-24662).
    const addressRows = open.flatMap((row) => {
        const state = addressStepOf(accounts?.unavailable?.[row.corridor], accounts?.gates[row.corridor])
        return state ? [`${row.corridor}:${state}`] : []
    })
    const reportedAddressRows = useRef(new Set<string>())
    const addressRowsKey = addressRows.join(',')
    useEffect(() => {
        for (const row of addressRowsKey ? addressRowsKey.split(',') : []) {
            if (reportedAddressRows.current.has(row)) continue
            reportedAddressRows.current.add(row)
            const [corridor, state] = row.split(':') as [DepositCorridor, Parameters<typeof trackAddressStepViewed>[1]]
            trackAddressStepViewed(corridor, state)
        }
    }, [addressRowsKey])
    // A search shows every match, so the fold steps aside while the user types
    // (the countries row on Add money does the same).
    const searching = !!searchTerm.trim()

    // An active virtual account covers its currency, so the bank row for it goes.
    const activeCurrencies = new Set(
        held
            .filter((corridor) => accounts?.accounts[corridor]?.status === 'active')
            .map((corridor) => DEPOSIT_RAILS[corridor].currency)
    )
    // A currency listed to open, with the backend's answer, carries its one
    // status there; an unchecked row knows nothing, so its bank row stays.
    const answeredOpen = new Set(open.filter((row) => !row.unchecked).map((row) => row.corridor))
    // from the API's answer, not the open rows: with claims off there is no account row to say Paused
    const pausedCorridors = new Set(
        DEPOSIT_RAIL_ORDER.filter((corridor) => isPausedCorridor(accounts?.unavailable?.[corridor]))
    )
    const shownBankRows = otherWaysRows(bankRows, activeCurrencies, answeredOpen, pausedCorridors).filter(
        (row) => !row.corridor || matches(row.corridor, tRows(`rows.${row.labelKey}`))
    )

    // One word per account (TASK-25133): a held account reads its own status, one to open its currency's entry.
    const report = capabilities.features ?? UNKNOWN_REPORT
    const currencyEntry = (corridor: DepositCorridor) => accountEntry(report, 'bank', DEPOSIT_RAILS[corridor].currency)
    const heldWord = (corridor: DepositCorridor): StatusWord | null => {
        const account = accounts?.accounts[corridor]
        return account ? heldAccountWord(account.status, currencyEntry(corridor)) : null
    }

    // the rail is paused for everyone, a holder's account included: the row says so whatever else holds
    const paused = (corridor: DepositCorridor) => isPausedCorridor(accounts?.unavailable?.[corridor])
    const openWord = (row: OpenAccountRow, oneTime: boolean): StatusWord | null => {
        // by the provider, or by us until the user switches it on
        if (paused(row.corridor) || termsOf(row.corridor)?.paused) return 'paused'
        // the price, or "Free", stands in the pill's place
        if (offer && row.openable) return null
        // the tap gives the one-time transfer, which the limit does not touch: nothing to flag.
        // At the limit the tap explains the cap, and a read that failed, or a corridor the backend gave
        // no verdict on, says nothing about the row.
        if (oneTime || capFirst(row.corridor) || isError || row.unchecked) return null
        return statusWord(currencyEntry(row.corridor))
    }

    /*
     * The account limit, as a live count beside the heading. The limit is per
     * user — support can raise it — and the backend sends it. An API deployed
     * before that field still says when the limit is reached, so the fallback
     * shows a number only where it is known to be true: at the limit the limit
     * IS the count, and below the default the default holds.
     */
    const slotsHeld = accounts?.slotsHeld ?? 0
    const termsOf = (corridor: DepositCorridor) => accounts?.claimable?.[corridor]
    const blockedByLimit = DEPOSIT_RAIL_ORDER.some(
        (corridor) => accounts?.claimable?.[corridor]?.blockedBy === 'account-limit'
    )
    const accountLimit =
        accounts?.accountLimit ??
        (blockedByLimit ? slotsHeld : slotsHeld < DEFAULT_ACCOUNT_LIMIT ? DEFAULT_ACCOUNT_LIMIT : undefined)
    const atLimit = accountLimit !== undefined && slotsHeld >= accountLimit
    // Our provider has not said yet whether it reopened this one. It fills its own slot, and the next tap settles it.
    const reopening = (corridor: DepositCorridor) => {
        const terms = accounts?.claimable?.[corridor]
        return !!terms?.reopens && !terms.blockedBy
    }
    /*
     * At the limit nothing opens, whatever else holds a row back (chip,
     * ui#3479): a support or verification block cleared alone would still not
     * open a third account. The one exception is a row the backend itself
     * flags at the limit, which keeps the claim step's own limit screen.
     */
    const capFirst = (corridor: DepositCorridor) =>
        atLimit &&
        !opensAtLimit(termsOf(corridor)) &&
        !reopening(corridor) &&
        accounts?.claimable?.[corridor]?.blockedBy !== 'account-limit'
    // Only the limit holds the row, and the top-up rides the same rail: a residence or an identity that
    // closes the account closes the top-up too, so those rows keep their own reason
    // (`useDepositCountryRouting` makes the same call for a country).
    // An account that can be swapped for this one opens the claim step, which offers the top-up too.
    const limitTopUp = (row: OpenAccountRow) =>
        !opensAtLimit(termsOf(row.corridor)) &&
        !termsOf(row.corridor)?.paused &&
        !reopening(row.corridor) &&
        (atLimit || accounts?.claimable?.[row.corridor]?.blockedBy === 'account-limit') &&
        !row.identityRefused &&
        !paused(row.corridor) &&
        accounts?.unavailable?.[row.corridor]?.cause !== 'residence-restricted'
            ? topUpAtLimit?.(row.corridor)
            : undefined
    // the fold sits under the held rows; a search lists every match instead
    const foldOpen = held.length > 0 && !searching
    const counter =
        // with a price on every row there is no limit to count
        claimsEnabled && !isError && accountLimit !== undefined && !offer ? (
            <AccountCounter used={slotsHeld} cap={accountLimit} />
        ) : undefined

    // Before each pick, above the rows it is about: an opened account's currency cannot be changed (Dec 19 China wave).
    // With a limit of one it can, once (the free swap), so there is nothing to warn about.
    // Only where a listed row opens: a refused identity, a closed residence or a search can leave no pick to make.
    const limitNotice =
        counter &&
        accountLimit !== undefined &&
        accountLimit > 1 &&
        !atLimit &&
        shownOpen.some((row) => row.openable) ? (
            <p className="text-body-s text-foreground-secondary" data-testid="account-limit-notice">
                {t('list.accountLimitNotice', { left: accountLimit - slotsHeld })}
            </p>
        ) : null

    // the loaded rows' own shape, so the swap does not jump (design.md, skeletons)
    const skeletonRows = (count: number) =>
        Array.from({ length: count }, (_, index) => (
            <ListItem
                key={`skeleton-${index}`}
                leading={<Skeleton className="size-8 rounded-full" />}
                title={<Skeleton className="h-4 w-12" />}
            />
        ))

    const accountRow = (
        corridor: DepositCorridor,
        word: StatusWord | null,
        onClick: () => void,
        position?: 'middle' | 'bottom',
        body?: string,
        price?: string
    ) => (
        <ListItem
            key={corridor}
            position={position}
            leading={<CorridorFlag iso2={DEPOSIT_RAILS[corridor].flagIso2} />}
            title={DEPOSIT_RAILS[corridor].currency}
            body={body}
            bodyWrap
            trailing={
                word ? (
                    <StatusPill word={word} />
                ) : price ? (
                    <span className="text-body-s text-foreground-secondary">{price}</span>
                ) : null
            }
            chevron={!isError && !isBlockedOrReviewWord(word)}
            disabled={isError}
            onClick={onClick}
            data-testid={`deposit-account-${corridor}`}
        />
    )

    const bankIdentity = (row: UnlockRow) => ({
        failed: identityFailed,
        gate: row.corridor ? accounts?.gates[row.corridor] : undefined,
    })
    const bankRow = (row: UnlockRow) => {
        const label = tRows(`rows.${row.labelKey}`)
        const identityRefused = bankRowRefusedByIdentity(row, bankIdentity(row))
        const verifyPix = row.corridor === 'PIX_BR' && row.chip === 'unlock' && !identityRefused && onVerifyPix
        // a refused identity holds the row whatever its own entry says, and only support lifts it
        const word = identityRefused ? 'not_approved' : row.word
        return (
            <ListItem
                key={row.id}
                // a bank row with no country flag still names a bank
                leading={row.flag ? <CorridorFlag iso2={row.flag} /> : <IconBubble {...CONCEPT_ICONS.bank} size="s" />}
                title={row.currency ?? label}
                trailing={<StatusPill word={word} />}
                chevron={!isBlockedOrReviewWord(word)}
                onClick={() => {
                    const reason = closedBankRow(row, isKycDegraded, bankIdentity(row))
                    if (reason) setClosed(reason)
                    else if (verifyPix) verifyPix()
                    else onBankRowClick(row)
                }}
                data-testid={`bank-row-${row.labelKey}`}
            />
        )
    }

    // Until the accounts are read, the bank rows cannot be deduped against them,
    // so they wait behind skeletons with the accounts.
    const otherWays = [...(isLoading ? skeletonRows(bankRows.length) : shownBankRows.map(bankRow)), ...extraRows]
    // In the fold the rows sit inside the item's own border, under the line
    // the content draws below the trigger: no row brings a top border of its
    // own, so no two borders meet.
    const openRows = (inFold: boolean) => (
        <ListGroup>
            {shownOpen.map((row, index) => {
                const topUp = limitTopUp(row)
                const canOpen = row.openable && !capFirst(row.corridor)
                const { swapFrom, extra } = termsOf(row.corridor) ?? {}
                const body = topUp
                    ? t('list.oneTimeTransfer')
                    : swapFrom && !extra
                      ? t('list.switchRow', { from: swapFrom.currency })
                      : canOpen && accountHolder(DEPOSIT_RAILS[row.corridor].currency) === 'provider'
                        ? t('list.partnerHeld')
                        : undefined
                return accountRow(
                    row.corridor,
                    openWord(row, !!topUp),
                    () => {
                        if (topUp) return topUp()
                        if (canOpen) return accounts?.onOpen(row.corridor)
                        setClosed(
                            closedOpenRow(row, {
                                reachedLimit: atLimit ? accountLimit : undefined,
                                unavailable: accounts?.unavailable?.[row.corridor],
                                hasResidence: residenceIso2s.length > 0,
                                gate: accounts?.gates[row.corridor],
                            })
                        )
                    },
                    inFold ? (index === shownOpen.length - 1 ? 'bottom' : 'middle') : undefined,
                    body,
                    // a row nobody can open, a paused rail among them, has no price
                    offer && row.openable && !topUp
                        ? extra
                            ? t('list.priceFor', {
                                  price: formatBankAmount(offer.priceUsd, 'USD'),
                                  months: offer.months,
                              })
                            : t('fees.free')
                        : undefined
                )
            })}
        </ListGroup>
    )
    const endLine = (corridor: DepositCorridor) => {
        const { closing, paid } = accounts?.accounts[corridor] ?? {}
        const day = formatEffectiveDate(closing?.closesAt ?? (paid?.renewal && paid.until), locale)
        return day ? t(endKey(closing ? closing.reason : 'unpaid'), { day }) : undefined
    }
    const heldRows = shownHeld.map((corridor) =>
        accountRow(corridor, heldWord(corridor), () => accounts?.onOpen(corridor), undefined, endLine(corridor))
    )
    const showFold = foldOpen && shownOpen.length > 0
    // before the first pick: this is the account, or the accounts, that cost nothing
    const openTitle = !offer
        ? t('list.openTitle')
        : slotsHeld > 0 || held.length > 0 || !accounts?.accountLimit
          ? t('list.addAnother')
          : t('list.pickFree', { limit: accounts.accountLimit })
    const oneTime = offer && !isLoading && !isError && !searching && accounts?.onOneTime && shownOpen.length > 0 && (
        <p className="text-body-s text-foreground-secondary" data-testid="one-time-line">
            {t.rich('list.oneTimeLine', {
                link: (chunks) => (
                    <button type="button" className="underline underline-offset-2" onClick={accounts.onOneTime}>
                        {chunks}
                    </button>
                ),
            })}
        </p>
    )
    const accountSkeletons = isLoading
        ? (accounts?.corridors.filter((corridor) => isClaimable(DEPOSIT_RAILS[corridor])).length ?? 0)
        : 0

    const closedRoute =
        onOpenWorkingRoute && closed
            ? workingAddMoneyRoute({
                  report: capabilities.features,
                  routes: capabilities.routes,
                  residenceIso2s,
                  excludeCurrency: closedRowCurrency(closed),
                  disabledMantecaCurrencies,
              })
            : undefined
    const closedWorkingRoute =
        onOpenWorkingRoute && closedRoute
            ? { kind: closedRoute.kind, onOpen: () => onOpenWorkingRoute(closedRoute.href) }
            : undefined

    return (
        <>
            {/* A read that failed is not "you hold nothing": without this the
                empty fallback map reads as accounts never opened. */}
            {accounts?.isError && (
                <Callout
                    priority="error"
                    title={t('list.errorTitle')}
                    ctas={[{ label: t('list.errorRetry'), onClick: accounts.onRetry }]}
                >
                    {t('list.errorBody')}
                </Callout>
            )}

            {accountSkeletons > 0 && <ListGroup>{skeletonRows(accountSkeletons)}</ListGroup>}

            {!isLoading && paymentRows.length > 0 && (
                <PaymentRows payments={paymentRows} onOpen={(corridor) => accounts?.onOpen(corridor)} />
            )}

            {!isLoading && shownHeld.length > 0 && (
                <Section title={t('list.heldTitle')} trailing={counter} data-testid="virtual-accounts">
                    {showFold && limitNotice}
                    {showFold ? (
                        // one card: the held rows, then the fold as its last item
                        <Accordion type="single" collapsible>
                            <ListGroup>
                                {heldRows}
                                <Accordion.Item value="open" data-testid="open-accounts-item">
                                    <Accordion.Trigger
                                        leading={<IconBubble {...CONCEPT_ICONS.bank} size="s" />}
                                        title={openTitle}
                                        data-testid="open-accounts-toggle"
                                    />
                                    <Accordion.Content flush data-testid="open-virtual-accounts">
                                        {openRows(true)}
                                    </Accordion.Content>
                                </Accordion.Item>
                            </ListGroup>
                        </Accordion>
                    ) : (
                        <ListGroup>{heldRows}</ListGroup>
                    )}
                    {showFold && oneTime}
                </Section>
            )}

            {!isLoading && !foldOpen && shownOpen.length > 0 && (
                <Section
                    title={openTitle}
                    trailing={shownHeld.length === 0 ? counter : undefined}
                    data-testid="open-virtual-accounts"
                >
                    {limitNotice}
                    {openRows(false)}
                    {oneTime}
                </Section>
            )}

            {(otherWays.length > 0 || footer) && (
                <Section title={t('list.otherWaysTitle')} data-testid="other-ways">
                    <p className="text-body-s text-foreground-secondary">{t('list.otherWaysBody')}</p>
                    {otherWays.length > 0 && <ListGroup>{otherWays}</ListGroup>}
                    {footer}
                </Section>
            )}

            <ClosedRowDrawer
                closed={closed}
                onClose={() => setClosed(null)}
                returnTo={returnTo}
                onRetry={accounts?.onRetry}
                // only an active account has details that take money now; one provisioning or revoked does not
                heldAccounts={held.filter((corridor) => accounts?.accounts[corridor]?.status === 'active')}
                onOpenAccount={accounts?.onOpen}
                workingRoute={closedWorkingRoute}
            />
        </>
    )
}
