'use client'
import ValidatedInput, { type InputUpdate } from '@/components/Global/ValidatedInput'
import type { RecipientType } from '@/interfaces/interfaces'
import { validateBankAccount } from '@/utils/bridge-accounts.utils'
import { formatBankAccountDisplay, sanitizeBankAccount } from '@/utils/format.utils'
import { isCryptoAddress } from '@/utils/general.utils'
import * as Senty from '@sentry/nextjs'
import { useTranslations } from 'next-intl'
import { useCallback, useRef } from 'react'
import { isIBAN } from 'validator'
import { validateAndResolveRecipient } from '@/lib/validation/recipient'
import { isValidAddressForFamily, type WithdrawAddressFamily } from '@/lib/validation/addressFamily'
import { RecipientValidationError, type RecipientValidationCode } from '@/lib/url-parser/errors'
import { BASE_URL } from '@/constants/general.consts'

type GeneralRecipientInputProps = {
    className?: string
    placeholder: string
    recipient: { name: string | undefined; address: string }
    onUpdate: (update: GeneralRecipientUpdate) => void
    infoText?: string
    showInfoText?: boolean
    isWithdrawal?: boolean
    /** Address family of the selected withdraw destination ('evm' default).
     *  Solana/Tron short-circuit the IBAN/US-routing/ENS branches — a base58
     *  address is the only valid input for them. */
    addressFamily?: WithdrawAddressFamily
    /** Destination chain id — ENS names resolve to their ENSIP-11 per-chain
     *  address record for this chain (mainnet record when omitted). */
    chainId?: string
}

/**
 * Rejections the classifier decides locally get translated copy — an Argentine
 * user typing an alias reads the guidance in their own language. Anything a
 * resolver rejected keeps its own English message.
 */
const LOCAL_ERROR_KEYS = {
    ARGENTINE_ALIAS: 'generalRecipientInput.argentineAlias',
    INVALID_ENS: 'generalRecipientInput.invalidEns',
    UNSUPPORTED_WITHDRAW_RECIPIENT: 'generalRecipientInput.unsupportedRecipient',
} as const satisfies Record<RecipientValidationCode, string>

export type GeneralRecipientUpdate = {
    recipient: { name: string | undefined; address: string }
    type: RecipientType
    isValid: boolean
    isChanging: boolean
    errorMessage: string
}

const GeneralRecipientInput = ({
    placeholder,
    recipient,
    onUpdate,
    className,
    infoText,
    showInfoText = true,
    isWithdrawal = false,
    addressFamily = 'evm',
    chainId,
}: GeneralRecipientInputProps) => {
    const t = useTranslations('global')
    const recipientType = useRef<RecipientType>('address')
    const errorMessage = useRef('')
    const resolvedAddress = useRef('')

    const checkAddress = useCallback(
        async (recipient: string): Promise<boolean> => {
            try {
                let isValid = false
                let type: RecipientType = 'address'

                // trim the input and remove URL prefix if present
                const trimmedInput = recipient.trim().replace(`${BASE_URL}/`, '')
                const sanitizedInput = sanitizeBankAccount(trimmedInput)

                // Non-EVM destination: base58 address or nothing — never IBAN,
                // US-routing, ENS, or username.
                if (addressFamily !== 'evm') {
                    const familyValid = isValidAddressForFamily(trimmedInput, addressFamily)
                    if (familyValid) {
                        resolvedAddress.current = trimmedInput
                    } else {
                        errorMessage.current = t('generalRecipientInput.invalidChainAddress', {
                            chain: addressFamily === 'solana' ? 'Solana' : 'Tron',
                        })
                    }
                    recipientType.current = 'address'
                    return familyValid
                }

                if (isIBAN(sanitizedInput)) {
                    type = 'iban'
                    isValid = await validateBankAccount(sanitizedInput)
                    if (!isValid) errorMessage.current = t('generalRecipientInput.invalidIban')
                } else if (/^[0-9]{1,17}$/.test(sanitizedInput)) {
                    type = 'us'
                    isValid = true
                } else {
                    try {
                        const validation = await validateAndResolveRecipient(
                            trimmedInput,
                            isWithdrawal,
                            addressFamily,
                            chainId
                        )

                        isValid = true
                        resolvedAddress.current = validation.resolvedAddress
                        type = validation.recipientType.toLowerCase() as RecipientType
                    } catch (error: unknown) {
                        const code = error instanceof RecipientValidationError ? error.code : undefined
                        const messageKey = code && LOCAL_ERROR_KEYS[code]
                        errorMessage.current = messageKey ? t(messageKey) : (error as Error).message
                        // For withdrawal context, failed non-address inputs should be treated as ENS
                        if (isWithdrawal && !trimmedInput.startsWith('0x')) {
                            type = 'ens'
                        }
                        recipientType.current = type
                        return false
                    }
                }
                recipientType.current = type
                return isValid
            } catch (error) {
                console.error('Error while validating recipient input field:', error)
                Senty.captureException(error)
                return false
            }
        },
        [isWithdrawal, addressFamily, chainId, t]
    )

    const onInputUpdate = useCallback(
        (update: InputUpdate) => {
            const sanitizedValue =
                recipientType.current === 'iban' || recipientType.current === 'us'
                    ? sanitizeBankAccount(update.value)
                    : update.value.trim().replace(`${BASE_URL}/`, '')

            let _update: GeneralRecipientUpdate
            if (update.isValid) {
                errorMessage.current = ''
                _update = {
                    recipient:
                        'ens' === recipientType.current || (!isWithdrawal && 'username' === recipientType.current)
                            ? { address: resolvedAddress.current, name: sanitizedValue }
                            : { address: sanitizedValue, name: undefined },
                    type: recipientType.current,
                    isValid: true,
                    isChanging: update.isChanging,
                    errorMessage: '',
                }
            } else {
                resolvedAddress.current = ''
                _update = {
                    recipient: { address: sanitizedValue, name: undefined },
                    type: recipientType.current,
                    isValid: false,
                    isChanging: update.isChanging,
                    errorMessage: errorMessage.current,
                }
            }
            onUpdate(_update)
        },
        [isWithdrawal, onUpdate]
    )

    const formatDisplayValue = (value: string) => {
        if (recipientType.current === 'iban' || recipientType.current === 'us') {
            return formatBankAccountDisplay(value, recipientType.current)
        }
        return value
    }

    const inputValue = recipient.name ?? recipient.address
    const trimmedInputValue = inputValue.trim()
    const isAddressLike =
        trimmedInputValue.length > 0 &&
        (trimmedInputValue.toLowerCase().startsWith('0x') || isCryptoAddress(trimmedInputValue))

    return (
        <div className="w-full">
            <label className="mb-2 block text-left text-label-l">{t('generalRecipientInput.walletAddress')}</label>
            <ValidatedInput
                value={inputValue}
                placeholder={placeholder}
                validate={checkAddress}
                onUpdate={onInputUpdate}
                className={className}
                autoComplete="on"
                name="bank-account"
                infoText={showInfoText ? infoText : undefined}
                formatDisplayValue={formatDisplayValue}
                smartPasteKind="recipient"
                multiline
                monospace={isAddressLike}
            />
        </div>
    )
}

export default GeneralRecipientInput
