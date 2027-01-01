'use client'

/**
 * payment options for request pot flow
 *
 * shows payment methods for contributing to a request pot:
 * - pay with peanut (primary, uses wallet balance)
 * - bank/mercadopago/pix (a short balance opens the add-money drawer here, TASK-25467; otherwise /add-money)
 *
 * includes smart "use your peanut balance" modal - if user has
 * enough balance but clicks on bank, suggests using peanut instead
 *
 * validates minimum amounts for bank transfers
 */

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Divider from '@/components/0_Bruddle/Divider'
import Badge from '@/components/Global/Badges/Badge'
import IconStack from '@/components/Global/IconStack'
import Loading from '@/components/Global/Loading'
import ActionModal from '@/components/Global/ActionModal'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useAuth } from '@/context/authContext'
import { useGeoFilteredPaymentOptions } from '@/hooks/useGeoFilteredPaymentOptions'
import { useCapabilities } from '@/hooks/useCapabilities'
import { BankRequestType, useDetermineBankRequestType } from '@/hooks/useDetermineBankRequestType'
import { ACTION_METHODS, type PaymentMethod } from '@/constants/actionlist.consts'
import { usePaymentMethodLabels } from '@/features/payments/shared/hooks/usePaymentMethodLabels'
import { MIN_BANK_TRANSFER_AMOUNT, validateMinimumAmount } from '@/constants/payment.consts'
import { EInviteType } from '@/services/services.types'
import type { Person } from '@/lib/person/person.types'
import { saveRedirectUrl, saveToLocalStorage, toInviteCode, inviteFlowUrl } from '@/utils/general.utils'
import SendWithPeanutCta from '@/features/payments/shared/components/SendWithPeanutCta'
import { PayByBankTransferDrawer } from './PayByBankTransferDrawer'
import { BankTransferChooserDrawer } from './BankTransferChooserDrawer'
import { isUsdPeggedRequest } from '@/features/deposit-accounts/payerAmount'
import { formatBankAmount } from '@/utils/currency'
import { useRequestPayAmounts } from '@/components/Request/Pay/useRequestPayAmounts'
import { Callout } from '@/components/0_Bruddle/Callout'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { useTranslations } from 'next-intl'
import { stashInvite } from '@/utils/invite-stash'
import { usdRemainingOf } from '../collected'

interface RequestPotActionListProps {
    isAmountEntered: boolean
    usdAmount: string
    recipientUserId?: string
    /** The requester (TASK-23756): named in the bank drawer, and the inviter of a signed-out payer. */
    person?: Person | null
    requestMessage?: string
    /** the request being paid — needed to read its bank details */
    requestId?: string
    /** the requester lets this request be settled by bank transfer */
    bankPayable?: boolean
    /** what the request still needs, in dollars; undefined on an open-amount request */
    remainingUsd?: number
    /** the token the request is denominated in; a bank payer is shown an amount only when it is a dollar token */
    requestTokenSymbol?: string | null
    /** the fiat currency the requester asked in; absent or null means USD */
    requestCurrency?: string | null
    /**
     * The flow's balance answer (useContributePotFlow), the one the amount field's error reads: the
     * list keeps no balance check of its own (TASK-25467).
     */
    balance: { hasSufficientBalance: boolean; isInsufficientBalance: boolean; isBalancePending: boolean }
    /** "Add $X" for a short balance: the drawer opens on this pot and comes back to it (useAddMoneyAction) */
    addMoney: { gapUsd: number | undefined; openAddMoney: () => void; bankSent?: { usd: number | null } }
    onPayWithPeanut: () => void
    isPaymentLoading?: boolean
    isExternalWalletLoading?: boolean
    onPayWithExternalWallet: () => void
}

