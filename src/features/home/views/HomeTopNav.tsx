'use client'

import { SANTA_HAT } from '@/assets/mascot'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { NAV_CIRCLE_BUTTON_CLASSES } from '@/components/Global/NavHeader/navHeader.consts'
import { Icon } from '@/components/Global/Icons/Icon'
import InvitesIcon from '@/components/Home/InvitesIcon'
import { useChristmasThemeActive } from '@/features/seasonal/useChristmasThemeActive'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import Image from 'next/image'
import Link from 'next/link'

interface HomeTopNavProps {
    showRewards: boolean
    showWrapped?: boolean
}

export function HomeTopNav({ showRewards, showWrapped }: HomeTopNavProps) {
    const t = useAppTranslations('home')
    const wrapped = useTranslations('wrapped')
    const { triggerHaptic } = useAppHaptic()
    // the navidad season's hat replaces the star only inside its window (christmas.ts, the signup cutoff);
    // outside it, and on the server render, the chip keeps the star
    const navidad = useChristmasThemeActive()

    return (
        <div className="flex items-center justify-between">
            {/* link-mode Button — ONE anchor, no nested interactive (the test
                asserts this). 40px circle like NavHeader's back button. */}
            <Button
                variant="ghost"
                href="/settings"
                className={NAV_CIRCLE_BUTTON_CLASSES}
                aria-label={t('openProfile')}
            >
                <Icon name="menu" size={20} />
            </Button>
            {showWrapped && (
                <Link
                    href="/home/wrapped"
                    prefetch={false}
                    onClick={() => triggerHaptic()}
                    className="flex min-h-11 items-center gap-1 text-button-m"
                >
                    <Image src="/wrapped/gift.webp" alt="" width={28} height={28} className="-rotate-6" />
                    {wrapped('entry')}
                </Link>
            )}
            {showRewards && (
                <Link
                    // the chip says rewards and opens rewards, so users see the program is still on (TASK-25833)
                    href="/rewards"
                    onClick={() => triggerHaptic()}
                    // 20px visual — extend the pressable area to 44px (touch-target law)
                    className="relative flex items-center gap-1 after:absolute after:-inset-3"
                >
                    {navidad ? (
                        <Image
                            src={SANTA_HAT}
                            alt=""
                            className="size-5 object-contain"
                            data-testid="home-rewards-hat"
                        />
                    ) : (
                        <InvitesIcon />
                    )}
                    <span className="text-button-m whitespace-nowrap text-foreground-primary">{t('rewards')}</span>
                    <Icon name="chevron-right" size={20} className="text-foreground-primary" />
                </Link>
            )}
        </div>
    )
}
