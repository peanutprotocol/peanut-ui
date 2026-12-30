export const USER = 'user'
export const TRANSACTIONS = 'transactions'
export const CONTACTS = 'contacts'
export const SAVED_ADDRESSES = 'saved-addresses'
export const CLAIM_LINK = 'claimLink'
export const CLAIM_LINK_XCHAIN = 'claimLinkXChain'
export const LIMITS = 'limits'
export const MANTECA_LIMIT_INCREASE = 'manteca-limit-increase'
export const BADGE_CATALOG = 'badge-catalog'
export const AVATAR_ART = 'avatar-art'
export const PERSON = 'person'
/** The friend offer card Home last showed, saved on the device (queryPersistence.ts). */
export const SAVED_FRIEND_OFFER = 'saved-friend-offer'
/** The member's Wrapped recap, saved on the device (queryPersistence.ts). */
export const WRAPPED_FACTS = 'wrapped-facts'

// Balance-decreasing operations (for mutation tracking)
export const BALANCE_DECREASE = 'balance-decrease'
export const SEND_MONEY = 'send-money'
export const SEND_LINK = 'send-link'
export const PIX_WITHDRAW = 'pix-withdraw'
/** A Pix QR payment: its pay mutation, and the read of one payment by id. */
export const PIX_PAY = 'pix-pay'
export const OWN_ACCOUNT_IDENTITY = 'own-account-identity'
export const VERIFIED_ADDRESS = 'verified-address'

export const REQUEST_FULFILLMENT = 'request-fulfillment'
export const REQUEST_FULFILLMENT_POLL_MS = 5_000