export function RequestPotActionList({
    isAmountEntered,
    usdAmount,
    recipientUserId,
    person,
    requestMessage,
    requestId,
    bankPayable = false,
    remainingUsd,
    requestTokenSymbol,
    requestCurrency,
    balance: { hasSufficientBalance, isInsufficientBalance, isBalancePending },
    addMoney,
    onPayWithPeanut,
    isPaymentLoading = false,
    isExternalWalletLoading = false,
    onPayWithExternalWallet,
}: RequestPotActionListProps) {
    const router = useRouter()
    const t = useTranslations('payment')
    const tCommon = useTranslations('common')
    const tAdd = useTranslations('addMoney')
    const tCard = useTranslations('card.addMoney')
    const methodLabels = usePaymentMethodLabels()
    const { user, isFetchingUser } = useAuth()
    // MIGRATION-REVIEW: mercadopago/pix are QR `pay` methods over Manteca. Old gate was
    // `isUserMantecaKycApproved`; mapped to canDo('pay', { provider: 'manteca' }) (operation-specific).
    const isMantecaPayEnabled = useCapabilities().canDo('pay', { provider: 'manteca' })
    const { requestType } = useDetermineBankRequestType(recipientUserId ?? '')

    const [showMinAmountError, setShowMinAmountError] = useState(false)
    const [showUsePeanutBalanceModal, setShowUsePeanutBalanceModal] = useState(false)
    const [isUsePeanutBalanceModalShown, setIsUsePeanutBalanceModalShown] = useState(false)
    const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod | null>(null)
    // Bank rails whose details the API could not serve, for as long as this
    // screen lives. A row that opens onto "not available" is not offered twice.
    const [unavailableRails, setUnavailableRails] = useState<ReadonlySet<string>>(new Set())

    const isLoggedIn = !!user?.user?.userId
    // a known short balance adds the gap here, unless a bank transfer for it is already on its way
    const showAddMoney = isInsufficientBalance && !addMoney.bankSent

    // check if verification is required for bank
    const requiresVerification = useMemo(() => {
        return requestType === BankRequestType.GuestKycNeeded || requestType === BankRequestType.PayerKycNeeded
    }, [requestType])

    // filter and sort payment methods
    const { filteredMethods: sortedMethods, isLoading: isGeoLoading } = useGeoFilteredPaymentOptions({
        sortUnavailable: true,
        isMethodUnavailable: (method) =>
            method.soon ||
            (method.id === 'bank' && requiresVerification) ||
            (['mercadopago', 'pix'].includes(method.id) && !isMantecaPayEnabled),
        methods: ACTION_METHODS,
    })

    // handle clicking on a payment method
    const handleMethodClick = (method: PaymentMethod, bypassBalanceModal = false) => {
        // a short balance: Bank, Mercado Pago and Pix add the gap in the drawer on this pot, which lists
        // every way to add money (Kush, TASK-25467), instead of /add-money, which ended on Home
        if (isLoggedIn && isInsufficientBalance && ['bank', 'mercadopago', 'pix'].includes(method.id)) {
            addMoney.openAddMoney()
            return
        }

        const requestAmountValue = parseFloat(usdAmount || '0')

        // validate minimum amount for bank/mercadopago/pix against user-entered amount
        if (
            ['bank', 'mercadopago', 'pix'].includes(method.id) &&
            !validateMinimumAmount(requestAmountValue, method.id)
        ) {
            setShowMinAmountError(true)
            return
        }

        // if user has sufficient peanut balance and hasn't dismissed the modal, suggest using peanut
        if (
            !bypassBalanceModal &&
            !isUsePeanutBalanceModalShown &&
            isLoggedIn &&
            hasSufficientBalance &&
            !isBalancePending
        ) {
            setSelectedPaymentMethod(method)
            setShowUsePeanutBalanceModal(true)
            return
        }

        if (method.id === 'exchange-or-wallet') {
            onPayWithExternalWallet()
            return
        }

        // redirect to add-money flow for bank/mercadopago/pix
        switch (method.id) {
            case 'bank':
            case 'mercadopago':
            case 'pix':
                if (isLoggedIn) {
                    // save current url so back button works properly
                    saveRedirectUrl()
                    // flag that we're coming from request fulfillment
                    saveToLocalStorage('fromRequestFulfillment', 'true')
                    router.push('/add-money')
                } else {
                    const redirectUri = encodeURIComponent('/add-money')
                    if (person?.username) {
                        const inviteCode = toInviteCode(person.username)
                        stashInvite(inviteCode, EInviteType.PAYMENT_LINK)
                        router.push(inviteFlowUrl(inviteCode, redirectUri))
                    } else {
                        router.push(`/setup?redirect_uri=${redirectUri}`)
                    }
                }
                break
        }
    }

    // A signed-out payer who taps the generic "Bank" method is sent to signup,
    // because that method funds a Peanut balance first. When the requester
    // shares bank details, a signed-out payer — a business paying an invoice,
    // say — can pay with no account, so that row leads and the generic one goes.
    // A signed-in payer keeps both: the transfer asks them to leave the app and
    // type a reference, so it stays the last option.
    const requesterBankFirst = bankPayable && !!requestId && !isLoggedIn && !isFetchingUser
    const visibleMethods = requesterBankFirst ? sortedMethods.filter((method) => method.id !== 'bank') : sortedMethods
    const isDollarRequest = isUsdPeggedRequest(requestTokenSymbol)

    // Per-rail amounts matter in two cases: the requester shares bank details
    // (one row per currency they can receive), or asked in another currency
    // than dollars. Any other request reads nothing.
    const asksInOtherCurrency = !!requestCurrency && requestCurrency.toUpperCase() !== 'USD'
    const { payAmounts, isLoading: isPayAmountsLoading } = useRequestPayAmounts(
        bankPayable || asksInOtherCurrency ? requestId : undefined
    )
    // The currency the request asks in leads: it is the one a bank payer can
    // settle exactly. The rest keep the order the API sent them in.
    const askedCurrency = (payAmounts?.requestCurrency ?? requestCurrency ?? 'USD').toUpperCase()
    const bankRails = (bankPayable ? (payAmounts?.rails.filter((rail) => rail.kind === 'bank') ?? []) : [])
        // a rail whose details turned out to be unavailable is not offered again
        .filter((rail) => !unavailableRails.has(rail.railId ?? rail.payerAmount.currency))
        .sort(
            (a, b) =>
                Number(b.payerAmount.currency.toUpperCase() === askedCurrency) -
                Number(a.payerAmount.currency.toUpperCase() === askedCurrency)
        )

    // The API's own "left to pay" in dollars, when it sent one: the Peanut rail
    // is always dollars and exact, and it is the figure the bank amounts were
    // computed from.
    //
    // It is only used while it does not exceed what the screen still needs. The
    // screen counts every contribution it has loaded, wallet and crypto
    // included. An API remainder above that has missed one of them, and its
    // bank figures would ask this payer for money somebody already paid — as a
    // copyable "exact" amount. A smaller one knows of a payment the screen has
    // not loaded yet, and wins.
    //
    // An answer with no Peanut rail — and an unparseable one — is NOT the API
    // disagreeing: it is no figure at all. Reading `NaN` as a disagreement
    // downgraded an exact same-currency figure to an estimate, and could turn
    // the note into dollars-only instructions.
    const apiRemainingUsd = usdRemainingOf(payAmounts)
    const serverCountsAllPayments =
        remainingUsd === undefined ||
        apiRemainingUsd === undefined ||
        (apiRemainingUsd > 0 && apiRemainingUsd <= remainingUsd + 0.005)
    // `remainingAmount` is "0" once everything asked for has arrived. Null means
    // an open amount or no figure, which is not "covered".
    //
    // The screen's own count answers for every request, where the API's does
    // not: the pay-amounts read only happens for a bank-payable request or one
    // asked in another currency. A request paid in full from wallets still
    // reads `status: OPEN` — only a matched bank deposit closes one — so
    // without this the payer met a live Pay button prefilled with the whole
    // amount, on a request that needs nothing.
    const alreadyCovered =
        (payAmounts?.remainingAmount !== null &&
            payAmounts?.remainingAmount !== undefined &&
            Number(payAmounts.remainingAmount) === 0) ||
        (remainingUsd !== undefined && remainingUsd <= 0)
    const bankRowProps = {
        bankPayable,
        usdAmount: isDollarRequest ? usdAmount : undefined,
        remainingUsd: !isDollarRequest
            ? undefined
            : serverCountsAllPayments && apiRemainingUsd !== undefined && apiRemainingUsd > 0
              ? apiRemainingUsd
              : remainingUsd,
        serverCountsAllPayments,
    }
    const requestedAmount = Number(payAmounts?.requestAmount)
    const requestContextAmount =
        payAmounts && Number.isFinite(requestedAmount) && requestedAmount > 0
            ? formatBankAmount(requestedAmount, payAmounts.requestCurrency.toUpperCase())
            : undefined
    // The generic row, where the backend picks the account, is for one case: the
    // pay-amounts read gave NOTHING, because the API predates the route or the
    // read failed. An answer that lists no bank rail is an answer: a request
    // whose remainder is zero has none, and its bank details answer 404. The
    // generic row there opened onto "not available".
    // While the rails are loading the rows are not known: one generic row, or
    // one per currency. Rendering the generic row first and swapping it for the
    // per-rail rows changes their keys, and a drawer the payer had already
    // opened lost its state. A placeholder holds the place until the read
    // settles, in success or in failure.
    const requesterBankRows = !requestId ? null : bankPayable && isPayAmountsLoading ? (
        <div
            className="h-16 w-full animate-pulse rounded-sm bg-background-skeleton"
            data-testid="bank-rows-loading"
            aria-hidden
        />
    ) : bankRails.length > 0 ? (
        <BankTransferChooserDrawer
            requestId={requestId}
            rails={bankRails}
            person={person}
            requestMessage={requestMessage}
            requestAmount={requestContextAmount}
            bankRowProps={bankRowProps}
            onUnavailable={(rail) =>
                setUnavailableRails((current) => new Set(current).add(rail.railId ?? rail.payerAmount.currency))
            }
        />
    ) : payAmounts ? null : (
        <PayByBankTransferDrawer requestId={requestId} {...bankRowProps} />
    )

    if (isGeoLoading) {
        return (
            <div className="flex w-full items-center justify-center py-8">
                <Loading />
            </div>
        )
    }

    // Open, and with nothing left to pay. The notice is the whole body: a
    // helper line above a live Pay button and every payment method is an
    // invitation to send money into a request that needs none, and the payer
    // cannot get it back.
    if (alreadyCovered) {
        return (
            <Callout priority="attention" data-testid="request-already-covered">
                {t('requestAlreadyCovered')}
            </Callout>
        )
    }

    return (
        <div className="space-y-2">
            {addMoney.bankSent && (
                <Callout priority="info" className="w-full" data-testid="pot-add-money-bank-sent">
                    {addMoney.bankSent.usd
                        ? tCard('bankSentPending', { amount: formatBankAmount(addMoney.bankSent.usd, 'USD') })
                        : tCard('bankSentPendingNoAmount')}
                </Callout>
            )}
            {/* the tertiary sits gap-6 under the primary (design.md tertiary CTA) */}
            <div className="flex flex-col items-center gap-6">
                {showAddMoney ? (
                    <Button
                        variant="primary"
                        className="w-full"
                        icon="arrow-down"
                        onClick={addMoney.openAddMoney}
                        data-testid="pot-add-money"
                    >
                        {addMoney.gapUsd
                            ? tAdd('addAmount', { amount: formatBankAmount(addMoney.gapUsd, 'USD') })
                            : tAdd('title')}
                    </Button>
                ) : (
                    // a transfer on its way: Send waits, off, and turns on once the balance covers it
                    <SendWithPeanutCta
                        onClick={onPayWithPeanut}
                        disabled={
                            !isAmountEntered ||
                            isPaymentLoading ||
                            isExternalWalletLoading ||
                            isBalancePending ||
                            (isLoggedIn && !hasSufficientBalance)
                        }
                        loading={isPaymentLoading}
                        inviterUsername={person?.username}
                    />
                )}
                {addMoney.bankSent && (
                    <LinkButton onClick={addMoney.openAddMoney} data-testid="pot-add-money-another-way">
                        {tAdd('anotherWay')}
                    </LinkButton>
                )}
            </div>

            <Divider text={tCommon('or')} />

            {/* payment methods */}
            <div className="space-y-2">
                {requesterBankFirst && requesterBankRows}
                {visibleMethods.map((method) => {
                    let methodRequiresVerification = method.id === 'bank' && requiresVerification
                    if (!isMantecaPayEnabled && ['mercadopago', 'pix'].includes(method.id)) {
                        methodRequiresVerification = true
                    }

                    return (
                        <ListItem
                            key={method.id}
                            data-testid={`pot-method-${method.id}`}
                            position="solo"
                            body={<div className="text-body-xs">{methodLabels(method).description}</div>}
                            title={
                                <div className="flex items-center gap-2">
                                    {methodLabels(method).title}
                                    {(method.soon || methodRequiresVerification) && (
                                        <Badge
                                            status={methodRequiresVerification ? 'pending' : 'soon'}
                                            customText={methodRequiresVerification ? t('requiresVerification') : ''}
                                        />
                                    )}
                                </div>
                            }
                            onClick={() => handleMethodClick(method)}
                            disabled={method.soon || !isAmountEntered}
                            trailing={<IconStack icons={method.icons} iconSize={24} />}
                        />
                    )
                })}

                {!requesterBankFirst && requesterBankRows}
            </div>

            {/* minimum amount error modal */}
            <ActionModal
                visible={showMinAmountError}
                onClose={() => setShowMinAmountError(false)}
                title={t('minAmount.title')}
                description={t('minAmount.description', { minAmount: MIN_BANK_TRANSFER_AMOUNT })}
                tone="attention"
                ctas={[{ text: tCommon('close'), shadowSize: '4', onClick: () => setShowMinAmountError(false) }]}
                preventClose={false}
            />

            {/* use peanut balance modal - only shown when user has enough balance */}
            <ActionModal
                visible={showUsePeanutBalanceModal}
                onClose={() => {
                    setShowUsePeanutBalanceModal(false)
                    setIsUsePeanutBalanceModalShown(true)
                    setSelectedPaymentMethod(null)
                }}
                title={t('usePeanutBalance.title')}
                description={t('usePeanutBalance.description')}
                tone="info"
                icon="user-plus"
                ctas={[
                    {
                        text: t('usePeanutBalance.payWithPeanut'),
                        shadowSize: '4',
                        stationary: true,
                        onClick: () => {
                            setShowUsePeanutBalanceModal(false)
                            setIsUsePeanutBalanceModalShown(true)
                            setSelectedPaymentMethod(null)
                            onPayWithPeanut()
                        },
                    },
                    {
                        text: tCommon('continue'),
                        shadowSize: '4',
                        variant: 'secondary',
                        onClick: () => {
                            setShowUsePeanutBalanceModal(false)
                            setIsUsePeanutBalanceModalShown(true)
                            if (selectedPaymentMethod) {
                                handleMethodClick(selectedPaymentMethod, true)
                            }
                            setSelectedPaymentMethod(null)
                        },
                    },
                ]}
                preventClose={false}
            />
        </div>
    )
}
