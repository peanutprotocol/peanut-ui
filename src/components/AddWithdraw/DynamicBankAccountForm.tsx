'use client'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Field } from '@/components/0_Bruddle/Field'
import { Callout } from '@/components/0_Bruddle/Callout'
import { useForm, Controller, type FieldPath, type PathValue, type RegisterOptions } from 'react-hook-form'
import { useAuth } from '@/context/authContext'
import { Button } from '@/components/0_Bruddle/Button'
import { type AddBankAccountPayload, BridgeAccountOwnerType, BridgeAccountType } from '@/app/actions/types/users.types'
import BaseInput from '@/components/0_Bruddle/BaseInput'
import BaseSelect, { type BaseSelectOption } from '@/components/0_Bruddle/BaseSelect'
import { ALL_COUNTRIES_ALPHA3_TO_ALPHA2 } from '@/components/AddMoney/consts'
import { useParams, useSearchParams } from 'next/navigation'
import { useSendFlowOrigin } from '@/hooks/useSendFlowOrigin'
import {
    lacksIbanCountry,
    validateBankAccount,
    validateIban,
    withPolishIbanCountry,
} from '@/utils/bridge-accounts.utils'
import { scrollClearOfBottomNav } from '@/utils/bottom-nav-clearance.utils'
import {
    addressCountryAlpha2,
    addressCountryAlpha3,
    addressStatesFor,
    asksAddressCountry,
    bankCorridorFor,
    corridorAcceptsAddressCountry,
    findSavedBankAccount,
    fixedAddressCountry,
    isOwnerAddressCountryAccepted,
    isSavedUnderName,
    usStreetLacksLeadingNumber,
    usStreetProblem,
    type BankCorridorField,
} from '@/components/AddWithdraw/bank-corridors'
import { CountryCombobox } from '@/components/Common/CountryCombobox'
import { useResidenceIso2s } from '@/features/deposit-accounts/useResidenceIso2s'
import { buildResidenceCountryOptions } from '@/utils/residence-options'
import PeanutActionDetailsCard, { type PeanutActionDetailsCardProps } from '../Global/PeanutActionDetailsCard'
import { type Account } from '@/interfaces/interfaces'
import { getCountryFromIban, getCountryCodeForWithdraw } from '@/utils/withdraw.utils'
import {
    createSmartPasteHandler,
    extractPaymentValue,
    readClipboard,
    type PasteFieldKind,
} from '@/utils/clipboard-extract.utils'
import { useToast } from '@/components/0_Bruddle/Toast'
import { twMerge } from '@/utils/tw'
import useSavedAccounts from '@/hooks/useSavedAccounts'
import { useOwnAccountIdentity } from '@/hooks/useOwnAccountIdentity'
import { Checkbox } from '@/components/0_Bruddle/Checkbox'
import { MiniHeader } from '@/components/0_Bruddle/MiniHeader'
import { Tabs } from '@/components/0_Bruddle/Tabs'
import { PEANUT_WALLET_TOKEN_SYMBOL } from '@/constants/zerodev.consts'
import { useLocale, useTranslations } from 'next-intl'

export type IBankAccountDetails = {
    /** The saved account's type once one exists ('iban', 'gb', …): it picks the payout currency. */
    type?: string
    name?: string
    firstName: string
    lastName: string
    accountOwnerName?: string // single field for withdraw flow: a person's full name, or a company's
    email: string
    accountNumber: string
    /** Only ever read back from a saved account or the provider; the form no longer collects one. */
    bic?: string
    routingNumber: string
    sortCode: string // uk bank accounts
    clabe: string
    street: string
    city: string
    state: string
    postalCode: string
    /** The owner's address country, ISO alpha-2, where the form asks for it (the US corridor). */
    addressCountry?: string
    iban: string
    country: string
    // colombian bank accounts
    documentType?: string
    documentNumber?: string
    bankCode?: string
    accountCategory?: string
    phoneNumber?: string
}

export type OwnIbanDraft = {
    values: Pick<IBankAccountDetails, 'accountNumber' | 'accountOwnerName' | 'street' | 'city' | 'postalCode'>
    prefilledFields: FieldPath<IBankAccountDetails>[]
}

export type DynamicBankAccountFormHandle = {
    handleSubmit: () => void
    getOwnIbanDraft?: () => OwnIbanDraft | null
}

/** `field` names the input the error is about; the error then shows under it. */
export type BankFormSubmitResult = { error?: string; silent?: boolean; field?: 'accountOwnerName' }

const NAME_ANSWER_ID = 'bank-accountOwnerName-answer'

interface DynamicBankAccountFormProps {
    country: string
    countryName?: string
    onSuccess: (payload: AddBankAccountPayload, rawData: IBankAccountDetails) => Promise<BankFormSubmitResult>
    initialData?: Partial<IBankAccountDetails>
    restoredOwnIbanDraft?: OwnIbanDraft
    flow?: 'claim' | 'withdraw'
    actionDetailsProps?: Partial<PeanutActionDetailsCardProps>
    error: string | null
    hideEmailInput?: boolean
    /** Amount shown on the details card (withdraw flow passes the URL amount). */
    amountDisplay?: string
    /** Withdraw flow: the typed account already exists — select it and skip the add.
     *  When omitted (claim flow) submission proceeds normally. */
    onExistingAccount?: (account: Account) => void
    /** A saved account whose bank details were refused: typed again, it is submitted, not selected. */
    refusedAccountId?: string | null
}

