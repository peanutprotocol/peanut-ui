import { Clipboard } from '@capacitor/clipboard'
import { isAddress } from 'viem'
import { isIBAN } from 'validator'
import { isValidRoutingNumber } from '@/utils/bridge-accounts.utils'
import {
    isPixEmvcoQr,
    normalizePixInput,
    validateCbuCvuAlias,
    validateMXCLabeAccount,
    validatePixKey,
    validateUSBankAccount,
} from '@/utils/withdraw.utils'

export type PasteFieldKind =
    | 'evmAddress'
    | 'iban'
    | 'routingNumber'
    | 'usAccount'
    | 'ukSortCode'
    | 'ukAccount'
    | 'clabe'
    | 'cbuCvuAlias'
    | 'pixKey'
    | 'recipient'

const firstMatch = (text: string, regex: RegExp, accept: (candidate: string) => string | null): string | null => {
    for (const match of text.matchAll(regex)) {
        const accepted = accept(match[0])
        if (accepted) return accepted
    }
    return null
}

const digitGroups = (text: string): string[] => text.match(/\d+/g) ?? []

const countDigits = (text: string): number => text.replace(/\D/g, '').length

/** An unbroken 8-digit account number stands on its own, also next to other digits. */
const splitOffAccountNumbers = (text: string): string => text.replace(/\b\d{8}\b/g, '\n$&\n')

/**
 * Numbers of six or more digits. Digits on one line stay together whatever separates them
 * (dots, any dash, no-break spaces), so a code never falls apart and leaves the reference
 * beside it as the only number.
 */
const longNumbers = (text: string): string[] =>
    (splitOffAccountNumbers(text).match(/\d+(?:[^\p{L}\d\r\n]+\d+)*/gu) ?? []).filter((n) => countDigits(n) >= 6)

/** Six digits right after the words "sort code", with no more digits behind them on the line. */
const LABELLED_SORT_CODE =
    /\bsort(?:\s*code)?[^\p{L}\d]*\d{2}[^\p{L}\d]?\d{2}[^\p{L}\d]?\d{2}(?!\d|[^\p{L}\d\r\n]+\d)/giu
/** Six digits written in pairs, the way banks print a sort code: 12-34-56. */
const IN_PAIRS = /^\d{2}\D+\d{2}\D+\d{2}$/

/** Stars, dots or x-es in front of the last digits: the bank hides the account number. */
const MASKED_NUMBER = /[*•●]{2}|x{2}\d/i

/**
 * What says that a number is the UK account number: the account label or a sort code right before it, or a
 * paste of only that number. Anything else can be a reference, a date or a phone number, which also fits the field.
 */
function isNamedUkAccount(text: string, number: string): boolean {
    const gap = '[^\\p{L}\\d]'
    // a slash or a colon makes a date or a time
    const dash = '[-\\s\\u2010-\\u2015]'
    const inPairs = `(?:^|\\D)\\d{2}${dash}\\d{2}${dash}\\d{2}`
    // without dashes it can be an order or phone number, so it starts a line or has its label. Two short codes
    // under each other can be two sort codes, so a short number needs one written in pairs.
    const undashed = '(?:^|[\\r\\n]|sort(?:\\s*code)?)[^\\p{L}\\d\\r\\n]*\\d{6}'
    const sortCode = number.length === 8 ? `${inPairs}|${undashed}` : inPairs
    return [
        `(?:^|[^\\p{L}])(?:acc|acct|account|a/c|cuenta|conta)(?:[\\s.]*(?:number|no|nr))?(?:\\s+is)?${gap}*${number}(?!\\d)`,
        `(?:${sortCode})${gap}+${number}(?!\\d)`,
        `^${gap}*${number}${gap}*$`,
    ].some((pattern) => new RegExp(pattern, 'iu').test(text))
}

/**
 * Finds the relevant payment token inside arbitrary pasted text and returns it cleaned,
 * or null when nothing in the text validates for the given field kind. Synchronous on
 * purpose: a paste handler must call preventDefault() before any await, so all validators
 * used here are synchronous (validateIban is just isIBAN, which we import directly).
 */
