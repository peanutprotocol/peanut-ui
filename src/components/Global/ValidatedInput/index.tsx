import BaseInput from '@/components/0_Bruddle/BaseInput'
import MoreInfo from '@/components/Global/MoreInfo'
import { createSmartPasteHandler, type PasteFieldKind } from '@/utils/clipboard-extract.utils'
import { useClipboardSuggestion } from '@/hooks/useClipboardSuggestion'
import { useDebounce } from '@/hooks/useDebounce'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import * as Sentry from '@sentry/nextjs'
import { useTranslations } from 'next-intl'
import { type ChangeEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { twMerge } from '@/utils/tw'
import { Icon } from '../Icons/Icon'
import Loading from '../Loading'

type ValidatedInputProps = {
    value: string
    placeholder?: string
    debounceTime?: number
    validationNonce?: number
    validate: (value: string) => Promise<boolean>
    shouldValidate?: (value: string) => boolean
    onUpdate: (update: InputUpdate) => void
    className?: string
    autoComplete?: string
    name?: string
    'aria-label'?: string
    infoText?: string
    formatDisplayValue?: (value: string) => string
    isSetupFlow?: boolean
    isInputChanging?: boolean
    validationIsNeutral?: boolean
    smartPasteKind?: PasteFieldKind
    /** Fixed text before the value, such as the "@" of a username. */
    prefix?: string
    /** The clear (×) button was tapped. */
    onClear?: () => void
    /** Wrap long values (such as wallet addresses) onto multiple lines instead of clipping horizontally. */
    multiline?: boolean
    /** Render the field value in a monospaced font for character-by-character verification. */
    monospace?: boolean
}

export type InputUpdate = {
    value: string
    isValid: boolean
    isChanging: boolean
}

const ValidatedInput = ({
    placeholder = '',
    value,
    debounceTime = 750,
    validationNonce = 0,
    onUpdate,
    validate,
    shouldValidate,
    className,
    autoComplete,
    name,
    'aria-label': ariaLabel,
    infoText,
    formatDisplayValue,
    isSetupFlow = false,
    isInputChanging = false,
    validationIsNeutral = false,
    smartPasteKind,
    prefix,
    onClear,
    multiline = false,
    monospace = false,
}: ValidatedInputProps) => {
    const t = useTranslations('global')
    const reduceMotion = useReducedMotion()
    const [isValid, setIsValid] = useState(false)
    const [isValidating, setIsValidating] = useState(false)
    const debouncedValue = useDebounce(value, debounceTime)
    const {
        suggestion,
        check: checkClipboard,
        dismiss: dismissSuggestion,
    } = useClipboardSuggestion(smartPasteKind ?? 'recipient', value, !!smartPasteKind)
    const previousValueRef = useRef(value)
    const currentValueRef = useRef(value)
    const _listId = useRef(`datalist-${Math.random().toString(36).substr(2, 9)}`)
    const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
    const setInputRef = (el: HTMLInputElement | HTMLTextAreaElement | null) => {
        inputRef.current = el
    }

    useEffect(() => {
        if (!inputRef.current) return

        // disable translation for the input element
        inputRef.current.setAttribute('translate', 'no')
        inputRef.current.classList.add('notranslate')

        // create a MutationObserver to monitor changes in the input element
        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                // handle added nodes to remove unwanted elements (e.g., google translate overlays)
                if (mutation.type === 'childList') {
                    Array.from(mutation.addedNodes).forEach((node) => {
                        if (
                            node.nodeType === 1 &&
                            ((node as Element).classList?.contains('google-translate-skip') ||
                                (node as Element).getAttribute('translate') === 'yes')
                        ) {
                            ;(node as Element).remove()
                        }
                    })
                }

                // ensure the input value matches current value ref
                if (inputRef.current && inputRef.current.value !== currentValueRef.current) {
                    inputRef.current.value = currentValueRef.current
                }
            })
        })

        // observe input for changes
        observer.observe(inputRef.current, {
            childList: true, // monitor child node additions/removals
            subtree: true, // monitor changes in all descendant nodes
            characterData: true, // monitor changes to text content
            attributes: true, // monitor changes to attributes
        })

        // cleanup observer when the component unmounts
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        if (debouncedValue === '') {
            return
        }

        // Incomplete input (e.g. too short to be a real handle): treat as still-changing
        // rather than invalid, so we skip the lookup and suppress the error UI.
        if (shouldValidate && !shouldValidate(debouncedValue)) {
            setIsValidating(false)
            setIsValid(false)
            if (currentValueRef.current === debouncedValue) {
                onUpdate({ value: debouncedValue, isValid: false, isChanging: true })
            }
            return
        }

        let isStale = false
        previousValueRef.current = debouncedValue
        setIsValidating(true)

        validate(debouncedValue)
            .then((isValid) => {
                if (isStale) return
                setIsValid(isValid)
                if (currentValueRef.current === debouncedValue) {
                    onUpdate({ value: debouncedValue, isValid, isChanging: false })
                }
            })
            .catch((error) => {
                if (isStale) return
                console.error('Unexpected error while validating input field:', error)
                setIsValid(false)
                if (currentValueRef.current === debouncedValue) {
                    onUpdate({ value: debouncedValue, isValid: false, isChanging: false })
                }
                Sentry.captureException(error)
            })
            .finally(() => {
                if (!isStale) {
                    setIsValidating(false)
                }
            })

        return () => {
            isStale = true
        }
    }, [debouncedValue, validationNonce])

    // Update currentValueRef when value changes
    useEffect(() => {
        currentValueRef.current = value
    }, [value])

    const displayValue = formatDisplayValue ? formatDisplayValue(value) : value

    // auto-size multiline textarea so short inputs stay 48px and long addresses wrap cleanly
    useLayoutEffect(() => {
        if (!multiline) return
        const el = inputRef.current
        if (!(el instanceof HTMLTextAreaElement)) return
        el.style.height = 'auto'
        if (el.scrollHeight > 0) {
            el.style.height = `${el.scrollHeight}px`
        }
    }, [multiline, displayValue])

    const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        // strip newlines in multiline mode so pasted or typed line breaks never enter a single-value field
        const newValue = multiline ? e.target.value.replace(/[\r\n]+/g, '') : e.target.value
        currentValueRef.current = newValue
        onUpdate({
            value: newValue,
            isValid: false,
            isChanging: true,
        })
    }

    const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault()
        }
    }

    return (
        <div className="w-full">
            <div
                className={twMerge(
                    // the composed box IS the input chrome: DS states only, callers
                    // pass layout classes at most (input board has no valid state).
                    // The composed box owns the focus border so it encloses both
                    // the text field and the trailing clear (×) affordance.
                    // The shared 3px blue ring replaces the border on every focus.
                    'relative w-full rounded-sm border border-border-default bg-background-default outline-action-focus focus-within:border-transparent focus-within:outline-[3px] focus-within:outline-action-focus focus-within:outline-solid',
                    value && !isValidating && !isValid && !validationIsNeutral && debouncedValue === value
                        ? 'border-border-error'
                        : '',
                    className
                )}
                data-input-container="true"
                translate="no"
            >
                <div className="absolute top-1/2 left-1 z-10 flex -translate-y-1/2 items-center gap-1">
                    {infoText && (
                        <div className="notranslate flex h-6 w-6 items-center justify-center bg-background-default">
                            <MoreInfo text={infoText} />
                        </div>
                    )}
                    {prefix && (
                        <span aria-hidden="true" className="pl-3 text-body-s text-foreground-secondary">
                            {prefix}
                        </span>
                    )}
                </div>

                <div className="notranslate flex w-full items-center" translate="no">
                    {multiline ? (
                        <textarea
                            ref={setInputRef}
                            rows={1}
                            value={displayValue}
                            onChange={handleChange}
                            onKeyDown={handleKeyDown}
                            onFocus={smartPasteKind ? () => checkClipboard() : undefined}
                            onPaste={
                                smartPasteKind
                                    ? createSmartPasteHandler(smartPasteKind, (v) => {
                                          dismissSuggestion()
                                          onUpdate({ value: v, isValid: false, isChanging: true })
                                      })
                                    : undefined
                            }
                            className={twMerge(
                                'notranslate block min-h-12 w-full resize-none overflow-hidden border-0 bg-background-default py-3.5 pr-1 text-body-s break-all text-foreground-primary outline-none select-text focus:outline-none focus-visible:outline-none active:bg-background-default',
                                !!infoText ? 'pl-0' : prefix ? 'pl-8' : 'pl-4',
                                monospace && 'font-mono'
                            )}
                            placeholder={placeholder}
                            spellCheck={false}
                            autoComplete={autoComplete || 'off'}
                            autoCorrect="off"
                            autoCapitalize="off"
                            name={name}
                            aria-label={ariaLabel}
                            translate="no"
                            style={{
                                WebkitTapHighlightColor: 'transparent',
                                WebkitTextFillColor: 'inherit',
                            }}
                        />
                    ) : (
                        <BaseInput
                            ref={setInputRef}
                            type="text"
                            value={displayValue}
                            onChange={handleChange}
                            onFocus={smartPasteKind ? () => checkClipboard() : undefined}
                            onPaste={
                                smartPasteKind
                                    ? createSmartPasteHandler(smartPasteKind, (v) => {
                                          dismissSuggestion()
                                          onUpdate({ value: v, isValid: false, isChanging: true })
                                      })
                                    : undefined
                            }
                            className={twMerge(
                                `notranslate w-full border-0 bg-background-default pr-1 text-body-s outline-none focus:outline-none focus-visible:outline-none active:bg-background-default`,
                                !!infoText ? 'pl-0' : prefix ? 'pl-8' : 'pl-4',
                                monospace && 'font-mono'
                            )}
                            placeholder={placeholder}
                            spellCheck="false"
                            autoComplete={autoComplete || 'off'}
                            autoCorrect="off"
                            autoCapitalize="off"
                            name={name}
                            aria-label={ariaLabel}
                            translate="no"
                            style={{
                                WebkitTapHighlightColor: 'transparent',
                                WebkitTextFillColor: 'inherit',
                            }}
                        />
                    )}
                    {value && (
                        <div
                            className={`h-full ${
                                isValidating
                                    ? 'opacity-100'
                                    : 'bg-background-default opacity-100 transition-opacity hover:opacity-100 md:opacity-0'
                            }`}
                        >
                            {isValidating ? (
                                <div className="flex h-full w-12 items-center justify-center">
                                    <Loading />
                                </div>
                            ) : !!isSetupFlow && !isValid && !isInputChanging && !validationIsNeutral ? (
                                <div className="mr-2 flex h-full items-center justify-center rounded-full">
                                    <Icon size={20} className="text-foreground-error" name="error" />
                                </div>
                            ) : !!isSetupFlow && !!isValid && !isInputChanging ? (
                                <div className="mr-2 flex size-5 items-center justify-center rounded-full bg-background-icon-bubble-green">
                                    <Icon size={12} className="rounded-full p-0 text-white" name="check" />
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    aria-label={t('invitesGraph.clear')}
                                    onClick={(e) => {
                                        e.preventDefault()
                                        onClear?.()
                                        onUpdate({ value: '', isValid: false, isChanging: false })
                                    }}
                                    className="relative flex h-full w-6 items-center justify-center pr-2 transition-opacity duration-instant after:absolute after:-inset-x-3 focus-visible:outline-[3px] focus-visible:outline-action-focus active:opacity-60 md:w-8 md:pr-0"
                                    data-input-clear="true"
                                >
                                    <Icon className="h-6 w-6" name="cancel" />
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>
            <AnimatePresence initial={false}>
                {smartPasteKind && suggestion && !value && (
                    <motion.div
                        animate={{ height: 'auto', opacity: 1, marginTop: 4 }}
                        {...(reduceMotion
                            ? {}
                            : {
                                  initial: { height: 0, opacity: 0, marginTop: 0 },
                                  exit: { height: 0, opacity: 0, marginTop: 0 },
                                  transition: { duration: 0.25, ease: 'easeOut' },
                              })}
                        className="overflow-hidden"
                    >
                        <button
                            type="button"
                            onClick={() => {
                                dismissSuggestion()
                                onUpdate({ value: suggestion, isValid: false, isChanging: true })
                            }}
                            className="flex w-full items-start gap-1 rounded-sm border border-border-default bg-background-default px-3 py-2 text-left text-body-xs font-medium text-foreground-primary transition-colors hover:bg-background-disabled"
                        >
                            <Icon name="paste" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span className="break-all">
                                {t.rich('validatedInput.paste', {
                                    value: () => <span className="notranslate">{suggestion}</span>,
                                })}
                            </span>
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}

export default ValidatedInput
