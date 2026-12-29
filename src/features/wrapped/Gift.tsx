import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { useHoldToClaim } from '@/hooks/useHoldToClaim'
import { shootStarConfetti } from '@/utils/confetti'
import { cancelHaptic, heavyImpactHaptic } from '@/utils/haptics'
import { getShakeClass } from '@/utils/perk.utils'
import { Decal } from './Artwork'
import styles from './wrapped.module.css'

export function Gift({
    onOpen,
    heading,
    range,
    onPop,
}: {
    onOpen: () => void
    heading: string
    range: string
    onPop: () => void
}) {
    const t = useTranslations('wrapped')
    const [opened, setOpened] = useState(false)
    const pop = useCallback(() => {
        onPop()
        setOpened(true)
    }, [onPop])
    const { holdProgress, isShaking, shakeIntensity, buttonProps, cancelHold } = useHoldToClaim({
        onComplete: pop,
        disabled: opened,
        enableTapMode: true,
        decayRate: 85,
    })

    useEffect(() => {
        window.addEventListener('blur', cancelHold)
        document.addEventListener('visibilitychange', cancelHold)
        return () => {
            window.removeEventListener('blur', cancelHold)
            document.removeEventListener('visibilitychange', cancelHold)
            cancelHaptic()
        }
    }, [cancelHold])
    useEffect(() => {
        if (!opened) return
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        heavyImpactHaptic()
        if (!still) shootStarConfetti({ origin: { x: 0.5, y: 0.46 } })
        const timer = window.setTimeout(onOpen, still ? 0 : 510)
        return () => window.clearTimeout(timer)
    }, [opened, onOpen])

    const label = t('unwrap')
    const press = {
        ...buttonProps,
        onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
            if (!e.isPrimary || e.button !== 0) return
            // Blur the previous target before starting the new hold.
            e.currentTarget.focus({ preventScroll: true })
            buttonProps.onPointerDown()
        },
        // Safari on a Mac takes the focus back on mouse down, and the blur would end the hold.
        onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
        onBlur: cancelHold,
        onKeyDown: (e: React.KeyboardEvent) => {
            if (!e.repeat) buttonProps.onKeyDown(e)
            else if (e.key === ' ' || e.key === 'Enter') e.preventDefault()
        },
        onClick: (e: React.MouseEvent) => {
            // Voice control and screen readers can activate without a pointer.
            if (!e.detail) pop()
        },
    }
    return (
        <>
            <h1 className="-rotate-5 text-heading-xl">{heading}</h1>
            <button
                {...press}
                className={styles.gift}
                data-open={opened}
                data-rest={!isShaking}
                aria-label={label}
                tabIndex={-1}
            >
                <span className={styles.box + ' ' + getShakeClass(!opened && isShaking, shakeIntensity)}>
                    <Decal src="/wrapped/gift.webp" spot="story" />
                    {opened && <Decal src="/wrapped/gift.webp" />}
                    {!opened && <span className={styles.fragile}>{t('fragile')}</span>}
                </span>
            </button>
            <p>{range}</p>
            <Button {...press} size="large" disableHaptics className={press.className + ' px-2'}>
                {label}
                <span
                    aria-hidden
                    className="absolute inset-0 flex items-center justify-center bg-foreground-primary px-2 text-foreground-inverse"
                    style={{ clipPath: `inset(0 ${opened ? 0 : 100 - holdProgress}% 0 0)` }}
                >
                    {label}
                </span>
            </Button>
        </>
    )
}
