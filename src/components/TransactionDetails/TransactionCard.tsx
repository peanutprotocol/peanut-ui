import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import IndicatorDot from '@/components/Global/IndicatorDot'
import TransactionAvatarBadge from '@/components/TransactionDetails/TransactionAvatarBadge'
import { getBankAccountCountryCode } from '@/constants/countryCurrencyMapping'
import { type TransactionType } from '@/components/TransactionDetails/transaction-types'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { TRANSACTION_NAME_KEYS, translateTransactionName } from '@/components/TransactionDetails/transaction-name-keys'
import { requestedInCurrency } from '@/components/TransactionDetails/transaction-details.utils'
import { tokenSymbolForDisplay } from '@/components/TransactionDetails/receipt-conversion.utils'
import {
    hasUserProfile,
    isCardPaymentEntry,
    isPerkReward,
} from '@/components/TransactionDetails/transaction-predicates'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { formatNumberForDisplay, printableUserHandle, isStableCoin, shortenStringLong } from '@/utils/general.utils'
import {
    getAvatarUrl,
    getTransactionSign,
    isOpenRequestDisplay,
    isTestTransaction,
    PENDING_AMOUNT_STATUSES,
    STRUCK_AMOUNT_STATUSES,
} from '@/utils/history.utils'
import { formatAmountNumber, formatBankAmount } from '@/utils/currency'
import React, { lazy, Suspense, useEffect, useRef } from 'react'
import { twMerge } from '@/utils/tw'
import Image from 'next/image'
import { isAddress } from 'viem'
import { usePrimaryNameServer } from '@/hooks/usePrimaryNameServer'
import { normalizeEnsName } from '@/utils/ens-name.utils'
import Badge, { type IconStatusType } from '../Global/Badges/Badge'
import { VerifiedUserLabel } from '../UserHeader'
import { MerchantLogoIcon } from './MerchantLogoIcon'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import LazyLoadErrorBoundary from '@/components/Global/LazyLoadErrorBoundary'
import { LOGO } from '@/assets/brand'
import InvitesIcon from '../Home/InvitesIcon'
import { useRouter } from 'next/navigation'
import { profileUrl } from '@/utils/native-routes'

// Lazy load transaction details drawer (~40KB) to reduce initial bundle size
// Only loaded when user taps a transaction to view details
// Wrapped in error boundary to gracefully handle chunk load failures
const TransactionDetailsDrawer = lazy(() =>
    import('@/components/TransactionDetails/TransactionDetailsDrawer').then((mod) => ({
        default: mod.TransactionDetailsDrawer,
    }))
)

interface TransactionCardProps {
    type: TransactionType
    name: string
    amount: number // For USD, this amount might come signed from mapTransactionDataForDrawer
    status?: IconStatusType
    initials?: string
    position?: CardPosition
    transaction: TransactionDetails
    arriving?: boolean
    isPending?: boolean
    haveSentMoneyToUser?: boolean
    hideTxnAmount?: boolean
    /** whether this row's receipt drawer is open — computed by the LIST from
     *  useTransactionDetailsDrawer, so N rows don't each subscribe to `?tx=` */
    isSelected: boolean
    /** the list's (stable) useTransactionDetailsDrawer callbacks */
    onOpen: (transaction: TransactionDetails) => void
    onClose: () => void
}

/**
 * component to display a single transaction entry in a list format.
 * it handles displaying the avatar/icon, name, amount, status,
 * and opens a transaction details drawer when clicked.
 */