export const DynamicBankAccountForm = forwardRef<DynamicBankAccountFormHandle, DynamicBankAccountFormProps>(
    (
        {
            country,
            onSuccess,
            initialData,
            restoredOwnIbanDraft,
            flow = 'withdraw',
            actionDetailsProps,
            countryName: countryNameFromProps,
            error,
            hideEmailInput = false,
            amountDisplay,
            onExistingAccount,
            refusedAccountId,
        },
        ref
    ) => {
        // One entry per country says what its account looks like — see bank-corridors.ts.
        const corridor = bankCorridorFor(country)
        const isIban = corridor?.accountType === BridgeAccountType.IBAN
        const isUk = corridor?.accountType === BridgeAccountType.GB
        const isUs = corridor?.accountType === BridgeAccountType.US
        const asksCountry = asksAddressCountry(corridor)
        const { user, fetchUser } = useAuth()
        const locale = useLocale()
        // the owner's own country is the likely answer: the residence every gate reads
        const [residenceIso2] = useResidenceIso2s()
        // a residence the provider refuses as an owner address is no default at all
        const residenceDefault = residenceIso2 && isOwnerAddressCountryAccepted(residenceIso2) ? residenceIso2 : null
        const t = useTranslations('withdraw.bankForm')
        /** The corridor table names its keys as plain strings. */
        const tKey = (key: string) => t(key as Parameters<typeof t>[0])
        const tWithdraw = useTranslations('withdraw')
        const tCommon = useTranslations('common')
        const [isSubmitting, setIsSubmitting] = useState(false)
        const [submissionError, setSubmissionError] = useState<string | null>(null)
        const [submissionErrorAtName, setSubmissionErrorAtName] = useState(false)
        // the name the server's answer is about: once the field holds another name, the answer is stale
        const [nameAnswerFor, setNameAnswerFor] = useState<string | undefined>(undefined)
        const { country: countryNameParams } = useParams()
        // Native/Capacitor passes country as a query param (?country=usa), so
        // useParams() is empty there — fall back to searchParams and finally the
        // `country` prop so this never derefs undefined (white-screen crash).
        const searchParams = useSearchParams()
        // This form also serves the claim flow, where the send marker is meaningless.
        const { isFromSendFlow } = useSendFlowOrigin()
        const framedAsSend = isFromSendFlow && flow === 'withdraw'
        const savedAccounts = useSavedAccounts()
        // the withdraw flow picks an already saved account on submit, and the profile saved on the
        // device holds none: submit waits for the live list, and a failed read keeps it off
        const savedAccountsPending = !!onExistingAccount && savedAccounts.status === 'loading'
        const savedAccountsFailed = !!onExistingAccount && savedAccounts.status === 'failed'
        const tGlobal = useTranslations('global')
        const ctaRef = useRef<HTMLDivElement>(null)
        const toast = useToast()
        const STREET_ADDRESS_MAX_LENGTH = 35 // From bridge docs: street address can be max 35 characters

        let selectedCountry = (
            countryNameFromProps ??
            (countryNameParams as string) ??
            searchParams.get('country') ??
            country ??
            ''
        ).toLowerCase()

        // for claim flow: pre-fill accountOwnerName from user if logged in, for withdraw flow: keep empty
        const defaultAccountOwnerName = flow === 'claim' && user?.user.fullName ? user.user.fullName : ''

        const {
            control,
            handleSubmit,
            setValue,
            getValues,
            watch,
            trigger,
            formState: { errors, isValid, isValidating, touchedFields, dirtyFields },
        } = useForm<IBankAccountDetails>({
            defaultValues: {
                firstName: '', // kept for backwards compatibility but not used in UI
                lastName: '', // kept for backwards compatibility but not used in UI
                accountOwnerName: defaultAccountOwnerName,
                email: flow === 'claim' ? (user?.user.email ?? '') : '', // only pre-fill email in claim flow
                accountNumber: '',
                routingNumber: '',
                sortCode: '', // uk bank accounts
                clabe: '',
                street: '',
                city: '',
                state: '',
                postalCode: '',
                addressCountry: asksCountry ? (residenceDefault ?? '') : '',
                documentType: '',
                documentNumber: '',
                bankCode: '',
                accountCategory: '',
                phoneNumber: '',
                ...initialData,
                ...restoredOwnIbanDraft?.values,
            },
            // Checked as the user types, so Continue is ready while the cursor is
            // still in the last field. Checked on blur, it stayed grey until the
            // user left that field, and a complete form looked refused (TASK-25794).
            mode: 'onChange',
        })

        /**
         * The provider's yes for each IBAN, asked once.
         *
         * Every keystroke in any field checks the whole form, the IBAN as well,
         * so without this the provider would be asked again on every keystroke.
         */
        const supportedIbans = useRef(new Map<string, Promise<boolean>>())
        const isSupportedIban = (iban: string) => {
            const key = iban.replace(/\s+/g, '')
            let check = supportedIbans.current.get(key)
            if (!check) {
                check = validateBankAccount(key)
                supportedIbans.current.set(key, check)
                // Only a yes is kept. A failed request (a 503) also reads as
                // no, so a no is asked again next time, as is a request that threw.
                const forget = () => supportedIbans.current.delete(key)
                check.then((supported) => supported || forget(), forget)
            }
            return check
        }

        /**
         * What a field holds once the user is done with it: trimmed, and a Polish
         * account number typed without its "PL" gets it, in the field, where the
         * user can see it.
         */
        const settledValue = (name: FieldPath<IBankAccountDetails>, value: string) =>
            isIban && name === 'accountNumber' ? withPolishIbanCountry(value.trim()) : value.trim()

        /**
         * Paying out to your own account, which is what nearly every payout is.
         *
         * When it holds, the form fills in the name and address the app already
         * has for this person — the verified name on the profile, and the address
         * they gave with an earlier payout account of their own. The values show
         * in the fields, so the person can read and correct them; a derived value
         * the user cannot see is a bug waiting to happen (the BIC, QA round 3).
         *
         * Paying someone else clears them and the form asks as it always did.
         */
        const [ownAccountTicked, setOwnAccountTicked] = useState(true)
        // A claim pays the claimer's own account, so only a withdraw can name a company.
        const takesCompany = flow !== 'claim' && !!corridor?.companyName
        const [companyPicked, setCompanyPicked] = useState(false)
        const isCompany = takesCompany && companyPicked
        // What the app holds is the person's own name and home address, so a
        // company gets none of it, whoever owns the company.
        const isOwnAccount = ownAccountTicked && !isCompany
        // The choice gates the read as well as the fill: an address is looked up
        // for the person's own account, never for a payout to someone else.
        const ownIdentity = useOwnAccountIdentity(flow !== 'claim', isOwnAccount)
        const canPrefill = flow !== 'claim' && (!!ownIdentity.ownerName || !!ownIdentity.address)

        /** Address fields this corridor asks for, and what we know for each. */
        const prefillableAddress = useMemo((): Partial<Record<FieldPath<IBankAccountDetails>, string>> => {
            if (!corridor?.needsAddress || !ownIdentity.address) return {}
            // An address in another country is not this account's address. The
            // provider would take it and pay out against a beneficiary who does
            // not live there.
            if (!corridorAcceptsAddressCountry(corridor, ownIdentity.address.countryCode)) return {}
            // The provider refuses an owner address in this country, so none of
            // it can be used; the form asks instead.
            if (!isOwnerAddressCountryAccepted(ownIdentity.address.countryCode)) return {}
            const { street, city, state, postalCode } = ownIdentity.address
            const fields: Partial<Record<FieldPath<IBankAccountDetails>, string>> = {
                street: street.slice(0, STREET_ADDRESS_MAX_LENGTH),
                city,
                postalCode,
            }
            // Where the form asks for the country, the address brings its own.
            const country = asksCountry
                ? addressCountryAlpha2(ownIdentity.address.countryCode)
                : fixedAddressCountry(corridor)
            if (asksCountry && country) fields.addressCountry = country
            // A state only belongs to a country that has them, and only when it
            // is one of that country's own codes — a Mexican state in a US
            // address would sit in the select as a value it cannot show.
            if (state && addressStatesFor(country).some((option) => option.code === state)) fields.state = state
            return fields
        }, [corridor, asksCountry, ownIdentity.address, STREET_ADDRESS_MAX_LENGTH])

        const prefillValues = useMemo((): Partial<Record<FieldPath<IBankAccountDetails>, string>> => {
            return {
                ...(ownIdentity.ownerName ? { accountOwnerName: ownIdentity.ownerName } : {}),
                ...prefillableAddress,
            }
        }, [ownIdentity.ownerName, prefillableAddress])

        /**
         * Did the form write the last value, rather than the user?
         *
         * The verified address is read over the network and can land long after
         * the user has typed the account number. Writing it validates the fields
         * it fills, which can make the form submittable — and the scroll below
         * would then move the page under a thumb that is mid-tap. Only a change
         * the user made may move the viewport.
         */
        const lastWriteWasPrefill = useRef(!!restoredOwnIbanDraft)
        const markUserEdit = () => {
            lastWriteWasPrefill.current = false
        }

        // What the form wrote, so unticking the box takes back exactly that and
        // nothing else.
        const writtenByPrefill = useRef<FieldPath<IBankAccountDetails>[]>([
            ...(restoredOwnIbanDraft?.prefilledFields ?? []),
        ])
        // Restored values are RHF defaults, so its dirty flags alone cannot tell
        // a restored answer from an empty form. Preserve both user answers and
        // previous prefills, and let unticking own account undo the prefills.
        const restoredFields = useRef(new Set(Object.keys(restoredOwnIbanDraft?.values ?? {})))
        // A hand edit is the person's answer and outranks anything we know. The
        // latest dirty state is read through a ref so the effect below does not
        // re-run on every keystroke and write over the keystroke that caused it.
        const dirtyFieldsRef = useRef(dirtyFields)
        dirtyFieldsRef.current = dirtyFields

        useEffect(() => {
            if (!canPrefill) return
            lastWriteWasPrefill.current = true
            if (isOwnAccount) {
                for (const [name, value] of Object.entries(prefillValues)) {
                    const field = name as FieldPath<IBankAccountDetails>
                    if (dirtyFieldsRef.current[field] || restoredFields.current.has(field)) continue
                    setValue(field, value as PathValue<IBankAccountDetails, typeof field>, { shouldValidate: true })
                    if (!writtenByPrefill.current.includes(field)) writtenByPrefill.current.push(field)
                }
                return
            }
            for (const field of writtenByPrefill.current) {
                restoredFields.current.delete(field)
                if (dirtyFieldsRef.current[field]) continue
                setValue(field, '' as PathValue<IBankAccountDetails, typeof field>, { shouldValidate: true })
            }
            writtenByPrefill.current = []
        }, [canPrefill, isOwnAccount, prefillValues, setValue])

        // The name's rules follow the owner, so a switch reads the typed name again.
        const nameReadAsCompany = useRef(isCompany)
        useEffect(() => {
            if (nameReadAsCompany.current === isCompany) return
            nameReadAsCompany.current = isCompany
            void trigger('accountOwnerName')
        }, [isCompany, trigger])

        const validateCompanyName = (value: string | undefined) => {
            const name = value?.trim() ?? ''
            const { minLength = 1, maxLength = Infinity } = corridor?.companyName ?? {}
            if (!name) return t('companyNameRequired')
            if (name.length < minLength) return t('companyNameShort')
            if (name.length > maxLength) return t('companyNameLong', { max: maxLength })
            return true
        }

        /**
         * The residence is a guess at the owner's OWN address, so it is a default
         * only while the account is the person's own (ui#3494: a Wise USD account
         * held from Lisbon has a Lisbon address). For someone else's account it
         * would be a guess about a stranger, and one that looks answered: a
         * Shanghai address went in under the payer's own United States
         * (TASK-23477). So the country starts empty there and must be picked.
         *
         * The residence can also arrive after the form mounts. It never replaces
         * a country the user or the prefill chose.
         */
        const residenceWroteCountry = useRef(asksCountry && !!residenceDefault && !initialData?.addressCountry)
        // A verified own address the provider refuses outranks the residence:
        // the residence would be a second guess that hides the refusal.
        const ownAddressRefused =
            !!ownIdentity.address && !isOwnerAddressCountryAccepted(ownIdentity.address.countryCode)
        useEffect(() => {
            if (!asksCountry) return
            if (!isOwnAccount || ownAddressRefused) {
                if (residenceWroteCountry.current && !dirtyFieldsRef.current.addressCountry) {
                    setValue('addressCountry', '', { shouldValidate: true })
                }
                residenceWroteCountry.current = false
                return
            }
            if (!residenceDefault || getValues('addressCountry')) return
            setValue('addressCountry', residenceDefault, { shouldValidate: true })
            residenceWroteCountry.current = true
        }, [asksCountry, residenceDefault, isOwnAccount, ownAddressRefused, getValues, setValue])

        // Mexico for a CLABE, the UK for a sort code; null where the form asks
        const fixedCountry = corridor ? fixedAddressCountry(corridor) : null
        const addressCountry = watch('addressCountry')
        const addressStates = useMemo(
            () => addressStatesFor(asksCountry ? addressCountry : fixedCountry),
            [asksCountry, addressCountry, fixedCountry]
        )
        // A state from another country's list is not an answer here. The list
        // is read from the form, not the render: a prefill writes the country
        // and its state together, before this render has seen the country.
        useEffect(() => {
            const state = getValues('state')
            const states = addressStatesFor(asksCountry ? getValues('addressCountry') : fixedCountry)
            if (state && !states.some((option) => option.code === state)) {
                setValue('state', '', { shouldValidate: true })
            }
            // the street rules depend on the country, so a new country re-reads the street
            if (getValues('street')) void trigger('street')
        }, [addressCountry, asksCountry, fixedCountry, getValues, setValue, trigger])

        const residenceCountryOptions = useMemo(() => buildResidenceCountryOptions(locale), [locale])
        const countryOptions = useMemo(
            () =>
                residenceCountryOptions.filter(
                    // Bridge takes the country as alpha-3, so a country without one
                    // cannot be sent; and some it refuses as an owner address
                    (option) => addressCountryAlpha3(option.value) && isOwnerAddressCountryAccepted(option.value)
                ),
            [residenceCountryOptions]
        )

        // The owner's own country, when the provider refuses it: the field stays
        // empty, and says why rather than looking like a missed default.
        const refusedOwnCountry = useMemo(() => {
            if (!asksCountry || !isOwnAccount) return null
            const refused = [ownIdentity.address?.countryCode, residenceIso2]
                .map((country) => addressCountryAlpha2(country))
                .find((country) => country && !isOwnerAddressCountryAccepted(country))
            if (!refused) return null
            return residenceCountryOptions.find((option) => option.value === refused)?.label ?? refused
        }, [asksCountry, isOwnAccount, ownIdentity.address?.countryCode, residenceIso2, residenceCountryOptions])

        // The provider's US street rules apply to an address IN the US, not to a
        // US bank account: its owner may live in Lisbon, where a street with no
        // number is a real address.
        const isUsAddress = (asksCountry ? addressCountry : fixedCountry)?.toUpperCase() === 'US'
        const street = watch('street') ?? ''
        const nameAnswerShown =
            !!submissionError && submissionErrorAtName && watch('accountOwnerName') === nameAnswerFor
        const showStreetNumberHint = isUsAddress && !usStreetProblem(street) && usStreetLacksLeadingNumber(street)

        useImperativeHandle(ref, () => ({
            handleSubmit: handleSubmit(onSubmit),
            getOwnIbanDraft: () => {
                if (flow !== 'withdraw' || !isIban || !isOwnAccount) return null
                const { accountNumber, accountOwnerName, street, city, postalCode } = getValues()
                return {
                    values: { accountNumber, accountOwnerName, street, city, postalCode },
                    prefilledFields: writtenByPrefill.current.filter((field) => !dirtyFieldsRef.current[field]),
                }
            },
        }))

        // The form is taller than a small phone, and at 375x667 its button rests
        // half behind the bottom nav: on screen, and a tap on it switches tabs.
        // The moment the form can be submitted, the button is brought clear of
        // the nav. The page moves only as far as that takes, so a user still
        // typing in the last field keeps it in view.
        // A prefill can make the form submittable on its own; that is not the
        // user finishing the last field, so it never moves the page.
        const canSubmit = isValid && !isValidating
        useEffect(() => {
            if (canSubmit && !lastWriteWasPrefill.current) scrollClearOfBottomNav(ctaRef.current)
        }, [canSubmit])

        const onSubmit = async (data: IBankAccountDetails) => {
            // If validation is still running, don't proceed
            if (isValidating) {
                console.log('Validation still checking, skipping submission')
                return
            }
            if (savedAccountsPending || savedAccountsFailed) return

            // Clear any existing submission errors before starting
            if (submissionError) {
                setSubmissionError(null)
            }

            setIsSubmitting(true)
            try {
                if (!corridor) throw new Error(t('unsupportedCountry'))
                const accountType = corridor.accountType
                // a submit with Enter does not leave the field, so the "PL" may not be in it yet
                const typedAccount = data[corridor.accountField]
                const accountNumber = isIban ? withPolishIbanCountry(typedAccount) : typedAccount

                // uk account numbers may be 6-7 digits, pad to 8 for bridge api
                const cleanedAccountNumber = isUk
                    ? accountNumber.replace(/\s/g, '').padStart(8, '0')
                    : accountNumber.replace(/\s/g, '')

                // The account already exists for the logged-in user: the withdraw
                // flow selects it and routes to review (handler owns navigation).
                // A routing number or sort code that differs from the saved one is
                // a correction, so it goes to the API like a new account.
                // Without a handler (claim flow) submission proceeds normally —
                // the old behavior pushed a claim user into the withdraw flow,
                // which dead-ended on its no-amount guard.
                // A company goes to the API too unless the account is saved under
                // that name: only the API's answer says which name the payout carries.
                const companyName = isCompany ? (data.accountOwnerName ?? '').trim() : null
                const existingAccount = findSavedBankAccount(
                    savedAccounts.status === 'ready' ? savedAccounts.accounts : [],
                    corridor,
                    cleanedAccountNumber,
                    data
                )
                if (
                    existingAccount &&
                    onExistingAccount &&
                    existingAccount.id !== refusedAccountId &&
                    (!companyName || isSavedUnderName(existingAccount, companyName))
                ) {
                    onExistingAccount(existingAccount)
                    return
                }

                // split a person's accountOwnerName into first and last name for all flows
                // note: bridge api requires both first_name and last_name for individual accounts,
                // so we validate that accountOwnerName contains at least 2 words in the form
                let firstName: string
                let lastName: string

                if (companyName) {
                    firstName = ''
                    lastName = ''
                } else if (data.accountOwnerName) {
                    // split the trimmed name into parts using one or more whitespace characters as the separator
                    // this allows to handle cases where the name has multiple parts like "Peanut Guy" or "Happy Peanut Guy"
                    const nameParts = data.accountOwnerName.trim().split(/\s+/)
                    firstName = nameParts[0] || ''
                    lastName = nameParts.slice(1).join(' ') || ''
                } else {
                    // fallback to firstName/lastName if accountOwnerName is not set (backwards compatibility)
                    firstName = data.firstName || ''
                    lastName = data.lastName || ''
                }

                const iban = data.iban || getValues('iban')

                // SEPA routes by IBAN, so the destination country must come from the
                // IBAN itself — not the country picked on the previous screen. We
                // relaxed the "IBAN must match the selected country" gate, so without
                // this a German IBAN entered under "Spain" would reach Bridge with
                // countryCode=ESP and 400. Derive all three country fields from the
                // IBAN to keep the Bridge payload internally consistent (exactly what
                // the old equality gate guaranteed, just sourced from the IBAN).
                // Single normalized IBAN source: the IBAN is entered in the
                // accountNumber field (→ cleanedAccountNumber), but fall back to the
                // separate `iban` form value so the country never derives off an empty
                // string (which would send an empty countryCode to Bridge → 400).
                const normalizedIban = isIban ? cleanedAccountNumber || (iban || '').replace(/\s/g, '') : ''
                const ibanCountryCode = isIban
                    ? getCountryCodeForWithdraw(normalizedIban.slice(0, 2).toUpperCase())
                    : ''
                const ibanCountryName = isIban ? (getCountryFromIban(normalizedIban) ?? selectedCountry) : ''
                const resolvedCountryCode = isUs ? 'USA' : isIban ? ibanCountryCode : country.toUpperCase()

                const payload: Partial<AddBankAccountPayload> = {
                    accountType,
                    accountNumber: cleanedAccountNumber,
                    countryCode: resolvedCountryCode,
                    countryName: isIban ? ibanCountryName : selectedCountry,
                    accountOwnerType: companyName ? BridgeAccountOwnerType.BUSINESS : BridgeAccountOwnerType.INDIVIDUAL,
                    accountOwnerName: companyName
                        ? { businessName: companyName }
                        : { firstName: firstName.trim(), lastName: lastName.trim() },
                    ...(corridor.needsAddress && {
                        address: {
                            street: data.street ?? '',
                            city: data.city ?? '',
                            // no state for a country without them, rather than an empty one
                            ...(data.state ? { state: data.state } : {}),
                            postalCode: data.postalCode ?? '',
                            // the owner's country where the form asks; the account's otherwise
                            country: asksCountry
                                ? (addressCountryAlpha3(data.addressCountry) ?? '')
                                : resolvedCountryCode,
                        },
                    }),
                }

                // The corridor names its own extra fields, so a new one needs no
                // branch here.
                for (const field of corridor.fields) {
                    const value = data[field.name]
                    if (!value) continue
                    payload[field.name] = field.normalize ? field.normalize(value) : value
                }

                const result = await onSuccess(payload as AddBankAccountPayload, {
                    ...data,
                    iban: isIban ? accountNumber || iban || '' : '',
                    accountNumber: isIban ? '' : data.accountNumber,
                    sortCode: isUk ? data.sortCode : '',
                    country,
                    firstName: firstName.trim(),
                    lastName: lastName.trim(),
                    name: data.name,
                })
                if (result.error) {
                    if (!result.silent) {
                        setSubmissionError(result.error)
                        setSubmissionErrorAtName(result.field === 'accountOwnerName')
                        setNameAnswerFor(data.accountOwnerName)
                    }
                    setIsSubmitting(false)
                } else {
                    setIsSubmitting(false)
                }
            } catch (error) {
                setSubmissionError(error instanceof Error ? error.message : String(error))
                setSubmissionErrorAtName(false)
            } finally {
                setIsSubmitting(false)
            }
        }

        const smartPasteKindFor = (name: keyof IBankAccountDetails): PasteFieldKind | undefined => {
            switch (name) {
                case 'clabe':
                    return 'clabe'
                case 'routingNumber':
                    return 'routingNumber'
                case 'sortCode':
                    return 'ukSortCode'
                case 'accountNumber':
                    return isIban ? 'iban' : isUk ? 'ukAccount' : isUs ? 'usAccount' : undefined
                default:
                    return undefined
            }
        }

        // Tap-to-paste: read the clipboard, pull the payment token out of it for
        // fields that know their shape (IBAN, routing, sort code…), and drop raw
        // text into the rest. Same extractor the onPaste (Ctrl+V) path uses, so
        // both give the same result.
        const handlePasteInto = async <TName extends FieldPath<IBankAccountDetails>>(
            name: TName,
            afterChange?: (value: string) => Promise<void> | void
        ) => {
            const result = await readClipboard()
            if (!result.ok) {
                toast.info(result.reason === 'unavailable' ? t('pasteUnavailable') : t('pasteEmpty'))
                return
            }
            const kind = smartPasteKindFor(name)
            const value = settledValue(
                name,
                kind ? (extractPaymentValue(result.text, kind) ?? result.text) : result.text
            )
            // A tap on the button never blurs the input, so validate and touch
            // here, and run what the field's blur runs.
            setValue(name, value as PathValue<IBankAccountDetails, TName>, {
                shouldValidate: true,
                shouldTouch: true,
                shouldDirty: true,
            })
            await afterChange?.(value)
        }

        // `label`, not `placeholder`: these strings were always field names
        // ("Account Owner Name", "BIC", "Sort Code"), so as placeholders they
        // vanished the moment the user typed and left six identical grey boxes
        // with no way to tell IBAN from BIC on review.
        const renderInput = <TName extends FieldPath<IBankAccountDetails>>(
            name: TName,
            label: string,
            rules: RegisterOptions<IBankAccountDetails, TName>,
            type: string = 'text',
            rightAdornment?: React.ReactNode,
            onBlur?: (value: string) => Promise<void> | void,
            showCharCount?: boolean,
            maxLength?: number,
            helper?: string
        ) => {
            const smartPasteKind = smartPasteKindFor(name)
            // A tap-to-paste icon on every field except the char-count ones (the
            // address lines), whose trailing slot is already taken by the counter.
            const showPaste = !showCharCount
            return (
                <Field
                    label={label}
                    htmlFor={`bank-${name}`}
                    helper={helper}
                    error={errors[name] && touchedFields[name] ? (errors[name]?.message ?? '') : undefined}
                >
                    <div className="relative">
                        <Controller
                            name={name}
                            control={control}
                            rules={rules}
                            render={({ field }) => (
                                <>
                                    <BaseInput
                                        {...field}
                                        id={`bank-${name}`}
                                        type={type}
                                        onChange={(event) => {
                                            markUserEdit()
                                            field.onChange(event)
                                        }}
                                        {...(name === 'accountOwnerName' && nameAnswerShown
                                            ? { 'aria-invalid': true, 'aria-describedby': NAME_ANSWER_ID }
                                            : {})}
                                        onPaste={
                                            smartPasteKind
                                                ? createSmartPasteHandler(smartPasteKind, (value: string) => {
                                                      markUserEdit()
                                                      field.onChange(value)
                                                  })
                                                : undefined
                                        }
                                        className={twMerge('text-body-s', showPaste && 'pr-12')}
                                        onBlur={async (_e) => {
                                            const value =
                                                typeof field.value === 'string' ? settledValue(name, field.value) : ''
                                            // Written only when it changes: every write checks the
                                            // form again, and a tap on Continue blurs the field
                                            // first, so a needless check could grey the button
                                            // out under that tap.
                                            if (typeof field.value === 'string' && value !== field.value) {
                                                field.onChange(value)
                                            }
                                            field.onBlur()
                                            if (onBlur) {
                                                await onBlur(value)
                                            }
                                        }}
                                        rightContent={
                                            showCharCount && maxLength ? (
                                                <span className="text-body-xs">
                                                    {field.value?.length ?? 0}/{maxLength}
                                                </span>
                                            ) : undefined
                                        }
                                    />
                                    {showPaste && (
                                        <div className="absolute top-1/2 right-1 -translate-y-1/2">
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="small"
                                                shape="square"
                                                icon="paste"
                                                iconSize={20}
                                                aria-label={t('pasteAria')}
                                                title={t('pasteAria')}
                                                onClick={() => {
                                                    markUserEdit()
                                                    void handlePasteInto(name, onBlur)
                                                }}
                                                // the base `w-full` utility beats `.btn-square`
                                                className="w-10 text-foreground-secondary"
                                            />
                                        </div>
                                    )}
                                </>
                            )}
                        />
                    </div>
                </Field>
            )
        }

        const renderSelect = (
            name: keyof IBankAccountDetails,
            label: string,
            placeholder: string,
            options: BaseSelectOption[],
            rules: RegisterOptions<IBankAccountDetails>
        ) => (
            // the trigger is a button, so htmlFor cannot name it — aria-label does
            <Field
                label={label}
                error={errors[name] && touchedFields[name] ? (errors[name]?.message ?? '') : undefined}
            >
                <Controller
                    name={name}
                    control={control}
                    rules={rules}
                    render={({ field }) => (
                        <BaseSelect
                            options={options}
                            aria-label={label}
                            placeholder={placeholder}
                            value={field.value}
                            onValueChange={(value: string) => {
                                markUserEdit()
                                field.onChange(value)
                            }}
                            onBlur={field.onBlur}
                            className="h-12 w-full rounded-sm text-body-s"
                        />
                    )}
                />
            </Field>
        )

        const countryCodeForFlag = useMemo(() => {
            return ALL_COUNTRIES_ALPHA3_TO_ALPHA2[country.toUpperCase()] ?? country.toUpperCase()
        }, [country])

        return (
            <div className="my-auto flex h-full w-full flex-col justify-center gap-4 pb-4">
                {(flow !== 'withdraw' || amountDisplay) && (
                    <PeanutActionDetailsCard
                        countryCodeForFlag={countryCodeForFlag.toLowerCase()}
                        transactionType={'WITHDRAW_BANK_ACCOUNT'}
                        recipientType={'BANK_ACCOUNT'}
                        recipientName={country}
                        amount={amountDisplay ?? ''}
                        tokenSymbol={PEANUT_WALLET_TOKEN_SYMBOL}
                        {...actionDetailsProps}
                        // after the spread: the flow-guarded value stays authoritative even
                        // though actionDetailsProps is a Partial of the card's full props
                        isFromSendFlow={framedAsSend}
                    />
                )}

                <div className="flex flex-col gap-4">
                    <h3 className="text-heading-card text-foreground-primary">{t('heading')}</h3>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            handleSubmit(onSubmit)()
                        }}
                        className={twMerge('flex flex-col gap-4', isIban && flow === 'withdraw' && 'ph-mask')}
                    >
                        {/* The account: what the money is paid into. Grouped so the
                            screen reads as two short questions instead of six fields. */}
                        <div className="flex flex-col gap-4">
                            <MiniHeader>{t('groupBankAccount')}</MiniHeader>
                            {isIban
                                ? renderInput(
                                      'accountNumber',
                                      t('iban'),
                                      {
                                          required: t('ibanRequired'),
                                          validate: async (val: string) => {
                                              const iban = withPolishIbanCountry(val)
                                              const isValidIban = await validateIban(iban)
                                              if (!isValidIban) {
                                                  return lacksIbanCountry(iban)
                                                      ? t('ibanCountryLetters')
                                                      : t('ibanInvalid')
                                              }

                                              // SEPA routes by IBAN — the country picked on the
                                              // previous screen is cosmetic for a EUR payout. Don't
                                              // force the IBAN's country to equal the dropdown: that
                                              // false-rejected a German IBAN with Spain selected, and
                                              // blocked UK users withdrawing EUR to a GB IBAN. Gate on
                                              // actual support instead (BE allowedCountries: SEPA/US/CA).
                                              const isSupported = await isSupportedIban(iban)
                                              if (!isSupported) return t('ibanUnsupported')

                                              return true
                                          },
                                      },
                                      'text'
                                  )
                                : corridor &&
                                  renderInput(
                                      corridor.accountField,
                                      tKey(corridor.accountLabelKey),
                                      {
                                          required: tKey(corridor.accountRequiredKey),
                                          validate: (value: string) =>
                                              corridor.accountTest(value) || tKey(corridor.accountInvalidKey),
                                      },
                                      'text'
                                  )}

                            {corridor?.fields.map((field: BankCorridorField) =>
                                field.kind === 'select' ? (
                                    <div key={field.name}>
                                        {renderSelect(
                                            field.name,
                                            tKey(field.labelKey),
                                            tKey(field.labelKey),
                                            (field.options ?? []).map((option) => ({
                                                label: tKey(option.labelKey),
                                                value: option.value,
                                            })),
                                            { required: tKey(field.requiredKey) }
                                        )}
                                    </div>
                                ) : (
                                    <div key={field.name}>
                                        {renderInput(
                                            field.name,
                                            tKey(field.labelKey),
                                            {
                                                required: tKey(field.requiredKey),
                                                validate: (value?: string) =>
                                                    !field.test ||
                                                    field.test(value ?? '') ||
                                                    tKey(field.invalidKey ?? field.requiredKey),
                                            },
                                            'text',
                                            undefined,
                                            undefined,
                                            undefined,
                                            undefined,
                                            field.helperKey ? tKey(field.helperKey) : undefined
                                        )}
                                    </div>
                                )
                            )}
                        </div>

                        {/* The person or company the account belongs to, and their
                            address. For the user's own account the form can fill in both. */}
                        <div className="flex flex-col gap-4 pt-2">
                            <MiniHeader>{t('groupAccountOwner')}</MiniHeader>
                            {/* CLAIM FLOW: show name field for guest users or logged-in users without fullName */}
                            {flow === 'claim' && !user?.user.userId && (
                                <div className="w-full">
                                    {renderInput('accountOwnerName', t('accountOwnerName'), {
                                        required: t('accountOwnerNameRequired'),
                                        validate: (value: string | undefined) => {
                                            const trimmed = value?.trim() ?? ''
                                            const parts = trimmed.split(/\s+/)
                                            if (parts.length < 2) {
                                                return t('accountOwnerNameFull')
                                            }
                                            return true
                                        },
                                    })}
                                </div>
                            )}
                            {flow === 'claim' && user?.user.userId && !user.user.fullName && (
                                <div className="w-full">
                                    {renderInput('accountOwnerName', t('accountOwnerName'), {
                                        required: t('accountOwnerNameRequired'),
                                        validate: (value: string | undefined) => {
                                            const trimmed = value?.trim() ?? ''
                                            const parts = trimmed.split(/\s+/)
                                            if (parts.length < 2) {
                                                return t('accountOwnerNameFull')
                                            }
                                            return true
                                        },
                                    })}
                                </div>
                            )}
                            {flow === 'claim' &&
                                user?.user.userId &&
                                !user.user.email &&
                                !hideEmailInput &&
                                renderInput('email', t('email'), {
                                    required: t('emailRequired'),
                                })}

                            {takesCompany && (
                                <Tabs
                                    fullWidth="stretch"
                                    aria-label={t('groupAccountOwner')}
                                    value={isCompany ? 'company' : 'person'}
                                    onValueChange={(value) => setCompanyPicked(value === 'company')}
                                    tabs={[
                                        { value: 'person', label: t('ownerPerson') },
                                        { value: 'company', label: t('ownerCompany') },
                                    ]}
                                />
                            )}

                            {/* Most payouts go to the person's own account, so the box
                                starts ticked and the fields below start filled in. */}
                            {canPrefill && !isCompany && (
                                <div className="flex w-full flex-col gap-1">
                                    <Checkbox
                                        className="w-full"
                                        label={t('ownAccount')}
                                        value={ownAccountTicked}
                                        onChange={(e) => setOwnAccountTicked(e.target.checked)}
                                    />
                                    {isOwnAccount && (
                                        <p className="text-body-xs text-foreground-secondary">
                                            {t('ownAccountFilled')}
                                        </p>
                                    )}
                                </div>
                            )}

                            {/* WITHDRAW FLOW: always show account owner's name field (empty by default) */}
                            {flow !== 'claim' && (
                                <div className="flex w-full flex-col gap-4">
                                    {renderInput(
                                        'accountOwnerName',
                                        isCompany ? t('companyName') : t('accountOwnerName'),
                                        isCompany
                                            ? { required: t('companyNameRequired'), validate: validateCompanyName }
                                            : {
                                                  required: t('accountOwnerNameRequired'),
                                                  validate: (value: string | undefined) => {
                                                      const trimmed = value?.trim() ?? ''
                                                      const parts = trimmed.split(/\s+/)
                                                      if (parts.length < 2) {
                                                          return t('accountOwnerNameFull')
                                                      }
                                                      return true
                                                  },
                                              },
                                        'text',
                                        undefined,
                                        undefined,
                                        undefined,
                                        undefined,
                                        isCompany
                                            ? t('companyNameHelper')
                                            : corridor && !takesCompany
                                              ? t('companyUnavailable')
                                              : undefined
                                    )}
                                    {nameAnswerShown && (
                                        <div id={NAME_ANSWER_ID}>
                                            <Callout priority="error">{submissionError}</Callout>
                                        </div>
                                    )}
                                </div>
                            )}
                            {corridor?.needsAddress && (
                                /* The address belongs to the account owner, so it sits
                                   under the same heading and takes no step of its own. */
                                <div className="flex flex-col gap-4">
                                    {asksCountry && (
                                        // the trigger is an input the combobox owns, so aria-label names it
                                        <Field
                                            label={t('countryLabel')}
                                            helper={
                                                refusedOwnCountry && !addressCountry
                                                    ? t('countryUnavailable', { country: refusedOwnCountry })
                                                    : undefined
                                            }
                                            error={
                                                errors.addressCountry && touchedFields.addressCountry
                                                    ? (errors.addressCountry.message ?? '')
                                                    : undefined
                                            }
                                        >
                                            <Controller
                                                name="addressCountry"
                                                control={control}
                                                rules={{ required: t('countryRequired') }}
                                                render={({ field }) => (
                                                    <CountryCombobox
                                                        options={countryOptions}
                                                        value={field.value}
                                                        aria-label={t('countryLabel')}
                                                        placeholder={t('countryPlaceholder')}
                                                        onValueChange={(value) => {
                                                            markUserEdit()
                                                            residenceWroteCountry.current = false
                                                            field.onChange(value)
                                                            field.onBlur()
                                                        }}
                                                    />
                                                )}
                                            />
                                        </Field>
                                    )}
                                    {renderInput(
                                        'street',
                                        t('streetLabel'),
                                        {
                                            required: t('streetRequired'),
                                            maxLength: {
                                                value: STREET_ADDRESS_MAX_LENGTH,
                                                message: t('streetMax'),
                                            },
                                            minLength: { value: 4, message: t('streetMin') },
                                            // read at validation time: the rules follow the country
                                            validate: (value: string) => {
                                                const country = asksCountry ? getValues('addressCountry') : fixedCountry
                                                if (country?.toUpperCase() !== 'US') return true
                                                const problem = usStreetProblem(value ?? '')
                                                if (problem === 'poBox') return t('streetNoPoBox')
                                                if (problem === 'noNumber') return t('streetNumberRequired')
                                                return true
                                            },
                                        },
                                        'text',
                                        undefined,
                                        undefined,
                                        true,
                                        STREET_ADDRESS_MAX_LENGTH,
                                        // a hint only: "N123W456 Main Rd" is a real address
                                        showStreetNumberHint ? t('streetNumberHint') : undefined
                                    )}

                                    {renderInput('city', t('cityLabel'), { required: t('cityRequired') })}

                                    {/* Only a US or Mexican address carries a state here; any
                                        other has none, so a required empty dropdown would wall the form. */}
                                    {addressStates.length > 0 && (
                                        <div>
                                            {renderSelect(
                                                'state',
                                                t('stateLabel'),
                                                t('state'),
                                                addressStates.map((state) => ({
                                                    label: state.name,
                                                    value: state.code,
                                                })),
                                                {
                                                    // read at validation time: the list follows the country
                                                    validate: (value) =>
                                                        addressStatesFor(
                                                            asksCountry ? getValues('addressCountry') : fixedCountry
                                                        ).length === 0 ||
                                                        !!value ||
                                                        t('stateRequired'),
                                                }
                                            )}
                                        </div>
                                    )}

                                    {renderInput('postalCode', t('postalCodeLabel'), {
                                        required: t('postalCodeRequired'),
                                    })}
                                </div>
                            )}
                        </div>

                        {/*
                         * The button is the LAST child, after the error: the
                         * shell's reservation under the page clears whatever ends it.
                         */}
                        <div ref={ctaRef} className="flex flex-col gap-4" data-testid="bank-form-cta">
                            {savedAccountsFailed ? (
                                // a new read of /users/me keeps what the user typed, which a reload would lose
                                <Callout
                                    priority="error"
                                    ctas={[
                                        {
                                            label: tGlobal('backendErrorScreen.tryAgain'),
                                            onClick: () => void fetchUser(),
                                        },
                                    ]}
                                >
                                    {tGlobal('backendErrorScreen.slowDescription')}
                                </Callout>
                            ) : submissionError ? (
                                !submissionErrorAtName && <Callout priority="error">{submissionError}</Callout>
                            ) : (
                                error && <Callout priority="error">{error}</Callout>
                            )}
                            <Button
                                type="submit"
                                variant="primary"
                                shadowSize="4"
                                className="w-full"
                                loading={isSubmitting || isValidating || savedAccountsPending}
                                disabled={
                                    isSubmitting ||
                                    !isValid ||
                                    isValidating ||
                                    savedAccountsPending ||
                                    savedAccountsFailed
                                }
                            >
                                {flow === 'withdraw' ? tCommon('continue') : tWithdraw('review')}
                            </Button>
                        </div>
                    </form>
                </div>
            </div>
        )
    }
)

DynamicBankAccountForm.displayName = 'DynamicBankAccountForm'
