'use client'

/**
 * action list for claim flow
 *
 * shows available methods for claiming a send link:
 * - continue with peanut (creates account)
 * - bank transfer (requires kyc)
 * - mercadopago/pix (claims to a new peanut account, then withdraw)
 * - external wallet (claim to any address)
 *
 * the alternate rails are for recipients we cannot identify as Peanut users.
 * once a session or a passkey from an earlier registration says otherwise, the
 * screen collapses to the Peanut option alone
 *
 * handles invite link logic - shows invite modal before allowing
 * non-peanut claim methods
 *
 * note: request payment flows use RequestPotActionList instead
 */

import Badge from '../../Global/Badges/Badge'
import IconStack from '../../Global/IconStack'
import { ClaimBankFlowStep, useClaimBankFlow } from '@/context/ClaimBankFlowContext'
import { toInviteCode, inviteFlowUrl } from '@/utils/general.utils'
import { type ClaimLinkData } from '@/services/sendLinks'
import { formatUnits } from 'viem'
import { useContext, useMemo, useState } from 'react'
import ActionModal from '@/components/Global/ActionModal'
import Divider from '../../0_Bruddle/Divider'
import { Button } from '@/components/0_Bruddle/Button'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { LOGO, WORDMARK } from '@/assets/brand'
import { BankClaimType, useDetermineBankClaimType } from '@/hooks/useDetermineBankClaimType'
import useSavedAccounts from '@/hooks/useSavedAccounts'
import { useAuth } from '@/context/authContext'
import { tokenSelectorContext } from '@/context/tokenSelector.context'
import { DEVCONNECT_CLAIM_METHODS, type PaymentMethod } from '@/constants/actionlist.consts'
import useClaimLink from '../useClaimLink'
import starStraightImage from '@/assets/icons/starStraight.svg'
import { EInviteType } from '@/services/services.types'
import ConfirmInviteModal from '../../Global/ConfirmInviteModal'
import Loading from '../../Global/Loading'
import { Callout } from '@/components/0_Bruddle/Callout'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useGeoFilteredPaymentOptions } from '@/hooks/useGeoFilteredPaymentOptions'
import SupportCTA from '../../Global/SupportCTA'
import DEVCONNECT_LOGO from '@/assets/logos/devconnect.svg'
import { useCapabilities } from '@/hooks/useCapabilities'
import { CLAIM_RAIL_MINIMUMS, validateMinimumAmount } from '@/constants/payment.consts'
import { useGuestStoreHandoff } from '@/hooks/useGuestStoreHandoff'
import { useTranslations } from 'next-intl'
import { useKnownPeanutDevice } from '@/hooks/useKnownPeanutDevice'
import { stashInvite } from '@/utils/invite-stash'

const SHOW_INVITE_MODAL_FOR_DEVCONNECT = false

// The invite prompt offers to claim "without an account". Mercado Pago and
// Pix always need an account (TASK-23648), and their account prompt keeps the
// invite, so for them that offer would be false. The same holds for any method
// this guest can only claim with an account (`methodRequiresVerification`).
const SKIPS_INVITE_PROMPT = ['devconnect', 'mercadopago', 'pix']

interface ISendLinkActionListProps {
    claimLinkData: ClaimLinkData
    isLoggedIn: boolean
    isInviteLink?: boolean
    showDevconnectMethod?: boolean
    setExternalWalletRecipient?: (recipient: { name: string | undefined; address: string }) => void
}

/**
 * shows available payment methods for claiming a send link
 * note: request flow uses RequestPotActionList instead
 */
