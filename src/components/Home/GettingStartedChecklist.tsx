'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import { Section } from '@/components/0_Bruddle/Section'
import Card from '@/components/Global/Card'
import PeanutMascot from '@/components/Global/PeanutMascot'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS, type ConceptIcon } from '@/components/0_Bruddle/conceptIcons'
import Badge from '@/components/Global/Badges/Badge'
import FirstPaymentChooser from '@/components/Home/FirstPaymentChooser'
import { KycGateDepositDrawer } from '@/components/Home/KycGateDepositDrawer'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useModalsContext } from '@/context/ModalsContext'
import { BANK_HUB_PATH, bankAccountDetailsHref } from '@/features/add-money/addMoneyMethods'
import { useDepositAccountsEnabled } from '@/features/deposit-accounts/useDepositAccountsEnabled'
import { useResidenceRestrictions } from '@/hooks/useResidenceRestrictions'
import {
    formatGateAmount,
    gateUsdLeft,
    isGatePaymentConfirming,
    kycGateMode,
    offersPayment,
} from '@/features/paperwork-verification/kycGate'
import { useKycGate } from '@/features/paperwork-verification/useKycGate'
import { useWallet } from '@/hooks/wallet/useWallet'
import { checklistProgress, type OnboardingState } from '@/utils/activation-step.utils'
import { KycStatusDrawer } from '@/components/Kyc/KycStatusDrawer'
import posthog from 'posthog-js'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { SignupPreferences } from '@/types/signup-preferences'
import type { AddMoneyRow, IdCheckRow } from '@/features/home/homeVerification'
import { STATUS_WORD_KEYS } from '@/features/kyc-features/statusWordKeys'

type SignupPaymentChannel = SignupPreferences['paymentChannel']

type ChecklistItemId = 'create-account' | 'verify-identity' | 'add-money' | 'first-payment'

interface ChecklistItem {
    id: ChecklistItemId
    /** a product concept's item spreads CONCEPT_ICONS; the account step is Peanut's own (yellow) */
    bubble: ConceptIcon
    label: string
    /** always one line (copy sized for 320px), in every state, so every row is the same height */
    sub: string | null
    done: boolean
    /** open but nothing to do yet (documents in review) */
    inReview?: boolean
    /** the row holds its place while its content is unknown (card eligibility loading) */
    pending?: boolean
    /** done and still tappable: the ID check opens its status, which names any follow-up a feature asks for */
    opensWhenDone?: boolean
    onTap?: () => void
}

/** card or QR open: the row leads with the QR only for a user who chose it at signup, and with the card otherwise */
const firstPaymentBubble = (route: Exclude<OnboardingState['firstPaymentRoute'], 'none'>, choseQr: boolean) =>
    route === 'qr' || (route !== 'card' && choseQr) ? CONCEPT_ICONS.qrPay : CONCEPT_ICONS.card

const FIRST_PAYMENT_NOTE_KEY = {
    card_qr: 'firstPaymentCardNote',
    card: 'firstPaymentCardOnlyNote',
    qr: 'firstPaymentQrNote',
} as const

/** once a card is issued or applied for, the row says to pay with it, not to get it */
const FIRST_PAYMENT_HELD_CARD_NOTE_KEY = {
    card_qr: 'firstPaymentHeldCardQrNote',
    card: 'firstPaymentHeldCardNote',
    qr: 'firstPaymentQrNote',
} as const

/** What the checklist says about verification (TASK-25133, spec 6.1), decided in `homeVerification.ts`. */
export interface ChecklistVerification {
    idRow: IdCheckRow
    addMoney: AddMoneyRow
    /** the declared card's word, or null for today's line */
    cardWord: 'under_review' | 'not_approved' | null
}

const ID_ROW_KEY = {
    start: 'verifyIdentityNote',
    continue: 'continueIdCheck',
    in_review: 'documentsInReview',
    selfie_retake: 'selfieRetake',
    done: 'verifyIdentityDone',
} as const

