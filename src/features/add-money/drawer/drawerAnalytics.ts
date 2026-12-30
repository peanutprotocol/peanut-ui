import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import type { AddMoneyPickerMethod } from '@/features/add-money/addMoneyMethods'
import type { DepositCorridor } from '@/features/deposit-accounts/types'
import type { RhinoChainType } from '@/services/services.types'
import type { DrawerBankRow } from './addMoneyDrawerPlan'

/*
 * The add-money drawer's events, named per place: each place keeps its own funnel, so the card's
 * event names stay the ones its dashboards read. Properties are codes only: no amount, no balance.
 */
const EVENTS = {
    card: {
        opened: ANALYTICS_EVENTS.CARD_GATE_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.CARD_GATE_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.CARD_GATE_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.CARD_GATE_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.CARD_GATE_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.CARD_GATE_CAME_BACK_FUNDED,
        /** the place's own add-funds event: a rail picked in the drawer counts as its method there */
        methodPicked: ANALYTICS_EVENTS.CARD_GATE_ADD_FUNDS_TAPPED,
    },
    send: {
        opened: ANALYTICS_EVENTS.SEND_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.SEND_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.SEND_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.SEND_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.SEND_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.SEND_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.SEND_ADD_MONEY_METHOD_PICKED,
    },
    send_link: {
        opened: ANALYTICS_EVENTS.SEND_LINK_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.SEND_LINK_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.SEND_LINK_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.SEND_LINK_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.SEND_LINK_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.SEND_LINK_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.SEND_LINK_ADD_MONEY_METHOD_PICKED,
    },
    withdraw_bank: {
        opened: ANALYTICS_EVENTS.WITHDRAW_BANK_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.WITHDRAW_BANK_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.WITHDRAW_BANK_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.WITHDRAW_BANK_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.WITHDRAW_BANK_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.WITHDRAW_BANK_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.WITHDRAW_BANK_ADD_MONEY_METHOD_PICKED,
    },
    withdraw_pix: {
        opened: ANALYTICS_EVENTS.WITHDRAW_PIX_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.WITHDRAW_PIX_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.WITHDRAW_PIX_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.WITHDRAW_PIX_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.WITHDRAW_PIX_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.WITHDRAW_PIX_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.WITHDRAW_PIX_ADD_MONEY_METHOD_PICKED,
    },
    withdraw: {
        opened: ANALYTICS_EVENTS.WITHDRAW_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.WITHDRAW_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.WITHDRAW_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.WITHDRAW_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.WITHDRAW_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.WITHDRAW_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.WITHDRAW_ADD_MONEY_METHOD_PICKED,
    },
    withdraw_crypto: {
        opened: ANALYTICS_EVENTS.WITHDRAW_CRYPTO_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.WITHDRAW_CRYPTO_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.WITHDRAW_CRYPTO_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.WITHDRAW_CRYPTO_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.WITHDRAW_CRYPTO_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.WITHDRAW_CRYPTO_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.WITHDRAW_CRYPTO_ADD_MONEY_METHOD_PICKED,
    },
    qr_pay: {
        opened: ANALYTICS_EVENTS.QR_PAY_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.QR_PAY_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.QR_PAY_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.QR_PAY_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.QR_PAY_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.QR_PAY_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.QR_PAY_ADD_MONEY_METHOD_PICKED,
    },
    request_pay: {
        opened: ANALYTICS_EVENTS.REQUEST_PAY_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.REQUEST_PAY_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.REQUEST_PAY_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.REQUEST_PAY_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.REQUEST_PAY_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.REQUEST_PAY_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.REQUEST_PAY_ADD_MONEY_METHOD_PICKED,
    },
    pot: {
        opened: ANALYTICS_EVENTS.POT_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.POT_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.POT_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.POT_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.POT_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.POT_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.POT_ADD_MONEY_METHOD_PICKED,
    },
    card_decline: {
        opened: ANALYTICS_EVENTS.CARD_DECLINE_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.CARD_DECLINE_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.CARD_DECLINE_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.CARD_DECLINE_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.CARD_DECLINE_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.CARD_DECLINE_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.CARD_DECLINE_ADD_MONEY_METHOD_PICKED,
    },
    bank_account: {
        opened: ANALYTICS_EVENTS.BANK_ACCOUNT_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.BANK_ACCOUNT_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.BANK_ACCOUNT_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.BANK_ACCOUNT_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.BANK_ACCOUNT_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.BANK_ACCOUNT_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.BANK_ACCOUNT_ADD_MONEY_METHOD_PICKED,
    },
    kyc_gate: {
        opened: ANALYTICS_EVENTS.KYC_GATE_ADD_MONEY_DRAWER_OPENED,
        closed: ANALYTICS_EVENTS.KYC_GATE_ADD_MONEY_DRAWER_CLOSED,
        networkPicked: ANALYTICS_EVENTS.KYC_GATE_ADD_MONEY_NETWORK_PICKED,
        railPicked: ANALYTICS_EVENTS.KYC_GATE_ADD_MONEY_RAIL_PICKED,
        verifyTapped: ANALYTICS_EVENTS.KYC_GATE_ADD_MONEY_VERIFY_TAPPED,
        cameBackFunded: ANALYTICS_EVENTS.KYC_GATE_ADD_MONEY_CAME_BACK_FUNDED,
        methodPicked: ANALYTICS_EVENTS.KYC_GATE_ADD_MONEY_METHOD_PICKED,
    },
} as const

