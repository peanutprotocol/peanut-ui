'use client'

import { Icon, type IconName } from '@/components/Global/Icons/Icon'
import PeanutMascot from '@/components/Global/PeanutMascot'
import type { MascotPose } from '@/components/Global/PeanutMascot/PeanutMascot.types'
import type { StaticImageData } from 'next/image'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import React from 'react'
import { twMerge } from '@/utils/tw'
import { CAROUSEL_CLOSE_BUTTON_POSITION, CAROUSEL_CLOSE_ICON_SIZE } from '@/constants/carousel.consts'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { Card } from '@/components/0_Bruddle/Card'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import { CONCEPT_ICONS, type Concept } from '@/components/0_Bruddle/conceptIcons'

interface CarouselCTAProps {
    icon?: IconName
    /** a product concept's CTA draws its CONCEPT_ICONS bubble in place of icon + iconContainerClassName */
    concept?: Concept
    title: string | React.ReactNode
    description: string | React.ReactNode
    /** optional 0-100 progress bar rendered below the description */
    progress?: number
    logo?: StaticImageData
    logoSize?: number
    mascotPose?: MascotPose
    /** omit for a slide that cannot be dismissed: no close button renders */
    onClose?: () => void
    onClick?: () => void | Promise<void>
    iconContainerClassName?: string
    secondaryIcon?: StaticImageData | string
    iconSize?: number
}

const CarouselCTA = ({
    title,
    description,
    progress,
    icon,
    concept,
    onClose,
    onClick,
    logo,
    mascotPose,
    iconContainerClassName,
    secondaryIcon,
    iconSize = 22,
    logoSize = 36,
}: CarouselCTAProps) => {
    const t = useTranslations('home.carousel')
    const { triggerHaptic } = useAppHaptic()

    const handleClose = (e: React.MouseEvent) => {
        e.stopPropagation()
        onClose?.()
    }

    const handleClick = async () => {
        try {
            triggerHaptic()
            if (onClick) {
                await onClick()
            }
        } catch (error) {
            console.error('Error handling CTA click:', error)
        }
    }

    // Get descriptive title for accessibility
    const getAriaLabel = () => {
        if (typeof title === 'string') {
            return t('closeTitled', { title })
        }
        // For React nodes (e.g., "Unlock QR code payments"), use icon as hint
        if (icon === 'shield') {
            return t('closeVerificationPrompt')
        }
        if (icon === 'bell') {
            return t('closeNotificationPrompt')
        }
        return t('closePrompt')
    }

    return (
        <Card
            onClick={handleClick}
            className="embla__slide relative flex flex-row items-center justify-around px-2 py-2 md:py-3"
        >
            {onClose && (
                <button
                    type="button"
                    aria-label={getAriaLabel()}
                    onClick={handleClose}
                    className={twMerge(
                        CAROUSEL_CLOSE_BUTTON_POSITION,
                        // 16px glyph keeps its spot; pseudo-element grows the hit area past 44px (touch law)
                        'z-10 cursor-pointer p-0 text-black transition-opacity duration-instant after:absolute after:-inset-4 focus-visible:outline-[3px] focus-visible:outline-action-focus active:opacity-60'
                    )}
                >
                    <Icon name="cancel" size={CAROUSEL_CLOSE_ICON_SIZE} />
                </button>
            )}

            {/* Icon container */}
            {concept ? (
                <IconBubble {...CONCEPT_ICONS[concept]} size="s" />
            ) : (
                <div
                    className={twMerge(
                        'relative flex size-8 items-center justify-center rounded-full',
                        logo || mascotPose ? 'bg-transparent' : 'bg-action-primary',
                        iconContainerClassName
                    )}
                >
                    {/* Artwork takes precedence over the fallback icon. */}
                    {!logo && !mascotPose && icon && <Icon name={icon} size={iconSize} />}
                    {mascotPose && (
                        <PeanutMascot
                            pose={mascotPose}
                            alt={typeof title === 'string' ? title : undefined}
                            className="size-full"
                        />
                    )}
                    {logo && (
                        <Image
                            src={logo}
                            alt={typeof title === 'string' ? title : 'logo'}
                            width={logoSize}
                            height={logoSize}
                        />
                    )}
                    {secondaryIcon && (
                        <Image
                            src={secondaryIcon}
                            alt="secondary icon"
                            height={64}
                            width={64}
                            quality={100}
                            className="absolute -right-1 bottom-0 z-50 size-4 rounded-full object-cover"
                        />
                    )}
                </div>
            )}

            {/* Content */}
            <div className="flex w-[80%] flex-col">
                {/* the close button sits over the top-right corner; a title long enough to reach it wraps first */}
                {typeof title === 'string' ? (
                    <p className={twMerge('font-medium', onClose && 'pr-6')}>{title}</p>
                ) : (
                    <div className={twMerge('font-medium', onClose && 'pr-6')}>{title}</div>
                )}
                <p className="text-body-xs text-foreground-secondary">{description}</p>
                {progress !== undefined && (
                    <div
                        role="progressbar"
                        aria-valuenow={Math.min(100, Math.max(0, Math.round(progress)))}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="mt-2"
                    >
                        <ProgressBar value={Math.min(100, Math.max(0, progress))} fillClassName="bg-action-primary" />
                    </div>
                )}
            </div>
        </Card>
    )
}

export default CarouselCTA
