import Image from 'next/image'
import Link from 'next/link'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'

export function WrappedGiftLink() {
    const wrapped = useAppTranslations('wrapped')
    const { triggerHaptic } = useAppHaptic()
    return (
        <Link
            href="/home/wrapped"
            prefetch={false}
            aria-label={wrapped('entry')}
            onClick={() => triggerHaptic()}
            className="relative flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-[3px] focus-visible:outline-action-focus"
        >
            <Image
                src="/wrapped/gift.webp"
                alt=""
                width={32}
                height={32}
                unoptimized
                priority
                className="-rotate-6 motion-safe:animate-[perkShakeWeak_850ms_ease-in-out_600ms_1]"
            />
        </Link>
    )
}
