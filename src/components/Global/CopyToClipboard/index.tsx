import React, { useState, forwardRef, useImperativeHandle, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { twMerge } from '@/utils/tw'
import { Icon } from '../Icons/Icon'
import { Button, type ButtonSize } from '@/components/0_Bruddle/Button'
import { useToast } from '@/components/0_Bruddle/Toast'
import { copyTextToClipboard } from '@/utils/clipboard.utils'

export interface CopyToClipboardRef {
    copy: () => void
}

interface Props {
    textToCopy: string
    fill?: string
    className?: string
    iconSize?: '2' | '3' | '4' | '5' | '6' | '8'
    type?: 'button' | 'icon'
    buttonSize?: ButtonSize
    onCopy?: () => void
    /** icon mode only: render a plain glyph with no button semantics — for
     *  hosts that are themselves the copy button (nesting <button> is invalid
     *  DOM). The host drives copy() through the imperative ref. */
    interactive?: boolean
    /** button mode only: the label at rest. Once copied it reads "Copied" for
     *  two seconds, so the control itself confirms the copy. Defaults to "Copy code". */
    label?: React.ReactNode
}

const CopyToClipboard = forwardRef<CopyToClipboardRef, Props>(
    (
        {
            textToCopy,
            fill = 'black',
            className,
            iconSize = '6',
            type = 'icon',
            buttonSize,
            onCopy,
            interactive = true,
            label,
        },
        ref
    ) => {
        const t = useTranslations('global')
        const toast = useToast()
        const [copied, setCopied] = useState(false)

        const copy = useCallback(async () => {
            const didCopy = await copyTextToClipboard(textToCopy)
            if (!didCopy) {
                toast.error(t('copyToClipboard.copyFailed'))
                return
            }
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
            onCopy?.()
        }, [textToCopy, onCopy, toast, t])

        useImperativeHandle(ref, () => ({ copy }), [copy])

        const handleCopy = (e: React.MouseEvent<SVGElement | HTMLButtonElement, MouseEvent>) => {
            e.stopPropagation()
            copy()
        }

        // convert tailwind size to pixels (2=8px, 3=12px, 4=16px, 5=20px, 6=24px, 8=32px)
        const sizeMap: Record<string, number> = {
            '2': 8,
            '3': 12,
            '4': 16,
            '5': 20,
            '6': 24,
            '8': 32,
        }

        const iconSizePx = sizeMap[iconSize] || 24

        if (type === 'button') {
            return (
                <Button
                    size={buttonSize}
                    className={className}
                    onClick={handleCopy}
                    data-copy-control="true"
                    icon={copied ? 'check' : 'copy'}
                    variant="secondary"
                >
                    {label === undefined ? (
                        <p className="text-body-s">{t('copyToClipboard.copyCode')}</p>
                    ) : copied ? (
                        t('copyField.copied')
                    ) : (
                        label
                    )}
                </Button>
            )
        }

        if (!interactive) {
            return (
                <span className={twMerge('inline-flex items-center justify-center', className)} aria-hidden>
                    <Icon name={copied ? 'check' : 'copy'} size={iconSizePx} fill={fill ? fill : 'white'} />
                </span>
            )
        }

        return (
            // real button semantics for the inline glyph: keyboard focusable,
            // pressed feedback, and a pseudo-element hit area >=44px (touch law)
            // while the visual footprint stays the glyph size.
            <button
                type="button"
                aria-label={t('copyField.copy')}
                onClick={handleCopy}
                // read by the Peanut helper's checkpoint (copy taps on transfer details)
                data-copy-control="true"
                className={twMerge(
                    'relative inline-flex cursor-pointer items-center justify-center transition-opacity duration-instant after:absolute after:-inset-4 hover:opacity-80 focus-visible:outline-[3px] focus-visible:outline-action-focus active:opacity-60',
                    className
                )}
            >
                <Icon name={copied ? 'check' : 'copy'} size={iconSizePx} fill={fill ? fill : 'white'} />
            </button>
        )
    }
)

CopyToClipboard.displayName = 'CopyToClipboard'

export default CopyToClipboard
