import { type IconName } from '@/components/Global/Icons/Icon'
import { IconBubble, type IconBubbleColor } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS, type Concept } from '@/components/0_Bruddle/conceptIcons'
import { type StatusType } from '@/components/Global/Badges/Badge'
import AvatarWithBadge, { type AvatarSize } from '@/components/Profile/AvatarWithBadge'
import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { type RefundedPayment, type TransactionType } from '@/components/TransactionDetails/transaction-types'
import type { Person } from '@/lib/person/person.types'
import { AVATAR_TEXT_DARK, AVATAR_WALLET_BG, getColorForUsername } from '@/utils/color.utils'
import { getFlagUrl } from '@/constants/countryCurrencyMapping'
import { LOGO } from '@/assets/brand'
import Image from 'next/image'
import React from 'react'
import { isAddress } from 'viem'

/**
 * link rows (claim links and request links) show the LINK'S STATE, not a fixed
 * icon — the bubble IS the status. bank rows (flags) and person rows (avatars)
 * are out of scope and keep their own treatment. a status with no ruled bubble
 * falls back to the row's previous icon.
 */
export const LINK_STATE_BUBBLES: Partial<Record<StatusType, { icon: IconName; color: IconBubbleColor }>> = {
    pending: { icon: 'clock', color: 'gray' },
    processing: { icon: 'clock', color: 'gray' },
    completed: { icon: 'check', color: 'green' },
    cancelled: { icon: 'ban', color: 'gray' },
    refunded: { icon: 'ban', color: 'gray' },
    failed: { icon: 'alert', color: 'red' },
}

interface TransactionAvatarBadgeProps {
    /**
     * The person slot's size. A bubble, flag or wallet in the slot takes the
     * same size (the AvatarSize names are IconBubble sizes of the same px), so
     * rows and headers stay aligned.
     */
    size?: AvatarSize
    initials?: string
    userName?: string
    isLinkTransaction?: boolean
    transactionType: TransactionType
    /** Read on refunds only. Unset draws the plain money-in bubble. */
    refundOf?: RefundedPayment
    /**
     * ISO-2 country code. When set + transactionType is a bank/cashout variant,
     * the badge renders the country flag instead of the generic bank icon.
     */
    countryCode?: string | null
    /**
     * The counterparty as a Peanut user (TASK-23756). Only read on the person
     * branch — a bank, link, wallet or card row keeps its icon whatever this
     * holds. Its letter sticker follows the handle, so a peer without a pick
     * looks the same here as on their profile, even though `userName` above
     * honours their showFullName choice (it also has to stay the display
     * name — it is the address discriminator).
     */
    person?: Person | null
    /**
     * The authoritative "there is a person behind this row" flag, when the
     * caller has one. `undefined` keeps this component's own heuristic (a named
     * row that is not an address). Pass `false` for a row whose name is system
     * copy — a reaper-failed transfer reads "Send didn't complete", which has
     * initials and is not an address, so nothing else here would catch it.
     */
    isPeer?: boolean
    /** Peanut itself is the other side (the account unlock payment and its refund). */
    isPeanut?: boolean
    /**
     * The row's transaction status. On link rows it picks the bubble
     * (LINK_STATE_BUBBLES), and on a plain money-in refund the colour. Omit and
     * those rows keep their fixed icon.
     */
    status?: StatusType
}

/**
 * displays an appropriate avatar for a transaction entry.
 * handles showing initials, a user avatar, a flag, or a concept bubble.
 */