export default function SendLinkActionList({
    claimLinkData,
    isLoggedIn,
    isInviteLink = false,
    showDevconnectMethod,
    setExternalWalletRecipient,
}: ISendLinkActionListProps) {
    const t = useTranslations('claim')
    const tCommon = useTranslations('common')
    const tNav = useTranslations('navigation')
    const router = useRouter()
    const {
        setClaimToExternalWallet,
        setFlowStep: setClaimBankFlowStep,
        setShowVerificationModal,
        setVerificationPromptReason,
        setHideTokenSelector,
    } = useClaimBankFlow()
    const [showMinAmountError, setShowMinAmountError] = useState(false)
    const [minAmountErrorInfo, setMinAmountErrorInfo] = useState<{ title: string; amount: number } | null>(null)
    const { claimType, senderCanReceiveBankOfframp } = useDetermineBankClaimType(claimLinkData?.sender?.userId ?? '')
    const savedAccounts = useSavedAccounts()
    // A guest has no saved accounts. A signed-in claimer's list waits for /users/me: the profile
    // saved on the device holds no bank accounts
    const savedAccountsStatus = isLoggedIn ? savedAccounts.status : 'ready'
    const { fetchUser } = useAuth()
    const tGlobal = useTranslations('global')
    const { addParamStep } = useClaimLink()
    const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null)
    const [showInviteModal, setShowInviteModal] = useState(false)
    const knownDevice = useKnownPeanutDevice()
    const { interceptGuestCta, storeHandoffModal, opensStore } = useGuestStoreHandoff({
        trackImpressionWhenGuest: !isLoggedIn,
    })
    const {
        setSelectedTokenAddress,
        setSelectedChainID,
        devconnectChainId,
        devconnectRecipientAddress,
        devconnectTokenAddress,
    } = useContext(tokenSelectorContext)
    // MIGRATION-REVIEW: mercadopago/pix are QR `pay` methods over Manteca. Old gate was
    // `isUserMantecaKycApproved`; mapped to canDo('pay', { provider: 'manteca' }) so a Sumsub-
    // approved user with only the pool-tier pay rail correctly sees these methods as available.
    const isMantecaPayEnabled = useCapabilities().canDo('pay', { provider: 'manteca' })

    const requiresVerification = useMemo(() => {
        return claimType === BankClaimType.GuestKycNeeded || claimType === BankClaimType.ReceiverKycNeeded
    }, [claimType])

    // filter and sort payment methods based on geolocation
    const { filteredMethods: sortedActionMethods, isLoading: isGeoLoading } = useGeoFilteredPaymentOptions({
        sortUnavailable: true,
        isMethodUnavailable: (method) =>
            method.soon ||
            (method.id === 'bank' && requiresVerification) ||
            (['mercadopago', 'pix'].includes(method.id) && !isMantecaPayEnabled),
        methods: showDevconnectMethod
            ? DEVCONNECT_CLAIM_METHODS.filter((method) => method.id !== 'devconnect')
            : undefined,
    })

    const handleMethodClick = async (method: PaymentMethod) => {
        const amountInUsd = parseFloat(formatUnits(claimLinkData.amount, claimLinkData.tokenDecimals))
        if (method.id in CLAIM_RAIL_MINIMUMS && !validateMinimumAmount(amountInUsd, method.id)) {
            const minAmount = CLAIM_RAIL_MINIMUMS[method.id as keyof typeof CLAIM_RAIL_MINIMUMS]
            setMinAmountErrorInfo({ title: method.title, amount: minAmount })
            setShowMinAmountError(true)
            return
        }

        switch (method.id) {
            case 'bank':
                if (claimType === BankClaimType.GuestKycNeeded) {
                    addParamStep('bank')
                    // GuestKycNeeded covers three different situations; only one of
                    // them is actually about the sender. Say so only when the
                    // lookup came back with a definite no.
                    setVerificationPromptReason(
                        senderCanReceiveBankOfframp === false ? 'sender-unverified' : 'account-required'
                    )
                    setShowVerificationModal(true)
                } else {
                    // the methods wait for the list below, so it is known here
                    if (savedAccountsStatus !== 'ready') return
                    if (savedAccounts.status === 'ready' && savedAccounts.accounts.length) {
                        setClaimBankFlowStep(ClaimBankFlowStep.SavedAccountsList)
                    } else {
                        setClaimBankFlowStep(ClaimBankFlowStep.BankCountryList)
                    }
                }
                break
            case 'mercadopago':
            case 'pix':
                // The link is claimed into the claimer's own Peanut account and
                // withdrawn from there. A claim straight to Manteca moved the money
                // before any payout existed, and a refused payout stranded it
                // (TASK-23648). These cards render only for guests, so this always
                // asks for an account first. The tapped method rides the URL: the
                // auth redirect remounts the flow, and useInitialClaimFlow reads
                // it back from step=regional-claim.
                addParamStep('regional-claim', { method: method.id })
                setVerificationPromptReason('regional-account-required')
                setShowVerificationModal(true)
                break
            case 'devconnect':
                setExternalWalletRecipient?.({
                    address: devconnectRecipientAddress,
                    name: undefined,
                })
                setSelectedTokenAddress(devconnectTokenAddress)
                setSelectedChainID(devconnectChainId)
                setHideTokenSelector(true)
                setClaimToExternalWallet(true)
                break
            case 'exchange-or-wallet':
                setClaimToExternalWallet(true)
                break
        }
    }

    const handleContinueWithPeanut = () => {
        // The sender's username rides the store/web signup hand-off so the
        // authenticated retry can record referral rewards without an input
        // screen. The claim secret itself never rides in the hand-off.
        const rawUsername = claimLinkData?.sender?.username
        const guestInvite = isInviteLink && rawUsername ? toInviteCode(rawUsername) : undefined
        if (!isLoggedIn && interceptGuestCta({ invite: guestInvite })) return
        addParamStep('claim')
        const redirectUri = encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)
        if (isInviteLink && !isLoggedIn && rawUsername) {
            const inviteCode = toInviteCode(rawUsername)
            stashInvite(inviteCode, EInviteType.PAYMENT_LINK)
            router.push(inviteFlowUrl(inviteCode, redirectUri))
        } else {
            router.push(`/setup?redirect_uri=${redirectUri}`)
        }
    }

    const username = claimLinkData?.sender?.username
    const devconnectMethod = DEVCONNECT_CLAIM_METHODS.find((m) => m.id === 'devconnect')!

    /*
     * The alternate rails (bank, mercadopago, pix, exchange/wallet) are what a
     * recipient without a Peanut account claims to — the published Send Links
     * flow, so they stay. They only make sense for a recipient we cannot place:
     * a live session, or passkey credentials from an earlier registration on
     * this device, means the account already exists and Peanut is the answer.
     *
     * `knownDevice` is null until the storage read lands after mount. Treat that
     * tick as identified: appending the rails a frame late is invisible, while
     * showing them to a returning user and then pulling them away is not.
     */
    const showAltRails = !isLoggedIn && knownDevice === false

    return (
        <div className="space-y-2">
            {storeHandoffModal}
            {showDevconnectMethod && (
                <>
                    <Button
                        variant="secondary"
                        shadowSize="4"
                        icon="arrow-down"
                        onClick={() => {
                            if (SHOW_INVITE_MODAL_FOR_DEVCONNECT) {
                                setSelectedMethod(devconnectMethod)
                                setShowInviteModal(true)
                            } else {
                                handleMethodClick(devconnectMethod)
                            }
                        }}
                    >
                        <div className="flex items-center gap-1">
                            {t('actions.claimOn')}{' '}
                            <Image src={DEVCONNECT_LOGO} alt={t('actions.devconnectLogoAlt')} className="size-5" />{' '}
                            {t('actions.devconnectApp')}
                        </div>
                    </Button>
                    <Divider text={tCommon('or')} />
                </>
            )}

            {!isLoggedIn && (
                <Button
                    icon={showDevconnectMethod ? 'arrow-down' : undefined}
                    shadowSize="4"
                    onClick={handleContinueWithPeanut}
                    className="flex w-full items-center gap-1"
                >
                    {showDevconnectMethod ? <div>{t('actions.claimOn')}</div> : <div>{t('actions.createAccount')}</div>}
                    <div className="flex items-center gap-1">
                        <Image src={LOGO} alt={tNav('peanutLogoAlt')} className="size-5" />
                        <Image src={WORDMARK} alt={tNav('peanutLogoAlt')} className="h-3 w-auto" />
                    </div>
                </Button>
            )}

            {!isLoggedIn && opensStore && (
                <p className="text-center text-body-s text-foreground-secondary">{t('actions.alreadyHaveApp')}</p>
            )}

            {SHOW_INVITE_MODAL_FOR_DEVCONNECT && isInviteLink && !isLoggedIn && username && (
                <div className="flex w-full items-center justify-center gap-1 md:gap-2">
                    <Image src={starStraightImage.src} alt={t('actions.starAlt')} width={20} height={20} />
                    <p className="text-center text-body-s">{t('actions.invitedBy', { username })}</p>
                    <Image src={starStraightImage.src} alt={t('actions.starAlt')} width={20} height={20} />
                </div>
            )}

            {showAltRails && (
                <>
                    <Divider text={tCommon('or')} />

                    {/* Bank opens the saved accounts or the country list by the saved list */}
                    {isGeoLoading || savedAccountsStatus === 'loading' ? (
                        <div className="flex w-full items-center justify-center py-8">
                            <Loading />
                        </div>
                    ) : savedAccountsStatus === 'failed' ? (
                        <Callout
                            priority="error"
                            ctas={[{ label: tGlobal('backendErrorScreen.tryAgain'), onClick: () => void fetchUser() }]}
                        >
                            {tGlobal('backendErrorScreen.slowDescription')}
                        </Callout>
                    ) : (
                        <div className="space-y-2">
                            {sortedActionMethods.map((method) => {
                                let methodRequiresVerification = method.id === 'bank' && requiresVerification
                                if (!isMantecaPayEnabled && ['mercadopago', 'pix'].includes(method.id)) {
                                    methodRequiresVerification = true
                                }

                                return (
                                    <MethodCard
                                        onClick={() => {
                                            if (
                                                isInviteLink &&
                                                !isLoggedIn &&
                                                !!username &&
                                                !methodRequiresVerification &&
                                                !SKIPS_INVITE_PROMPT.includes(method.id)
                                            ) {
                                                setSelectedMethod(method)
                                                setShowInviteModal(true)
                                            } else {
                                                handleMethodClick(method)
                                            }
                                        }}
                                        key={method.id}
                                        method={method}
                                        requiresVerification={methodRequiresVerification}
                                    />
                                )
                            })}
                        </div>
                    )}
                </>
            )}

            {!isLoggedIn && <SupportCTA />}

            <ActionModal
                visible={showMinAmountError}
                onClose={() => setShowMinAmountError(false)}
                title={t('minAmount.title')}
                description={t('minAmount.description', {
                    method: minAmountErrorInfo?.title ?? t('minAmount.thisPaymentMethod'),
                    amount: minAmountErrorInfo?.amount ?? 0,
                })}
                tone="attention"
                ctas={[
                    {
                        text: tCommon('close'),
                        shadowSize: '4',
                        onClick: () => setShowMinAmountError(false),
                    },
                ]}
                preventClose={false}
            />

            <ConfirmInviteModal
                username={username ?? ''}
                handleContinueWithPeanut={handleContinueWithPeanut}
                handleLoseInvite={() => {
                    if (selectedMethod) {
                        handleMethodClick(selectedMethod)
                        setShowInviteModal(false)
                        setSelectedMethod(null)
                    }
                }}
                isOpen={showInviteModal}
                onClose={() => {
                    setShowInviteModal(false)
                    setSelectedMethod(null)
                }}
            />
        </div>
    )
}

const MethodCard = ({
    method,
    onClick,
    requiresVerification,
    isDisabled,
}: {
    method: PaymentMethod
    onClick: () => void
    requiresVerification?: boolean
    isDisabled?: boolean
}) => {
    const t = useTranslations('claim')
    const showSoon = method.soon
    return (
        <ListItem
            position="solo"
            body={<div className="text-body-xs">{method.description}</div>}
            title={
                <div className="flex items-center gap-2">
                    {method.title}
                    {(showSoon || requiresVerification) && (
                        <Badge
                            status={requiresVerification ? 'pending' : 'soon'}
                            customText={requiresVerification ? t('actions.requiresVerification') : ''}
                        />
                    )}
                </div>
            }
            onClick={onClick}
            disabled={showSoon || isDisabled}
            trailing={<IconStack icons={method.icons} iconSize={24} />}
        />
    )
}
