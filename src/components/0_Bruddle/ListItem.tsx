'use client'

import { twMerge } from '@/utils/tw'
import Card from '../Global/Card'
import { type CardPosition } from '../Global/Card/card.utils'
import { Icon } from '../Global/Icons/Icon'
import { useAppHaptic } from '@/hooks/useAppHaptic'

interface ListItemProps {
    title: React.ReactNode
    /**
     * one line with an ellipsis, for a string title that is data (a name, an
     * address, a bank name, a token symbol). Copy leaves it off and wraps.
     */
    truncate?: boolean
    body?: React.ReactNode
    /** allow a string body to wrap instead of using the default one-line ellipsis */
    bodyWrap?: boolean
    /** leading slot: IconBubble, Icon, avatar, flag… (board leading content) */
    leading?: React.ReactNode
    /** trailing slot: value, toggle, badge… renders before the chevron */
    trailing?: React.ReactNode
    /**
     * the trailing slot takes the width that remains and may wrap, while the
     * title column keeps its width. For a short fixed title next to longer data
     */
    trailingWraps?: boolean
    /** trailing chevron for rows that navigate */
    chevron?: boolean
    position?: CardPosition
    disabled?: boolean
    onClick?: () => void
    className?: string
    'data-testid'?: string
    'aria-label'?: string
    /** the row picked in a list of choices */
    'aria-current'?: React.AriaAttributes['aria-current']
}

/**
 * Row component from the figma list-item board (17802:61530).
 * Anatomy: leading slot + title (16/20 semibold) + body (14/20 secondary),
 * trailing slot / chevron. Grouping via position (solo/top/middle/bottom),
 * pressed = disabled-background fill, disabled (board 17785:14606) =
 * background/disabled fill + secondary title, the default border stays (hugo,
 * 2026-09-24: a grey border read as a broken row next to its group), content at full
 * opacity so badges and checkmarks keep their contrast. Rows compute to
 * >=48px (32px leading slot + p-4) — over the 44px touch-target floor.
 */
export const ListItem = ({
    title,
    truncate = false,
    body,
    bodyWrap = false,
    leading,
    trailing,
    trailingWraps = false,
    chevron,
    position = 'solo',
    disabled,
    onClick,
    className,
    'data-testid': dataTestId,
    'aria-label': ariaLabel,
    'aria-current': ariaCurrent,
}: ListItemProps) => {
    const { triggerHaptic } = useAppHaptic()
    const titleColor = disabled ? 'text-foreground-secondary' : 'text-foreground-primary'
    // every row click gets haptic feedback (both pointer and keyboard paths)
    const handleClick = onClick
        ? () => {
              triggerHaptic()
              onClick()
          }
        : undefined
    return (
        <Card
            position={position}
            onClick={disabled ? undefined : handleClick}
            role={onClick ? 'button' : undefined}
            tabIndex={onClick && !disabled ? 0 : undefined}
            aria-disabled={disabled || undefined}
            aria-label={ariaLabel}
            aria-current={ariaCurrent}
            data-testid={dataTestId}
            className={twMerge(
                'flex items-center justify-between gap-3 p-4',
                onClick &&
                    !disabled &&
                    'cursor-pointer transition-colors duration-instant focus-visible:outline-[3px] focus-visible:outline-action-focus active:bg-background-disabled',
                disabled && 'bg-background-disabled',
                className
            )}
        >
            <div className={twMerge('flex min-w-0 items-center gap-3', trailingWraps && 'shrink-0')}>
                {/* the slot keeps its size whatever the leading is: a long title
                    once shrank a Pix logo (an img with max-width 100% has no
                    min width), so that row's icon and text sat left of the others */}
                {leading && <div className="flex shrink-0">{leading}</div>}
                {/* copy wraps, never ellipsizes: a cut title hid the row's meaning at
                    375px ("Withdraw to your own accou…", QA 2026-09-24). A word too long for
                    the line hyphenates in the page language instead of breaking bare
                    ("Transferênc / ia", blind QA release 171). Data titles
                    opt into one line with `truncate`, so a long address cannot
                    stack three lines. Custom nodes get a div, since a div inside a
                    span is invalid html */}
                <div className="flex min-w-0 flex-col gap-0.5">
                    {typeof title === 'string' ? (
                        <span
                            className={twMerge(
                                'text-body-m-semibold',
                                truncate ? 'truncate' : 'break-words hyphens-auto',
                                titleColor
                            )}
                        >
                            {title}
                        </span>
                    ) : (
                        <div className={twMerge('min-w-0 text-body-m-semibold', titleColor)}>{title}</div>
                    )}
                    {body &&
                        (typeof body === 'string' ? (
                            <span
                                className={twMerge(
                                    'text-body-s text-foreground-secondary',
                                    bodyWrap ? 'break-words whitespace-normal' : 'truncate'
                                )}
                            >
                                {body}
                            </span>
                        ) : (
                            <div className="min-w-0 text-body-s text-foreground-secondary">{body}</div>
                        ))}
                </div>
            </div>
            {(trailing || chevron) && (
                <div className={twMerge('flex shrink-0 items-center gap-2', trailingWraps && 'min-w-0 shrink')}>
                    {trailing}
                    {chevron && <Icon name="chevron-right" size={20} className={titleColor} />}
                </div>
            )}
        </Card>
    )
}