const TransactionCard: React.FC<TransactionCardProps> = ({
    type,
    name,
    amount,
    status,
    initials = '',
    position = 'middle',
    transaction,
    arriving,
    isPending = false,
    haveSentMoneyToUser = false,
    hideTxnAmount = false,
    isSelected,
    onOpen,
    onClose,
}) => {
    // mount the (lazy, vaul) drawer only once this row has been selected —
    // keeps N history rows from each carrying a mounted dialog, while the
    // ref keeps it mounted through the close animation. Written in an effect
    // (not during render) so a discarded render can't leak the flag.
    const hasBeenSelectedRef = useRef(false)
    useEffect(() => {
        if (isSelected) hasBeenSelectedRef.current = true
    }, [isSelected])
    const { triggerHaptic } = useAppHaptic()
    const router = useRouter()
    const t = useAppTranslations('transaction')

    const handleClick = () => {
        triggerHaptic()
        onOpen(transaction)
    }

    const canNavigateToProfile = hasUserProfile(transaction)

    // Tap the name → the counterparty's profile (to repeat the send/request);
    // the rest of the card still opens the details drawer (VerifiedUserLabel
    // stops the name tap from bubbling to the card's drawer handler).
    const handleNameClick = () => {
        triggerHaptic()
        router.push(profileUrl(transaction.userName))
    }

    const isLinkTx = transaction.extraDataForDrawer?.isLinkTransaction ?? false
    const isPerkRewardEntry = isPerkReward(transaction)
    // respect user's showFullName preference: use fullName only if showFullName is true, otherwise use username
    const userNameForAvatar =
        transaction.showFullName && transaction.fullName ? transaction.fullName : transaction.userName
    const avatarUrl = getAvatarUrl(transaction)
    // check if this is a test transaction (setup confirmation)
    const isTest = isTestTransaction(name)

    // FE-generated labels carry a catalog key — localize; real counterparty
    // names (usernames, merchants, addresses) pass through as data.
    // A card refund row leads with the shop, as its spend row does: the line under it already says Refund.
    const refundShop =
        transaction.nameKey === TRANSACTION_NAME_KEYS.refundFrom ? transaction.nameParams?.name : undefined
    const localizedName =
        refundShop ??
        (transaction.nameKey ? translateTransactionName(t, transaction.nameKey, transaction.nameParams) : name)
    // a refund with no shop is titled Refund, so the same word under it says nothing
    const titleIsLabel = transaction.nameKey === TRANSACTION_NAME_KEYS.refund

    // ENS reverse-lookup for raw addresses; hook is a no-op when name is a username.
    const { primaryName } = usePrimaryNameServer(isAddress(name) ? name : undefined)
    let displayName = normalizeEnsName(primaryName) ?? localizedName
    // Shortens crypto addresses AND raw UUIDs (usernameless Peanut users whose
    // `identifier` arrives as a userId) so the feed row never renders a 36-char
    // string.
    const shortened = printableUserHandle(displayName)
    if (shortened !== displayName) {
        displayName = shortened
    } else if ((type === 'pay' || type === 'card_pay') && displayName.length > 19) {
        displayName = shortenStringLong(displayName, 0, 16)
    }

    const sign = getTransactionSign(transaction)
    let usdAmount = amount
    // `currency.amount` is treated as the USD-equivalent ONLY when it's
    // actually denominated in USD — that's the cross-token-withdraw case
    // (amount=ETH destination, currency={USD-equiv, USD}). For local-fiat
    // currency blocks (ARS / BRL on Manteca QR pays + Rain card spends with
    // a non-USD merchant) `amount` is already the USD-denominated value and
    // `currency` just carries the local fiat for the "≈ X" subtext below.
    // Without the USD guard the activity row would render the ARS amount
    // formatted as `$X` (e.g. `$40,200` for a $30.24 BOYACA card spend).
    const currencyCodeForUsdCheck = transaction.currency?.code?.toUpperCase()
    if (!isStableCoin(transaction.tokenSymbol ?? 'USDC') && currencyCodeForUsdCheck === 'USD') {
        usdAmount = Number(transaction.currency?.amount ?? amount)
    }

    // The receipt's amount format: cents shown, no ".00" on a round amount.
    // The row used to drop a trailing zero, so the list said "$12.5" beside a
    // receipt that said "$12.50".
    const formattedAmount = formatBankAmount(Math.abs(usdAmount), 'USD')
    const formattedTotalAmountCollected = formatBankAmount(transaction.totalAmountCollected, 'USD')

    // a deposit that never reaches the balance shows the exact amount the bank
    // sent, unsigned (TASK-23245)
    const depositKind = transaction.extraDataForDrawer?.depositKind
    const depositAmountDisplay = transaction.extraDataForDrawer?.depositAmountDisplay
    const isVerificationDeposit = depositKind === 'verification'

    let displayAmount = `${sign}${formattedAmount}`

    if (depositKind && depositAmountDisplay) {
        displayAmount = depositAmountDisplay
    } else if (transaction.isRequestPotLink && Number(transaction.amount) > 0) {
        displayAmount = `${formattedTotalAmountCollected} / ${formattedAmount}`
    } else if (transaction.isRequestPotLink && Number(transaction.amount) === 0) {
        displayAmount = formattedTotalAmountCollected
    }

    let currencyDisplayAmount: string | undefined
    // Secondary line preference:
    //   1. Local fiat (e.g. ARS for Manteca off-ramp) via currency.code/amount
    //   2. Destination token (e.g. ETH for cross-token withdraw) via amount + tokenSymbol
    // Skip both for USD / USD-pegged stablecoins to avoid `$0.10 / ≈ USDC 0.10` noise.
    const ccyCode = transaction.currency?.code.toUpperCase()
    const tokenSymbolUpper = (transaction.tokenSymbol ?? '').toUpperCase()
    // A pending Bridge OFFRAMP row ships `currency.amount` blanked (see
    // completeHistoryEntry's OFFRAMP branch) rather than the unconverted
    // crypto-leg figure mislabeled as fiat — require it to actually parse
    // before rendering the "≈ CODE" line, so a still-pending row falls
    // through to the token-amount line below instead of showing a number
    // that reads as converted but isn't.
    const hasValidCurrencyAmount =
        !!transaction.currency?.amount && Number.isFinite(Number(transaction.currency.amount))
    // a request asked in euros says so under its dollar figures
    const requestedAmountDisplay = requestedInCurrency(transaction)
    if (depositKind) {
        // the bank's own amount is already the headline, so no second line
        currencyDisplayAmount = undefined
    } else if (requestedAmountDisplay) {
        currencyDisplayAmount = t('requestedInCurrency', { amount: requestedAmountDisplay })
    } else if (
        transaction.currency &&
        ccyCode &&
        ccyCode !== 'USD' &&
        !isStableCoin(ccyCode) &&
        hasValidCurrencyAmount
    ) {
        currencyDisplayAmount = `≈ ${ccyCode} ${formatAmountNumber(transaction.currency.amount)}`
    } else if (
        tokenSymbolUpper &&
        tokenSymbolUpper !== 'USD' &&
        !isStableCoin(tokenSymbolUpper) &&
        transaction.tokenAmount
    ) {
        const formattedTokenAmount = formatNumberForDisplay(transaction.tokenAmount, { maxDecimals: 6 })
        currencyDisplayAmount = `≈ ${formattedTokenAmount} ${tokenSymbolForDisplay(transaction.tokenSymbol ?? tokenSymbolUpper)}`
    }

    // States board 17966:12128 amount treatment — the single place both the
    // home widget and the history page inherit:
    //   incoming successful = "+" prefix, no badge (see getTransactionSign)
    //   pending family      = greyed amount + pending chip
    //   cancelled           = strikethrough, no chip
    //   failed              = strikethrough + failed chip
    //   refunded            = strikethrough + refund chip (board is silent; kept from before)
    // Status families come from history.utils so they stay in lockstep with
    // STATUS_SHOWS_SIGN (the sign rule) — don't re-list statuses here.
    //
    // Carve-out (kept from the old isDeclinedCardSpend rule): a FAILED card
    // REFUND is money still owed to the user — striking it through reads as
    // "this credit never counted". It keeps the failed chip but not the strike.
    const isFailedCardRefund =
        status === 'failed' &&
        isCardPaymentEntry(transaction) &&
        !!transaction.extraDataForDrawer?.cardPayment?.isRefund
    // Open requests (unfulfilled request links + pots) are exempt from the
    // pending treatment — no greyed amount, no pending chip. See
    // isOpenRequestDisplay for the reasoning; PR #2813 review.
    const isOpenRequest = isOpenRequestDisplay(transaction)
    // Card SPENDS are exempt from the greyed amount only (ruled 2026-09-03,
    // Kush): an authorized card spend is money already committed, so the grey
    // read as "amount in doubt". The pending chip stays. Refunds are NOT
    // exempt — a pending refund credit has not settled, full-strength would
    // overpromise. Block-based predicate on purpose — card entries arrive
    // with legacy kinds (see isFxBearingFlow).
    const isCommittedCardSpend =
        isCardPaymentEntry(transaction) && !transaction.extraDataForDrawer?.cardPayment?.isRefund
    const isPendingAmount = !!status && PENDING_AMOUNT_STATUSES.has(status) && !isOpenRequest && !isCommittedCardSpend
    // a verification deposit is cancelled on the wire, but the user still has
    // to read its amount, so it is never struck through
    const isStruckAmount =
        !!status && STRUCK_AMOUNT_STATUSES.has(status) && !isFailedCardRefund && !isVerificationDeposit
    const showStatusChip =
        !!status &&
        status !== 'completed' &&
        status !== 'closed' &&
        status !== 'cancelled' &&
        !(isOpenRequest && PENDING_AMOUNT_STATUSES.has(status))

    // Settlement cleared at a different amount than authorized (tip / FX
    // true-up) — flag the row so the balance impact isn't invisible in the
    // feed; the receipt carries the authorized/adjustment breakdown. Refunds
    // excluded like isFailedCardRefund above — a refund-auth that clears at
    // a different amount would otherwise render "Refund · Adjusted".
    const isAdjustedCardSpend =
        isCardPaymentEntry(transaction) &&
        Boolean(transaction.extraDataForDrawer?.cardPayment?.settlementAdjusted) &&
        !transaction.extraDataForDrawer?.cardPayment?.isRefund

    // Rain enriches a card spend with the merchant's own brand logo. Show it
    // in the row's leading slot when present; the generic card badge stays as
    // the fallback (used when there is no logo, and when the URL fails to load).
    const merchantLogo = isCardPaymentEntry(transaction)
        ? transaction.extraDataForDrawer?.cardPayment?.merchantLogo
        : null

    const genericBadge = (
        <TransactionAvatarBadge
            initials={initials}
            userName={userNameForAvatar}
            person={transaction.peer}
            isPeer={transaction.isPeerActuallyUser}
            isLinkTransaction={isLinkTx}
            transactionType={type}
            refundOf={transaction.extraDataForDrawer?.refundOf}
            status={status}
            size="s"
            countryCode={
                transaction.savedBankCountryCode ??
                getBankAccountCountryCode(transaction.bankAccountDetails, transaction.currency?.code)
            }
        />
    )

    // txn avatar handles icon/initials/colors — the row's leading slot
    const leading = isTest ? (
        // the 32 px slot of every other row, so its title lines up with theirs
        <div className={'relative flex size-8 items-center justify-center rounded-full'}>
            <Image src={LOGO} alt="Peanut Logo" className="size-8 object-contain" width={30} height={30} />
        </div>
    ) : isPerkRewardEntry ? (
        <IconBubble {...CONCEPT_ICONS.rewards} size="s" />
    ) : avatarUrl ? (
        <div className={'relative flex size-8 items-center justify-center rounded-full'}>
            <Image src={avatarUrl} alt="Icon" className="size-8 object-contain" width={30} height={30} />
        </div>
    ) : merchantLogo ? (
        <MerchantLogoIcon src={merchantLogo} fallback={genericBadge} />
    ) : (
        genericBadge
    )

    return (
        <>
            {/* the clickable row — figma list-item board anatomy */}
            {/* ph-sensitive: the row can show a counterparty's real name; autocapture keeps the click, not the text */}
            <ListItem
                className={twMerge('ph-sensitive', arriving && 'app-arrival')}
                position={position}
                onClick={handleClick}
                data-testid="transaction-card"
                leading={leading}
                title={
                    <div className="flex min-w-0 flex-row items-center gap-2">
                        {isPending && <IndicatorDot className="h-2 w-2 animate-pulsate" />}
                        <div className="min-w-0 flex-1">
                            <VerifiedUserLabel
                                username={transaction.userName}
                                name={displayName}
                                isVerified={transaction.isVerified}
                                haveSentMoneyToUser={haveSentMoneyToUser}
                                onNameClick={canNavigateToProfile ? handleNameClick : undefined}
                            />
                        </div>
                    </div>
                }
                body={
                    titleIsLabel && !(showStatusChip && status) ? undefined : (
                        <div className="flex items-center gap-1">
                            {!titleIsLabel && (
                                <span>
                                    {isTest
                                        ? t('type.setup')
                                        : isPerkRewardEntry
                                          ? t('type.reward')
                                          : isVerificationDeposit && transaction.extraDataForDrawer?.payerName
                                            ? transaction.extraDataForDrawer.payerName
                                            : t(transaction.actionLabelKey ?? getActionLabelKey(type, status))}
                                </span>
                            )}
                            {isVerificationDeposit ? (
                                // the money went back to the sender: design.md "Returned", grey neutral
                                <Badge status="neutral" customText={t('returnedStatus')} />
                            ) : (
                                showStatusChip && status && <Badge type="icon" status={status} />
                            )}
                            {isAdjustedCardSpend && <span>{t('adjustedSuffix')}</span>}
                        </div>
                    )
                }
                trailing={
                    isTest ? (
                        <InvitesIcon animate={false} className="size-4" />
                    ) : (
                        <div className="flex flex-col items-end gap-1">
                            {hideTxnAmount ? (
                                // mirror the unmasked structure (two lines when a
                                // secondary currency line exists) so toggling the
                                // balance visibility does not change the row height
                                <>
                                    <span className="text-body-m-semibold text-foreground-primary">****</span>
                                    {currencyDisplayAmount && (
                                        <span className="text-body-s text-foreground-secondary">****</span>
                                    )}
                                </>
                            ) : (
                                <>
                                    <span
                                        className={twMerge(
                                            'text-body-m-semibold text-foreground-primary',
                                            isPendingAmount && 'opacity-40',
                                            isStruckAmount && 'line-through'
                                        )}
                                    >
                                        {displayAmount}
                                    </span>
                                    {currencyDisplayAmount && (
                                        <span
                                            className={twMerge(
                                                'text-body-s text-foreground-secondary',
                                                isPendingAmount && 'opacity-40',
                                                isStruckAmount && 'line-through'
                                            )}
                                        >
                                            {currencyDisplayAmount}
                                        </span>
                                    )}
                                </>
                            )}
                        </div>
                    )
                }
            />

            {/* Transaction Details Drawer */}
            <LazyLoadErrorBoundary>
                <Suspense fallback={null}>
                    <TransactionDetailsDrawer
                        isOpen={isSelected}
                        onClose={onClose}
                        transaction={isSelected || hasBeenSelectedRef.current ? transaction : null}
                        transactionAmount={displayAmount}
                        avatarUrl={avatarUrl}
                    />
                </Suspense>
            </LazyLoadErrorBoundary>
        </>
    )
}

const TYPE_LABEL_KEYS = {
    send: 'type.send',
    receive: 'type.receive',
    request: 'type.request',
    withdraw: 'type.withdraw',
    cashout: 'type.cashout',
    claim_external: 'type.claim_external',
    bank_claim: 'type.bank_claim',
    bank_withdraw: 'type.bank_withdraw',
    add: 'type.add',
    bank_deposit: 'type.bank_deposit',
    bank_request_fulfillment: 'type.bank_request_fulfillment',
    pay: 'type.pay',
    card_pay: 'type.card_pay',
    refund: 'type.refund',
} as const satisfies Record<TransactionType, string>

/** Catalog key for the row's action label — refunded rows read "Refund"
 *  regardless of the underlying type. */
function getActionLabelKey(type: TransactionType, status?: IconStatusType) {
    return TYPE_LABEL_KEYS[status === 'refunded' ? 'refund' : type]
}

// memo: history is an unvirtualized infinite list — without this, any
// drawer open/close re-rendered every loaded row (each row read `?tx=`).
export default React.memo(TransactionCard)
