'use client'

import React, { useState, useRef, useEffect } from 'react'
import ReactDOM from 'react-dom'
import { twMerge } from '@/utils/tw'
import { TooltipContent, type TooltipPosition } from './TooltipContent'

interface TooltipProps {
    content: string | React.ReactNode
    children: React.ReactNode
    position?: TooltipPosition
    className?: string
    triggerTestId?: string
    contentClassName?: string
    disabled?: boolean
    id?: string
}

export const Tooltip = ({
    content,
    children,
    triggerTestId,
    position = 'top',
    className = '',
    contentClassName = '',
    disabled = false,
    id,
}: TooltipProps) => {
    const [visible, setVisible] = useState(false)
    const [coords, setCoords] = useState({ top: 0, left: 0, width: 0, height: 0 })
    const triggerRef = useRef<HTMLDivElement>(null)
    // set between a press and its click: focus from a tap or click must not open
    // the tooltip, or the click that follows closes it again
    const pressingRef = useRef(false)
    const [isMounted, setIsMounted] = useState(false)
    const [dynamicPosition, setDynamicPosition] = useState(position)

    const updateTooltipPosition = () => {
        if (triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect()
            setCoords({
                top: rect.top,
                left: rect.left,
                width: rect.width,
                height: rect.height,
            })
        }
    }

    useEffect(() => {
        setIsMounted(true)
    }, [])

    // a tap elsewhere closes it: on touch a plain trigger is never focused, so no blur comes
    useEffect(() => {
        if (!visible) return
        const closeOnPressOutside = (event: PointerEvent) => {
            if (!triggerRef.current?.contains(event.target as Node)) setVisible(false)
        }
        // capture: a trigger that stops propagation must still close this one
        document.addEventListener('pointerdown', closeOnPressOutside, true)
        return () => document.removeEventListener('pointerdown', closeOnPressOutside, true)
    }, [visible])

    useEffect(() => {
        if (visible) {
            setDynamicPosition(position)
            window.addEventListener('resize', updateTooltipPosition)
            window.addEventListener('scroll', updateTooltipPosition, true)
        } else {
            window.removeEventListener('resize', updateTooltipPosition)
            window.removeEventListener('scroll', updateTooltipPosition, true)
        }
        return () => {
            window.removeEventListener('resize', updateTooltipPosition)
            window.removeEventListener('scroll', updateTooltipPosition, true)
        }
    }, [visible, position])

    const showTooltip = () => {
        if (!disabled) {
            setVisible(true)
            // We need to delay the position update slightly to ensure the trigger ref is in its final place.
            setTimeout(updateTooltipPosition, 0)
        }
    }

    const hideTooltip = () => setVisible(false)

    return (
        <>
            <div
                data-testid={triggerTestId}
                ref={triggerRef}
                className={twMerge('inline-block cursor-pointer', className)}
                // hover only for a mouse: a tap's compatibility mouseenter opened the
                // tooltip and its click closed it again (TASK-23929); a tap toggles below
                onPointerEnter={(e) => e.pointerType === 'mouse' && showTooltip()}
                onPointerLeave={(e) => e.pointerType === 'mouse' && hideTooltip()}
                onPointerDown={() => {
                    pressingRef.current = true
                }}
                onPointerCancel={() => {
                    pressingRef.current = false
                }}
                // keyboard focus only; a press toggles through the click
                onFocus={() => !pressingRef.current && showTooltip()}
                onBlur={hideTooltip}
                onKeyDown={(event) => {
                    if (event.key === 'Escape') hideTooltip()
                }}
                onClick={(e) => {
                    e.stopPropagation()
                    pressingRef.current = false
                    if (visible) {
                        hideTooltip()
                    } else {
                        showTooltip()
                    }
                }}
            >
                {children}
            </div>
            {isMounted &&
                visible &&
                ReactDOM.createPortal(
                    <TooltipContent
                        id={id}
                        content={content}
                        position={dynamicPosition}
                        coords={coords}
                        contentClassName={contentClassName}
                        updatePosition={setDynamicPosition}
                        initialPosition={position}
                    />,
                    document.body
                )}
        </>
    )
}