/** The place that opened the drawer; also its verify source. */
export type AddMoneyPlace = keyof typeof EVENTS

/** The two ways the drawer opens with. */
export type DrawerMethod = Extract<AddMoneyPickerMethod, 'bank' | 'crypto'>

/** The picker method a bank rail stands for: ARS and Pix keep their own values (TASK-25444), the rest are bank. */
export function pickerMethodOf(corridor: DepositCorridor): AddMoneyPickerMethod {
    return corridor === 'BANK_TRANSFER_AR' ? 'ars' : corridor === 'PIX_BR' ? 'pix' : 'bank'
}

/** What the add-money drawer shows (TASK-25169). */
export type AddMoneyDrawerView =
    /** the choice of crypto and the bank ways, when the place opened the drawer with no method */
    | 'methods'
    | 'networks'
    | 'address'
    | 'rows'
    | 'details'
    | 'not_verified'
    | 'finish_setup'
    | 'not_offered'
    | 'loading'

/** `method` is null on the choice view, before the user picked one. */
export function captureAddMoneyDrawerOpened(
    place: AddMoneyPlace,
    method: DrawerMethod | null,
    view: AddMoneyDrawerView
) {
    posthog.capture(EVENTS[place].opened, { method, view })
}

/** The drawer was dismissed without the balance reaching the target. */
export function captureAddMoneyDrawerClosed(
    place: AddMoneyPlace,
    method: DrawerMethod | null,
    view: AddMoneyDrawerView
) {
    posthog.capture(EVENTS[place].closed, { method, view })
}

export function captureAddMoneyNetworkPicked(place: AddMoneyPlace, network: RhinoChainType) {
    posthog.capture(EVENTS[place].networkPicked, { network })
}

export function captureAddMoneyRailPicked(
    place: AddMoneyPlace,
    corridor: DepositCorridor,
    kind: DrawerBankRow['kind']
) {
    posthog.capture(EVENTS[place].railPicked, { corridor, kind })
}

export function captureAddMoneyVerifyTapped(place: AddMoneyPlace) {
    posthog.capture(EVENTS[place].verifyTapped, {})
}

/** Before/after for the drawer: the balance reached what the place needed; the card's own event has this shape. */
export function captureAddMoneyCameBackFunded(place: AddMoneyPlace, inDrawer: boolean, method: DrawerMethod | null) {
    posthog.capture(EVENTS[place].cameBackFunded, { in_drawer: inDrawer, method })
}

/**
 * A method picked in the drawer that the opening tap did not count: ARS and Pix after the card's Bank
 * tap, any pick in the choice view. The card's event keeps its add-funds properties, `step` included.
 */
export function captureAddMoneyMethodPicked(place: AddMoneyPlace, funded: boolean, method: AddMoneyPickerMethod) {
    posthog.capture(EVENTS[place].methodPicked, { ...(place === 'card' && { step: 'funding' }), method, funded })
}
