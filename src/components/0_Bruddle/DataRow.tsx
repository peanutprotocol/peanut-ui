import { useId, useRef } from 'react'
import { twMerge } from '@/utils/tw'
import CopyToClipboard, { type CopyToClipboardRef } from '@/components/Global/CopyToClipboard'
import { Icon } from '@/components/Global/Icons/Icon'
import Loading from '@/components/Global/Loading'
import { Tooltip } from '@/components/Tooltip'

interface DataRowProps {
    label: React.ReactNode
    value: React.ReactNode
    moreInfoText?: string
    moreInfoTestId?: string
    loading?: boolean
    allowCopy?: boolean
    copyValue?: string
    /** Runs after the value reached the clipboard. */
    onCopy?: () => void
    onClick?: () => void
    trailing?: React.ReactNode
    /** A long label (the Profile details rows) wraps instead of pushing the value out. */
    wrapLabel?: boolean
    /** The whole row copies on tap, not only its icon. For a screen whose job is to copy these values. */
    copyOnRowTap?: boolean
    /** A copyable value the reader must see whole (a Pix key, a Pix transaction ID) wraps; the
     *  receipt card otherwise cuts a copyable value to one line. With `wrapLabel` both sides wrap: the value
     *  first, down to its widest part (a pill), then the label. */
    wrapValue?: boolean
    /** A sentence value (a card decline reason) sits under the label, full width and left-aligned, instead of a narrow right column. */
    stacked?: boolean
    /** Optional class applied to the value text (e.g. font-mono for crypto addresses). */
    valueClassName?: string
}

/**
 * Label + value row (DS 09, TX Details board 17490:115877): label left in
 * foreground-secondary, value right-aligned in bold. Rows carry no border
 * logic — the parent card owns the dashed dividers via
 * `divide-y divide-dashed divide-border-default`, so a row never needs to
 * know whether it is last. Was TransactionDetails/ReceiptRow; promoted here
 * so labeled-value rows outside receipts stop hand-rolling the shape.
 */
export const DataRow = ({
    label,
    value,
    moreInfoText,
    moreInfoTestId,
    loading,
    allowCopy,
    copyValue,
    onCopy,
    copyOnRowTap = false,
    onClick,
    trailing,
    wrapLabel = false,
    wrapValue = false,
    stacked = false,
    valueClassName,
}: DataRowProps) => {
    const tooltipId = useId()
    const copyRef = useRef<CopyToClipboardRef>(null)
    // never around another control on the row: a button inside a button is invalid
    const rowCopyable = Boolean(
        copyOnRowTap && allowCopy && typeof value === 'string' && !loading && !onClick && !moreInfoText && !trailing
    )
    const handleRowActivate = onClick ?? (rowCopyable ? () => copyRef.current?.copy() : undefined)
    return (
        <div
            className={twMerge(
                'ds-data-row flex w-full items-center justify-between gap-3 py-3',
                stacked && 'flex-col items-start gap-1',
                handleRowActivate &&
                    'cursor-pointer transition-colors duration-instant focus-visible:outline-[3px] focus-visible:outline-action-focus active:bg-background-disabled'
            )}
            onClick={handleRowActivate}
            role={handleRowActivate ? 'button' : undefined}
            tabIndex={handleRowActivate ? 0 : undefined}
            onKeyDown={
                handleRowActivate
                    ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              handleRowActivate()
                          }
                      }
                    : undefined
            }
            translate="no"
        >
            <div
                className={twMerge(
                    'relative flex shrink-0 items-center',
                    wrapLabel && (wrapValue ? 'min-w-0 shrink' : 'min-w-0 flex-1 shrink')
                )}
            >
                <span className="ds-data-row-label text-body-s text-foreground-secondary">{label}</span>
                {moreInfoText && (
                    <div className="relative z-20 flex items-center justify-center px-2 print:hidden">
                        <Tooltip content={moreInfoText} position="right" triggerTestId={moreInfoTestId} id={tooltipId}>
                            {/* 16px icon stays visually compact; pseudo-element expands the hit area to 44x44px. */}
                            <button
                                type="button"
                                aria-label={typeof label === 'string' ? label : undefined}
                                aria-describedby={tooltipId}
                                className="relative inline-flex items-center justify-center rounded-sm after:absolute after:-inset-3.5 focus-visible:outline-[3px] focus-visible:outline-action-focus"
                            >
                                <Icon name="info" size={16} />
                            </button>
                        </Tooltip>
                    </div>
                )}
            </div>
            {loading ? (
                <Loading />
            ) : (
                <div
                    className={twMerge(
                        'ds-data-row-value flex min-w-0 items-center justify-end gap-2 text-right text-label-l text-foreground-primary',
                        wrapLabel && (wrapValue ? 'min-w-min flex-1' : 'shrink-0'),
                        stacked && 'w-full justify-start text-left'
                    )}
                >
                    {/* min-w-0 + break-words: a single unbreakable token (wallet
                    address, tx hash) must wrap inside the card, not stretch
                    the row and escape the layout. */}
                    <span
                        className={twMerge(
                            'min-w-0 break-words',
                            allowCopy && typeof value === 'string' && !wrapValue && 'ds-data-row-copyable-value',
                            valueClassName
                        )}
                    >
                        {value}
                    </span>
                    {allowCopy && typeof value === 'string' && (
                        <CopyToClipboard
                            ref={copyRef}
                            textToCopy={copyValue ?? value}
                            onCopy={onCopy}
                            interactive={!rowCopyable}
                            fill="black"
                            iconSize="4"
                            className="shrink-0 print:hidden"
                        />
                    )}
                    {trailing}
                </div>
            )}
        </div>
    )
}
