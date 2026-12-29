'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { countryData } from '@/components/AddMoney/consts'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { accountHolder } from '@/features/deposit-accounts/accountHolder'
import { AccountCounter } from '@/features/deposit-accounts/components/AccountCounter'
import { ClosedRowDrawer } from '@/features/deposit-accounts/components/ClosedRowDrawer'
import { CorridorFlag } from '@/features/deposit-accounts/components/CorridorFlag'
import {
    closedOpenRow,
    closedRowCurrency,
    virtualAccountRows,
    type ClosedRow,
} from '@/features/deposit-accounts/hubRows'
import { isPausedCorridor } from '@/features/deposit-accounts/pausedCorridor'
import { DEPOSIT_RAIL_ORDER, DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import { isHeld } from '@/features/deposit-accounts/resolveScreen'
import type { DepositCorridor } from '@/features/deposit-accounts/types'
import { useDepositAccounts } from '@/features/deposit-accounts/useDepositAccounts'
import { accountEntry, heldAccountWord, statusWord, UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import { isBlockedOrReviewWord } from './addMoneyMethods'
import { workingAddMoneyRoute } from './workingRoute'
import { useKillSwitches } from '@/features/kill-switches/useKillSwitches'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useReturnTo } from '@/hooks/useSafeBack'
import { readReturnTo, withReturnTo } from '@/utils/return-to.utils'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { parseAsString, parseAsStringEnum, useQueryStates } from 'nuqs'
import { useEffect, useRef, useState } from 'react'
import { trackAddMoney } from './analytics'
import { corridorTopUpHref } from './countryRoutes'
import { useAddMoneyReadiness } from './useAddMoneyReadiness'

// The bank accounts a user holds or can open. The one-time transfer has no chooser of its own (the owner,
// 25 Nov): the picker's one bank row opens the bank hub, so a stale `?method=transfer` link returns to the picker.
const FIAT_METHODS = ['account'] as const

export function AddMoneyOptions() {
    const [{ method, ready, returnTo }] = useQueryStates({
        method: parseAsStringEnum([...FIAT_METHODS]),
        ready: parseAsStringEnum(['1']),
        returnTo: parseAsString,
    })
    const router = useRouter()
    const t = useTranslations('addMoney.methods')
    const tAccounts = useTranslations('depositAccounts')
    const tProfile = useTranslations('profile.unlockPayments')
    const readyOnly = ready === '1'
    const origin = readReturnTo(new URLSearchParams(returnTo ? { returnTo } : {}), '/add-money/options')
    // the picker always sends a returnTo; only the Home Add drawer sends none (TASK-25079)
    const back = useReturnTo(origin ?? '/home')
    const readiness = useAddMoneyReadiness(false, method === 'account' || readyOnly)
    const deposit = useDepositAccounts({ enabled: method === 'account' })
    const { isTerminalFailure } = useIdentityVerification()
    const { capabilities } = useCapabilities()
    const { disabledMantecaCurrencies } = useKillSwitches()
    const { residenceIso2s, standingEnabled } = readiness
    const viewed = useRef(false)
    const [accountClosed, setAccountClosed] = useState<ClosedRow | null>(null)

    const fallback =
        origin?.split(/[?#]/)[0] === '/add-money' ? origin : origin ? withReturnTo('/add-money', origin) : '/add-money'
    const selected = method ? readiness.ready[method] : []
    const emptyReady = readyOnly && !readiness.isLoading && selected.length === 0
    const canOpenAccount = standingEnabled || DEPOSIT_RAIL_ORDER.some((corridor) => isHeld(deposit.accounts[corridor]))
    const unavailableAccount = method === 'account' && !deposit.isLoading && !deposit.isError && !canOpenAccount
    useEffect(() => {
        if (!method || emptyReady || unavailableAccount) router.replace(fallback)
    }, [method, emptyReady, unavailableAccount, fallback, router])
    useEffect(() => {
        if (!readyOnly || !method || readiness.isLoading || emptyReady || viewed.current) return
        viewed.current = true
        trackAddMoney(ANALYTICS_EVENTS.ADD_MONEY_VIEWED)
    }, [emptyReady, method, readiness.isLoading, readyOnly])
    if (!method || emptyReady || unavailableAccount) return null

    const chooser = `/add-money/options?method=${method}${readyOnly ? '&ready=1' : ''}`
    const returnHere = origin ? withReturnTo(chooser, origin) : chooser
    const trackCurrency = (corridor: DepositCorridor, href?: string) => {
        const slug = href?.split('/')[2]
        const country = countryData.find(
            (item) =>
                item.type === 'country' &&
                (item.path === slug || item.iso2?.toLowerCase() === DEPOSIT_RAILS[corridor].flagIso2)
        )
        if (country)
            trackAddMoney(ANALYTICS_EVENTS.DEPOSIT_METHOD_SELECTED, { method_type: 'bank', country: country.path })
    }
    const title = readyOnly ? tProfile('titles.bank') : t('openAccount')
    const { held, open } = virtualAccountRows(deposit, standingEnabled && !readyOnly, isTerminalFailure)
    const heldRows = readyOnly ? held.filter((corridor) => selected.includes(DEPOSIT_RAILS[corridor].currency)) : held
    const openAccount = (corridor: DepositCorridor) => {
        trackCurrency(corridor, corridorTopUpHref(corridor, residenceIso2s))
        const step = isHeld(deposit.accounts[corridor]) ? 'details' : 'claim'
        router.push(withReturnTo(`/add-money?method=bank&corridor=${corridor}&step=${step}`, returnHere))
    }
    // one word per account (TASK-25133): a held account reads its own status, one to open its currency's entry
    const currencyEntry = (corridor: DepositCorridor) =>
        accountEntry(capabilities.features ?? UNKNOWN_REPORT, 'bank', DEPOSIT_RAILS[corridor].currency)
    const closedRoute = accountClosed
        ? workingAddMoneyRoute({
              report: capabilities.features,
              routes: capabilities.routes,
              residenceIso2s,
              excludeCurrency: closedRowCurrency(accountClosed),
              disabledMantecaCurrencies,
          })
        : undefined
    const closedWorkingRoute = closedRoute
        ? { kind: closedRoute.kind, onOpen: () => router.push(closedRoute.href) }
        : undefined
    return (
        <PageStack>
            <NavHeader
                title={title}
                onPrev={() => {
                    trackAddMoney(ANALYTICS_EVENTS.ADD_MONEY_BACK_TAPPED, { country_list_source: 'none' })
                    back()
                }}
            />
            <div className="flex flex-col gap-4" data-testid="add-money-options-list">
                {!deposit.isLoading &&
                    !deposit.isError &&
                    open.length > 0 &&
                    deposit.accountLimit !== undefined &&
                    !deposit.offer && (
                        <div className="flex justify-end">
                            <AccountCounter used={deposit.slotsHeld} cap={deposit.accountLimit} />
                        </div>
                    )}
                {(readyOnly && readiness.isLoading) || deposit.isLoading ? (
                    <Loading />
                ) : deposit.isError ? (
                    <Button onClick={deposit.refetch}>{tAccounts('list.errorRetry')}</Button>
                ) : (
                    <ListGroup>
                        {heldRows.map((corridor) => {
                            const rail = DEPOSIT_RAILS[corridor]
                            const account = deposit.accounts[corridor]
                            const word = account ? heldAccountWord(account.status, currencyEntry(corridor)) : null
                            return (
                                <ListItem
                                    key={corridor}
                                    data-testid={`deposit-account-${corridor}`}
                                    title={rail.currency}
                                    leading={<CorridorFlag iso2={rail.flagIso2} />}
                                    trailing={word ? <StatusPill word={word} /> : null}
                                    chevron={!isBlockedOrReviewWord(word)}
                                    onClick={() => openAccount(corridor)}
                                />
                            )
                        })}
                        {open.map((row) => {
                            const rail = DEPOSIT_RAILS[row.corridor]
                            const gate = deposit.gates[row.corridor]
                            const word = isPausedCorridor(deposit.unavailable[row.corridor])
                                ? 'paused'
                                : statusWord(currencyEntry(row.corridor))
                            return (
                                <ListItem
                                    key={row.corridor}
                                    body={
                                        row.openable && accountHolder(rail.currency) === 'provider'
                                            ? tAccounts('list.partnerHeld')
                                            : undefined
                                    }
                                    bodyWrap
                                    data-testid={`deposit-account-${row.corridor}`}
                                    title={rail.currency}
                                    leading={<CorridorFlag iso2={rail.flagIso2} />}
                                    trailing={<StatusPill word={word} />}
                                    chevron={!isBlockedOrReviewWord(word)}
                                    onClick={() => {
                                        if (row.openable) return openAccount(row.corridor)
                                        setAccountClosed(
                                            closedOpenRow(row, {
                                                unavailable: deposit.unavailable[row.corridor],
                                                gate,
                                                hasResidence: residenceIso2s.length > 0,
                                            })
                                        )
                                    }}
                                />
                            )
                        })}
                    </ListGroup>
                )}
                {accountClosed && (
                    <ClosedRowDrawer
                        closed={accountClosed}
                        onClose={() => setAccountClosed(null)}
                        returnTo={returnHere}
                        onRetry={deposit.refetch}
                        workingRoute={closedWorkingRoute}
                    />
                )}
            </div>
        </PageStack>
    )
}
