'use client'

import * as React from 'react'
import * as SliderPrimitive from '@radix-ui/react-slider'
import { twMerge } from '@/utils/tw'

const SNAP_POINTS = [25, 100 / 3, 50, 100] // 100/3 = 33.333...% for equal 3-person splits
const SNAP_THRESHOLD = 5 // ±5% proximity to trigger snap
const STOP_THRESHOLD = 2 // caller-given stops can sit 5% apart, with values between them

export interface SliderProps extends React.ComponentProps<typeof SliderPrimitive.Root> {
    /**
     * Marked positions that replace the default snap points. The thumb snaps
     * to them and the arrow keys go from one to the next.
     */
    stops?: number[]
    /** The two ends of the track; "0%" and "120%" by default. */
    startLabel?: string
    endLabel?: string
    /** What the thumb says instead of its percentage. */
    valueLabel?: string
}

/**
 * A caller's label can be wide ("$1,234.56"). Centred under the thumb it would
 * leave the box at the ends of the track, so there it leans inwards.
 */
const labelShift = (position: number) => {
    const lean = Math.max(0, position - 0.9) - Math.max(0, 0.1 - position)
    return `${-50 - Math.max(-1, Math.min(1, lean * 10)) * 35}% 0`
}

function Slider({
    className,
    defaultValue = [100],
    value: controlledValue,
    onValueChange,
    // radix renders role="slider" on the Thumb, so the accessible name must land there
    'aria-label': ariaLabel,
    max = 120,
    stops,
    startLabel = '0%',
    endLabel = '120%',
    valueLabel,
    ...props
}: SliderProps) {
    const snapPoints = stops ?? SNAP_POINTS
    // Use internal state for the slider value to enable magnetic snapping.
    // Seed from the controlled value when given, so a controlled slider does
    // not first paint at defaultValue (100) and visibly jump after mount.
    const [internalValue, setInternalValue] = React.useState<number[]>(controlledValue ?? defaultValue)

    // Sync internal state when controlled value changes from external source.
    // The parent derives the controlled value from a cent-rounded amount, so a
    // percentage the user snapped to (e.g. 50%) comes back as 49.98% for pots
    // whose half lands on a sub-cent ($33.37 → $16.685 → floored to $16.68).
    // Don't let that sub-cent drift knock the thumb off a snap point it's
    // already resting on (the amount stays correct; only the label was wrong).
    React.useEffect(() => {
        if (controlledValue === undefined || controlledValue[0] === internalValue[0]) return
        const restingSnap = snapPoints.find((snapPoint) => Math.abs(internalValue[0] - snapPoint) < 0.5)
        if (restingSnap !== undefined && Math.abs(controlledValue[0] - restingSnap) < 0.5) return
        setInternalValue(controlledValue)
    }, [controlledValue])

    // Check if current value is at a snap point (exact match)
    const activeSnapPoint = React.useMemo(() => {
        return snapPoints.find((snapPoint) => Math.abs(internalValue[0] - snapPoint) < 0.5)
    }, [internalValue, snapPoints])

    // Soft snap to nearby snap points with ±5% threshold
    const handleValueChange = React.useCallback(
        (newValue: number[]) => {
            const rawValue = newValue[0]
            let finalValue = rawValue

            // Check if we're within snap threshold of any snap point
            const threshold = stops ? STOP_THRESHOLD : SNAP_THRESHOLD
            for (const snapPoint of snapPoints) {
                if (Math.abs(rawValue - snapPoint) <= threshold) {
                    finalValue = snapPoint
                    break
                }
            }

            const finalArray = [finalValue]

            // Only update if the value actually changed
            if (internalValue[0] !== finalValue) {
                setInternalValue(finalArray)
                onValueChange?.(finalArray)
            }
        },
        [onValueChange, internalValue, snapPoints, stops]
    )

    // One step of an arrow key would land inside the snap range of the stop it
    // left and go nowhere, so with stops the arrows go from stop to stop.
    const handleStopKeys = (event: React.KeyboardEvent) => {
        if (!stops || props.disabled) return
        const now = internalValue[0]
        let next: number
        if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = stops.find((stop) => stop > now + 0.5) ?? max
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown')
            next = stops.filter((stop) => stop < now - 0.5).at(-1) ?? 0
        else return
        event.preventDefault()
        handleValueChange([next])
    }

    return (
        <div className="w-full">
            <div className="mb-2 flex w-full items-center justify-between text-body-s text-foreground-primary">
                <p>{startLabel}</p>
                <p>{endLabel}</p>
            </div>
            <SliderPrimitive.Root
                data-slot="slider"
                value={internalValue}
                onValueChange={handleValueChange}
                min={0}
                max={max}
                step={1}
                onKeyDown={handleStopKeys}
                className={twMerge(
                    'relative flex w-full touch-none items-center select-none data-[disabled]:opacity-50',
                    className
                )}
                {...props}
            >
                <SliderPrimitive.Track
                    data-slot="slider-track"
                    className="relative h-1.5 w-full overflow-visible rounded-full bg-border-disabled"
                >
                    <SliderPrimitive.Range
                        data-slot="slider-range"
                        className="absolute h-full rounded-full bg-action-primary transition-all duration-fast ease-out"
                    />
                    {/* the snap tick of the thumb, shown at every stop */}
                    {stops?.map((stop) => (
                        <span
                            key={stop}
                            data-slot="slider-stop"
                            aria-hidden
                            style={{ left: `${(stop / max) * 100}%` }}
                            className={twMerge(
                                'absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-border-disabled',
                                stop <= internalValue[0] && 'bg-action-primary'
                            )}
                        />
                    ))}
                </SliderPrimitive.Track>

                <SliderPrimitive.Thumb
                    data-slot="slider-thumb"
                    aria-label={ariaLabel}
                    aria-valuetext={valueLabel}
                    className={twMerge(
                        // after: pseudo-element extends the 16px thumb to a 44px hit area
                        // outline-none poisons --tw-outline-style, so the ring needs an
                        // explicit focus-visible:outline-solid to paint (globals.css convention)
                        'relative isolate block size-4 cursor-pointer rounded-full transition-all duration-fast ease-out outline-none after:absolute after:-inset-3.5 focus-visible:outline-[3px] focus-visible:outline-action-focus focus-visible:outline-solid disabled:pointer-events-none disabled:opacity-50'
                    )}
                >
                    {/* Vertical snap tick - only visible when at a snap point */}
                    {activeSnapPoint !== undefined && (
                        <div className="pointer-events-none absolute top-1/2 left-1/2 z-0 h-6 w-1 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-action-primary transition-all duration-fast" />
                    )}

                    {/* White circle with border on top of the tick */}
                    <div className="shadow-2 absolute inset-0 z-10 rounded-full border border-border-default bg-background-default" />

                    {/* Current value label */}
                    <div
                        className="absolute top-full left-1/2 z-20 mt-2 -translate-x-1/2 text-label-l whitespace-nowrap text-foreground-primary"
                        style={valueLabel === undefined ? undefined : { translate: labelShift(internalValue[0] / max) }}
                    >
                        {valueLabel ?? (
                            <>
                                {internalValue[0] % 1 === 0 ? internalValue[0].toFixed(0) : internalValue[0].toFixed(2)}
                                %
                            </>
                        )}
                    </div>
                </SliderPrimitive.Thumb>
            </SliderPrimitive.Root>
        </div>
    )
}

export { Slider }
