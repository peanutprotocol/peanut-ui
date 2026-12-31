import { useRef } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { jumpIntoWrapped } from '@/features/wrapped/giftJump'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'

export function WrappedGiftLink() {
    const wrapped = useAppTranslations('wrapped')
    const { triggerHaptic } = useAppHaptic()
    const { push, prefetch } = useRouter()
    const picture = useRef<HTMLImageElement>(null)

    return (
        <Link
            href="/home/wrapped"
            prefetch={false}
            aria-label={wrapped('entry')}
            onClick={(event) => {
                triggerHaptic()
                // a new tab or window stays the browser's
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                event.preventDefault()
                prefetch('/home/wrapped')
                void jumpIntoWrapped(picture.current!, () => push('/home/wrapped'))
            }}
            className="relative flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-[3px] focus-visible:outline-action-focus"
        >
            <Image
                ref={picture}
                src="/wrapped/gift.webp"
                alt=""
                width={32}
                height={32}
                unoptimized
                priority
                data-wrapped-gift="home"
                className="-rotate-6"
            />
        </Link>
    )
}