export function extractPaymentValue(text: string, kind: PasteFieldKind): string | null {
    switch (kind) {
        case 'evmAddress':
            return firstMatch(text, /0x[a-fA-F0-9]{40}/g, (c) => (isAddress(c) ? c : null))

        case 'recipient': {
            const evm = firstMatch(text, /0x[a-fA-F0-9]{40}/g, (c) => (isAddress(c) ? c : null))
            if (evm) return evm
            return firstMatch(text, /[A-Za-z]{2}\d{2}[A-Za-z0-9 ]{11,}/g, (c) => {
                const cleaned = c.replace(/\s+/g, '').toUpperCase()
                for (let len = Math.min(cleaned.length, 34); len >= 15; len--) {
                    const prefix = cleaned.slice(0, len)
                    if (isIBAN(prefix)) return prefix
                }
                return null
            })
        }

        case 'iban':
            return firstMatch(text, /[A-Za-z]{2}\d{2}[A-Za-z0-9 ]{11,}/g, (c) => {
                const cleaned = c.replace(/\s+/g, '').toUpperCase()
                // Trailing words can get glued on, so return the longest valid IBAN prefix.
                for (let len = Math.min(cleaned.length, 34); len >= 15; len--) {
                    const prefix = cleaned.slice(0, len)
                    if (isIBAN(prefix)) return prefix
                }
                return null
            })

        case 'routingNumber':
            return digitGroups(text).find((g) => g.length === 9 && isValidRoutingNumber(g)) ?? null

        case 'usAccount':
            return digitGroups(text).find((g) => validateUSBankAccount(g).isValid) ?? null

        case 'ukSortCode': {
            // Any six digits pass as a sort code, so a wrong pick sends the money somewhere
            // else. Take it only when it is the one long number beside 8-digit account numbers.
            const numbers = longNumbers(text).filter((n) => !/^\d{8}$/.test(n))
            if (numbers.length !== 1 || !/^\d{2}[- ]?\d{2}[- ]?\d{2}$/.test(numbers[0])) return null
            return numbers[0].replace(/\D/g, '')
        }

        case 'ukAccount': {
            // Old account numbers have six digits, like a sort code, so the sort code goes first.
            // Longer than 8 digits is an IBAN. A short number counts only when it is the one number left.
            const withoutSortCode = splitOffAccountNumbers(text).replace(LABELLED_SORT_CODE, '\n')
            const candidates = longNumbers(withoutSortCode).filter((n) => countDigits(n) <= 8 && !IN_PAIRS.test(n))
            // a pasted list of transactions: each number costs a few searches through the whole text
            if (candidates.length > 20) return null
            const named = [...new Set(candidates)].filter(
                (n) => (n.length === 8 || candidates.length === 1) && /^\d+$/.test(n) && isNamedUkAccount(text, n)
            )
            return named.length === 1 && !MASKED_NUMBER.test(text) ? named[0] : null
        }

        case 'clabe':
            return digitGroups(text).find((g) => g.length === 18 && validateMXCLabeAccount(g).isValid) ?? null

        case 'cbuCvuAlias': {
            const cbuCvu = digitGroups(text).find((g) => g.length === 22 && validateCbuCvuAlias(g).valid)
            if (cbuCvu) return cbuCvu
            return firstMatch(text, /[A-Za-z\d.-]{6,20}/g, (c) => (validateCbuCvuAlias(c).valid ? c : null))
        }

        case 'pixKey':
            return extractPixKey(text)

        default:
            return null
    }
}

function extractPixKey(text: string): string | null {
    const trimmed = text.trim()

    if (isPixEmvcoQr(trimmed)) {
        /*
         * An EMV payload is all-or-nothing. The substring search below finds the
         * key, txid or amount digits INSIDE the payload, so falling through for a
         * payload that fails validation (bad length, recurring) would swap the
         * user's copia-e-cola code for a fragment of itself — dropping the amount
         * and merchant the code encodes while still looking like a valid key.
         */
        return validatePixKey(trimmed).valid ? trimmed : null
    }

    const candidates = [
        text.match(/[^\s@]+@[^\s@]+\.[^\s@]+/)?.[0],
        text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0],
        text.match(/\+?55[\s-]?\d{2}[\s-]?\d{4,5}[\s-]?\d{4}/)?.[0],
        ...digitGroups(text).filter((g) => g.length === 11 || g.length === 14),
    ]

    for (const candidate of candidates) {
        if (!candidate) continue
        const normalized = normalizePixInput(candidate)
        if (validatePixKey(normalized).valid) return normalized
    }
    return null
}

/**
 * Builds an onPaste handler that, when the clipboard contains a recognizable payment
 * token for `kind`, replaces the field with just that token. Falls through to the
 * browser's normal paste when nothing validates, so behavior is unchanged otherwise.
 */
export function createSmartPasteHandler(
    kind: PasteFieldKind,
    applyValue: (value: string) => void
): React.ClipboardEventHandler<HTMLInputElement | HTMLTextAreaElement> {
    return (e) => {
        const text = e.clipboardData?.getData('text') ?? ''
        if (!text) return
        const extracted = extractPaymentValue(text, kind)
        if (extracted && extracted !== text) {
            e.preventDefault()
            applyValue(extracted)
        }
    }
}

/**
 * Result of a native clipboard read. `empty` and `unavailable` are separated so
 * callers can say "nothing to paste" rather than "something broke".
 */
export type ClipboardReadResult =
    | { ok: true; text: string }
    | { ok: false; reason: 'empty' | 'unavailable'; cause?: unknown }

/**
 * Reads the clipboard, classifying a rejection instead of matching its message.
 *
 * Capacitor's Android plugin REJECTS on an empty clipboard rather than
 * resolving with an empty value, and the message it rejects with ("There is no
 * data on the clipboard") is a hardcoded English literal inside the plugin's
 * Java — not an OS string. Matching on it therefore isn't a locale bug, but it
 * does couple us to a dependency's copy: a plugin patch bump silently flips the
 * branch and an empty clipboard starts reporting as a failure.
 *
 * Default an unrecognised rejection to `empty`: Android has no runtime
 * clipboard-read permission (the focused app can always read), so `unavailable`
 * is effectively unreachable there and `empty` is the better guess. The web path
 * can genuinely be blocked, so a NotAllowedError there stays `unavailable`.
 */
export async function readClipboard(): Promise<ClipboardReadResult> {
    try {
        const { value } = await Clipboard.read()
        const text = (value ?? '').trim()
        return text ? { ok: true, text } : { ok: false, reason: 'empty' }
    } catch (cause) {
        const name = cause instanceof Error ? cause.name : ''
        if (name === 'NotAllowedError' || name === 'SecurityError') {
            return { ok: false, reason: 'unavailable', cause }
        }
        return { ok: false, reason: 'empty', cause }
    }
}