const TransactionAvatarBadge: React.FC<TransactionAvatarBadgeProps> = ({
    initials,
    userName,
    isLinkTransaction = false,
    size = 's',
    transactionType,
    refundOf,
    countryCode,
    person,
    isPeer,
    isPeanut,
    status,
}) => {
    if (isPeanut) {
        // the whole mark, with room around it, on the pink that is Peanut's own
        const mark = <Image src={LOGO} alt="Peanut" className="h-2/3 w-auto" />
        return <IconBubble icon={mark} size={size} color="brand" />
    }

    let displayInitials: string | undefined = initials
    let displayLogoUrl: string | undefined = undefined
    let calculatedBgColor = AVATAR_WALLET_BG
    let textColor = AVATAR_TEXT_DARK
    let logoFallback: React.ReactNode = undefined

    // determine if the userName represents a user (not address or specific strings)
    const isValidUser = userName ? !isAddress(userName) : false

    // Claim links and request links are the link rows: every one of them shows
    // the link's own state. A request always qualifies — with a link it is a
    // request link, without one it is the counterparty-less request row.
    const isLinkRow =
        transactionType === 'request' ||
        ((transactionType === 'send' || transactionType === 'receive') && isLinkTransaction)
    const stateBubble = isLinkRow && status ? LINK_STATE_BUBBLES[status] : undefined
    if (stateBubble) {
        return <IconBubble icon={stateBubble.icon} size={size} color={stateBubble.color} />
    }

    // An unfulfilled request has no counterparty — its display name is the
    // literal "Request", which used to render as an "RE" initials avatar and
    // read like a contact. Per designer QA it is an IconBubble with the
    // transaction-type icon (arrow-down-left, same as the row's action icon).
    // This is now the fallback for a row whose status has no ruled bubble; a
    // statused row took the state branch above.
    if (transactionType === 'request' && !isLinkTransaction) {
        return <IconBubble icon="arrow-down-left" size={size} color="green" />
    }

    // a row that shows a product concept rather than a person or a flag takes
    // that concept's bubble, the same one the Send, Add and Withdraw lists use
    const conceptBubble = (concept: Concept) => <IconBubble {...CONCEPT_ICONS[concept]} size={size} />

    // determine Icon, background, and colors based on type
    switch (transactionType) {
        case 'withdraw':
        case 'add':
        case 'claim_external':
            return conceptBubble('crypto')
        case 'pay':
            return conceptBubble('qrPay')
        case 'bank_withdraw':
        case 'bank_deposit':
        case 'bank_request_fulfillment':
        case 'bank_claim':
        case 'cashout': {
            if (!countryCode) return conceptBubble('bank')
            displayInitials = undefined
            displayLogoUrl = getFlagUrl(countryCode)
            calculatedBgColor = AVATAR_WALLET_BG
            // If the flag asset 404s (obscure IBAN prefix that circle-flags
            // doesn't ship, or a mapping/asset drift like the EUR → 'eu'
            // case), swap to the bank concept's bubble.
            logoFallback = conceptBubble('bank')
            break
        }
        case 'card_pay':
            // Rain card spend without a Rain-enriched merchant logo
            // (TransactionDetailsHeaderCard prefers `avatarUrl` when set, so a
            // real merchant brand mark wins over this fallback).
            return conceptBubble('card')
        case 'refund':
            // a refund takes the look of the payment it gave back
            if (refundOf === 'card') return conceptBubble('card')
            if (refundOf === 'qr') return conceptBubble('qrPay')
            // no concept to name, so the colour is the state: green only once it is not waiting
            return (
                <IconBubble
                    icon="arrow-down-left"
                    size={size}
                    color={status === 'pending' || status === 'processing' ? 'yellow' : 'green'}
                />
            )
        case 'send':
        case 'request':
        case 'receive':
            if (isLinkTransaction) {
                // a link row whose status has no ruled state bubble
                return conceptBubble(transactionType === 'request' ? 'requestLink' : 'sendLink')
            } else if (!isValidUser) {
                // an address, not a person: a crypto send or receive
                return conceptBubble('crypto')
            } else if (displayInitials && (isPeer === false || !person)) {
                // Named, but no person to show — the transformer rewrote the
                // name to system copy, or the row resolved no Peanut user. Keep
                // the initials circle: a sticker here would draw a face for a
                // failure message.
                const colors = getColorForUsername(userName)
                calculatedBgColor = colors.lightShade
                textColor = colors.darkShade
            } else if (displayInitials && person) {
                // The one branch with a person behind it, so it shows who they
                // are: their picked avatar, or their handle's letter sticker
                // (TASK-22625). `decorative` because their name is on screen
                // right next to it.
                return <UserAvatar person={person} size={size} decorative />
            }
            // no name and not a link: an external wallet, the crypto concept
            if (!displayInitials) return conceptBubble('crypto')
            break
        default:
            return conceptBubble('crypto')
    }

    return (
        <AvatarWithBadge
            name={userName}
            logo={displayLogoUrl}
            size={size}
            inlineStyle={{ backgroundColor: calculatedBgColor }}
            textColor={textColor}
            fallback={logoFallback}
        />
    )
}

export default TransactionAvatarBadge