/** the pulse placeholder for a one-line subtitle (design.md skeleton recipe) */
const SubtitleSkeleton = () => (
    // the line box stays 20px, the text line's height, so the row does not jump
    <span aria-hidden className="flex h-5 items-center">
        <span className="h-3 w-32 animate-pulse rounded bg-background-skeleton" />
    </span>
)

/**
 * The Home onboarding checklist (TASK-23054). Its top card holds the
 * progress bar, under the "Welcome to Peanut" greeting while that lasts
 * (useHomeWelcome). It shows every open row and only the
 * latest done one. Rows: Create account ✓ · Verify
 * identity · Add money · First payment. Home shows it until every row
 * is done; the rules for each row live in resolveOnboarding. The payment row
 * appears only for a user who can make an activating spend (card or QR).
 *
 * Every open row stays tappable, in any order: money can arrive before the ID
 * check. Every row has the same ListItem border (Hugo, 2026-09-25): the next
 * step shows only by its order and its chevron. The done ID check stays
 * tappable too: its status (/verify) names any document a feature still asks
 * for, such as the card's proof of address.
 */
const GettingStartedChecklist = ({
    onboarding,
    showWelcome = true,
    onStartIdentityCheck,
    signupPaymentChannel,
    verification,
    onAccountStep,
    refusalTitleKey,
}: {
    onboarding: OnboardingState
    verification: ChecklistVerification
    /** a final ID refusal's own title from the one rule (`identityRejection`); the row's line otherwise */
    refusalTitleKey?: string
    /** starts the step an account asks for (ActivationCTAs owns the flow) */
    onAccountStep: (currency: string) => void
    showWelcome?: boolean
    /** how the user said at signup they would pay; null on accounts made before the question */
    signupPaymentChannel?: SignupPaymentChannel | null
    /**
     * Starts the ID check. ActivationCTAs picks the start, by flow and then by
     * residence, so the row itself never routes (Slava via Hugo, 2026-09-26:
     * never the Accounts list).
     */
    onStartIdentityCheck?: () => void
}) => {
    const t = useTranslations('home.gettingStarted')
    const tKyc = useTranslations('kyc')
    const tRoot = useTranslations()
    const tDrawers = useTranslations('verification.drawers')
    const router = useRouter()
    const { setIsQRScannerOpen } = useModalsContext()
    const restrictions = useResidenceRestrictions()
    // the gate before the first ID check: the rows say what opens it, and the ID row opens its screen on /verify
    const gate = useKycGate()
    const depositAccountsEnabled = useDepositAccountsEnabled()
    const { spendableBalance, isSpendableBalanceSettled } = useWallet()
    // a settled live zero only: a balance loading or refreshing (a deposit landing) keeps the payment row as it is
    const noMoney = isSpendableBalanceSettled && spendableBalance === 0n
    const [isChooserOpen, setIsChooserOpen] = useState(false)
    // the identity status drawer: what the check needs, and its one fix
    const [isStatusDrawerOpen, setIsStatusDrawerOpen] = useState(false)
    // keeps the drawer mounted while the verification it started runs
    const [keepStatusDrawerMounted, setKeepStatusDrawerMounted] = useState(false)
    // opens the gate's $10 crypto drawer (place='kyc_gate') for deposit-arm users instead of generic /add-money
    const [isGateDepositOpen, setIsGateDepositOpen] = useState(false)

    const { verify, addMoneyDone, firstPaymentDone, firstPaymentRoute } = onboarding
    const { idRow, addMoney, cardWord } = verification

    // the rows, and the QR payment the chooser shares with the payment row
    const { items, payByQr } = useMemo(() => {
        const tap = (id: ChecklistItemId, action: () => void) => () => {
            posthog.capture(ANALYTICS_EVENTS.HOME_CHECKLIST_ITEM_CLICKED, { item: id })
            action()
        }
        const idNeedsAction = idRow === 'selfie_retake' || idRow === 'action_needed'
        const accountNeedsAction = !addMoneyDone && addMoney.kind === 'account' && addMoney.word === 'action_needed'
        const accountName = (currency: string, transfer: boolean) =>
            transfer ? currency : tDrawers('accountName', { currency })
        const gated = gate !== null && idRow === 'start'
        // a person who chooses picks on the gate itself, so Home sends them there as it does for the payment
        const gateChoice = offersPayment(gate?.choice)
        const gateMode = gate ? (gateChoice ? 'payment' : kycGateMode(gate)) : null
        const gateAmount = gate ? formatGateAmount(gate, gate.requiredUsd) : ''
        const gateLeft = gate ? formatGateAmount(gate, gateUsdLeft(gate)) : ''
        const gatePartly = gated && gateMode === 'deposit' && gate.depositedUsd > 0
        const addMoneyRowDone = addMoneyDone && !(gated && gateMode === 'deposit')
        const openIdCheck = () => {
            if (gated) {
                router.push('/verify')
            } else if (verify !== 'todo') {
                // the check's own status: its fix (resubmit, or
                // the email collision's way out), "in review", or
                // verified with what a feature still asks for (/verify)
                setIsStatusDrawerOpen(true)
            } else {
                // the start picks the flow, then the residence (ActivationCTAs)
                onStartIdentityCheck?.()
            }
        }
        // a request opens its step; an already-opened bank account at $0 goes straight to its details
        const openAddMoney = () => {
            if (gated && gateMode === 'deposit' && gate.cardOffered) {
                // the gate's own screen offers the card beside crypto
                router.push('/verify')
            } else if (gated && gateMode === 'deposit') {
                setIsGateDepositOpen(true)
            } else if (addMoney.kind === 'account' && accountNeedsAction) {
                onAccountStep(addMoney.account.currency)
            } else if (addMoney.kind === 'open_account') {
                router.push(bankAccountDetailsHref(addMoney.account.corridor))
            } else if (addMoney.kind === 'open_accounts') {
                router.push(BANK_HUB_PATH)
            } else {
                router.push('/add-money')
            }
        }
        // a QR cannot be paid with nothing in: the scanner was a dead end for 243 people (Release 171
        // replays, pattern 1), so money comes first. Before the ID check every Add money way says to verify
        // first, so the check comes first. A balance loading or refreshing keeps the scanner.
        const payByQr = () => {
            if (!noMoney) setIsQRScannerOpen(true)
            else if (verify === 'done' || verify === 'failed') openAddMoney()
            else openIdCheck()
        }
        // a row that names the card's status is about the card, whatever the signup choice was
        const choseQr = signupPaymentChannel === 'qr' && !cardWord
        const rows: ChecklistItem[] = [
            {
                id: 'create-account',
                bubble: { icon: 'user-plus', color: 'yellow' },
                label: t('createAccount'),
                sub: t('createAccountDone'),
                done: true,
            },
            {
                id: 'verify-identity',
                bubble: idNeedsAction ? { ...CONCEPT_ICONS.verification, color: 'yellow' } : CONCEPT_ICONS.verification,
                label: t('verifyIdentity'),
                sub: gated
                    ? isGatePaymentConfirming(gate)
                        ? t('verifyIdentityPaymentConfirming')
                        : gateChoice
                          ? t('verifyIdentityUnlockFirst')
                          : gateMode === 'payment'
                            ? t('verifyIdentityPaymentFirst', { amount: gateAmount })
                            : gatePartly
                              ? t('verifyIdentityDepositMore', { left: gateLeft })
                              : t('verifyIdentityDepositFirst', { amount: gateAmount })
                    : idRow === 'action_needed'
                      ? tKyc('actionNeeded')
                      : idRow === 'failed'
                        ? tRoot((refusalTitleKey ?? 'home.verification.documentsRefusedTitle') as never)
                        : t(ID_ROW_KEY[idRow]),
                done: idRow === 'done',
                inReview: idRow === 'in_review',
                opensWhenDone: true,
                // a final decision has no step for the user: support is on
                // the blocked card this list replaces once it is hidden
                onTap: verify === 'failed' ? undefined : tap('verify-identity', openIdCheck),
            },
            {
                id: 'add-money',
                bubble: { ...CONCEPT_ICONS.addMoney, icon: 'plus', ...(accountNeedsAction && { color: 'yellow' }) },
                label: t('addMoney'),
                // A residence no bank provider onboards drops the bank half
                // rather than offering a route that cannot deliver.
                sub: addMoneyRowDone
                    ? t('addMoneyDone')
                    : gated && gateMode === 'deposit'
                      ? gatePartly
                          ? t('addMoneyGateMore', { left: gateLeft })
                          : t('addMoneyGateNote', { amount: gateAmount })
                      : addMoney.kind === 'open_account'
                        ? t('addMoneyOpenAccount', { currency: addMoney.account.currency })
                        : addMoney.kind === 'open_accounts'
                          ? t('addMoneyOpenAccounts')
                          : addMoney.kind === 'account'
                            ? t('rowStatus', {
                                  name: accountName(addMoney.account.currency, addMoney.account.transfer),
                                  status: tRoot(STATUS_WORD_KEYS[addMoney.word]),
                              })
                            : restrictions.banking
                              ? t('addMoneyRoutesNoBank')
                              : depositAccountsEnabled
                                ? t('addMoneyStandingAccounts')
                                : t('addMoneyRoutes'),
                done: addMoneyRowDone,
                onTap: tap('add-money', openAddMoney),
            },
        ]
        // the deposit opens the ID check, so Add money is the next step: order is how the list says "next"
        if (gated && gateMode === 'deposit') rows.splice(1, 2, rows[2], rows[1])
        if (firstPaymentRoute === 'pending') {
            rows.push({
                id: 'first-payment',
                bubble: firstPaymentBubble('pending', choseQr),
                label: t('firstPayment'),
                sub: null,
                done: false,
                pending: true,
            })
        } else if (firstPaymentRoute !== 'none') {
            const route = firstPaymentRoute
            rows.push({
                id: 'first-payment',
                bubble: firstPaymentBubble(route, choseQr),
                label: t('firstPayment'),
                sub: cardWord
                    ? t('rowStatus', { name: tRoot('card.entry.navTitle'), status: tRoot(STATUS_WORD_KEYS[cardWord]) })
                    : t((onboarding.cardHeld ? FIRST_PAYMENT_HELD_CARD_NOTE_KEY : FIRST_PAYMENT_NOTE_KEY)[route]),
                done: firstPaymentDone,
                onTap: tap('first-payment', () => {
                    // With nothing in, the tap follows the row's icon. The card's own flow funds its $10 in
                    // place (Release 171 review round 2); a QR needs money first.
                    if (route === 'card' || (route === 'card_qr' && noMoney && !choseQr)) router.push('/card')
                    else if (route === 'card_qr' && !noMoney) setIsChooserOpen(true)
                    else payByQr()
                }),
            })
        }
        return { items: rows, payByQr }
    }, [
        onboarding.cardHeld,
        addMoney,
        cardWord,
        gate,
        idRow,
        onAccountStep,
        refusalTitleKey,
        tDrawers,
        tRoot,
        addMoneyDone,
        depositAccountsEnabled,
        firstPaymentDone,
        firstPaymentRoute,
        noMoney,
        restrictions.banking,
        onStartIdentityCheck,
        signupPaymentChannel,
        router,
        setIsQRScannerOpen,
        t,
        tKyc,
        verify,
    ])

    // the bar and the count cover every row; the list shows every open row and
    // only the latest done one, so finished steps do not crowd out what is next
    const { done: doneCount, total } = checklistProgress(onboarding)
    const completionPercent = Math.round((doneCount / total) * 100)
    const latestDoneId = items.filter((item) => item.done).at(-1)?.id
    const visibleItems = items.filter((item) => !item.done || item.id === latestDoneId)

    const viewedRef = useRef(false)
    useEffect(() => {
        if (!viewedRef.current) {
            viewedRef.current = true
            posthog.capture(ANALYTICS_EVENTS.HOME_CHECKLIST_VIEWED, { first_payment_route: firstPaymentRoute })
        }
    }, [firstPaymentRoute])

    return (
        <Section>
            {/* the welcome and the progress head the list, so the block reads as one group */}
            <ListGroup className="bg-background-default">
                <Card className="flex flex-col gap-3 p-4" data-testid="onboarding-progress">
                    {showWelcome && (
                        <div className="flex items-center justify-between gap-3" data-testid="onboarding-welcome">
                            <div className="flex min-w-0 flex-col gap-0.5">
                                {/* es writes "Bienvenid@", which screen readers read as "arroba":
                                the visible title is hidden from them and a spoken form is read instead */}
                                <span className="text-heading-card text-foreground-primary">
                                    <span aria-hidden>{t('welcomeTitle')}</span>
                                    <span className="sr-only">{t('welcomeTitleSpoken')}</span>
                                </span>
                                <span className="text-body-s text-foreground-secondary">
                                    {t('welcomeBody', { count: items.length - doneCount })}
                                </span>
                            </div>
                            {/* the waving mascot on a soft badge-accent circle (Hugo's pick, 2026-09-25);
                            PeanutMascot shows a still frame under reduced motion */}
                            <div className="relative size-16 shrink-0">
                                <span
                                    aria-hidden
                                    className="absolute inset-1 rounded-full bg-background-badge-accent"
                                />
                                <PeanutMascot pose="waving-hello" alt="" className="relative size-full" />
                            </div>
                        </div>
                    )}
                    <div className="flex flex-col gap-2">
                        <span className="text-body-s text-foreground-secondary">
                            {t('progress', { done: doneCount, total: items.length })}
                        </span>
                        <ProgressBar value={completionPercent} fillClassName="bg-background-icon-bubble-green" />
                    </div>
                </Card>
                {visibleItems.map((item) => {
                    const tappable = (!item.done || !!item.opensWhenDone) && !!item.onTap
                    return (
                        <ListItem
                            key={item.id}
                            data-testid={`checklist-${item.id}`}
                            leading={<IconBubble {...item.bubble} size="s" />}
                            title={item.label}
                            truncate
                            // one line in every state: done, open, in review and pending
                            // rows share one height (Hugo, 2026-09-25)
                            body={item.pending ? <SubtitleSkeleton /> : item.sub}
                            // icon chips, not text pills: the status word is on the
                            // subtitle line, and a pill would push it past one line at 320px
                            trailing={
                                item.done ? (
                                    <Badge status="completed" type="icon" />
                                ) : item.inReview ? (
                                    <Badge status="processing" type="icon" />
                                ) : undefined
                            }
                            chevron={tappable}
                            onClick={tappable ? item.onTap : undefined}
                        />
                    )
                })}
            </ListGroup>
            {(isStatusDrawerOpen || keepStatusDrawerMounted) && (
                <KycStatusDrawer
                    isOpen={isStatusDrawerOpen}
                    onClose={() => setIsStatusDrawerOpen(false)}
                    onKeepMounted={setKeepStatusDrawerMounted}
                />
            )}
            {firstPaymentRoute === 'card_qr' && (
                <FirstPaymentChooser open={isChooserOpen} onClose={() => setIsChooserOpen(false)} onScanQr={payByQr} />
            )}
            {isGateDepositOpen && gate && (
                <KycGateDepositDrawer targetUsd={gateUsdLeft(gate)} onClose={() => setIsGateDepositOpen(false)} />
            )}
        </Section>
    )
}

export default GettingStartedChecklist
