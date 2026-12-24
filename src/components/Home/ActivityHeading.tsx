import { useTranslations } from 'next-intl'
import Link from 'next/link'
import Image from 'next/image'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { Icon } from '@/components/Global/Icons/Icon'

export function ActivityHeading({ showWrapped }: { showWrapped: boolean }) {
    const t = useTranslations('home.history')
    const wrapped = useTranslations('wrapped')
    const { triggerHaptic } = useAppHaptic()
    return (
        <div className="relative flex items-center gap-1">
            <Link
                href="/history"
                className="flex min-h-11 items-center after:absolute after:inset-0"
                onClick={() => triggerHaptic()}
            >
                <h2 className="text-heading-card text-foreground-primary">{t('activity')}</h2>
                <span className="absolute right-0 flex size-10 items-center justify-center">
                    <Icon name="chevron-right" size={20} className="text-foreground-primary" />
                </span>
            </Link>
            {showWrapped && (
                <Link
                    href="/home/wrapped"
                    prefetch={false}
                    aria-label={wrapped('entry')}
                    onClick={() => triggerHaptic()}
                    className="relative flex size-11 shrink-0 items-center justify-center"
                >
                    <Image
                        src="/wrapped/gift.webp"
                        alt=""
                        width={32}
                        height={32}
                        unoptimized
                        className="-rotate-6 motion-safe:animate-[perkShakeWeak_850ms_ease-in-out_600ms_1]"
                    />
                </Link>
            )}
        </div>
    )
}
