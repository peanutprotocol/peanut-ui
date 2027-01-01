import { useEffect, useRef, type MutableRefObject } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/authContext'
import { giftFrames, INVITE_MS, labelFrames } from '@/features/wrapped/giftInvite'
import { useGiftNavigation } from '@/features/wrapped/giftJump'
import styles from '@/features/wrapped/giftJump.module.css'
import { useHomeCovered } from '@/features/wrapped/useHomeCovered'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { getUserPreferences } from '@/utils/general.utils'

/** Home comes to rest first. */
const DELAY = 900

/**
 * `invitedAt`: when this visit to Home started the invitation. Home owns it, because Activity draws a new link once its
 * history has loaded, and the gift then has to go on from where it was.
 */
export function WrappedGiftLink({ invitedAt }: { invitedAt: MutableRefObject<number | null> }) {
    const wrapped = useAppTranslations('wrapped')
    const { triggerHaptic } = useAppHaptic()
    const { push } = useRouter()
    const open = useGiftNavigation(() => {
        triggerHaptic()
        push('/home/wrapped')
    })
    const { user } = useAuth()
    const userId = user?.user.userId
    const gift = useRef<HTMLSpanElement>(null)
    const label = useRef<HTMLSpanElement>(null)
    const covered = useHomeCovered()
    const playing = useRef(false)

    useEffect(() => {
        if (!userId || playing.current || (covered && invitedAt.current === null)) return
        playing.current = true
        const now = performance.now()
        const still =
            getUserPreferences(userId)?.wrappedOpened ||
            typeof gift.current?.animate !== 'function' ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        invitedAt.current ??= still ? now - DELAY - INVITE_MS : now
        const elapsed = now - invitedAt.current
        if (still || elapsed >= DELAY + INVITE_MS) return
        const timing = { duration: INVITE_MS, delay: DELAY }
        for (const motion of [
            gift.current!.animate(giftFrames(), timing),
            label.current!.animate(labelFrames(), timing),
        ])
            motion.currentTime = elapsed
    }, [userId, covered, invitedAt])

    return (
        <Link
            href="/home/wrapped"
            prefetch={false}
            aria-label={wrapped('entry')}
            onClick={(event) => {
                if (event.defaultPrevented || event.button !== 0) return
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                event.preventDefault()
                if (!covered) open()
            }}
            className={`${styles.link} relative size-11 shrink-0 rounded-full focus-visible:outline-[3px] focus-visible:outline-action-focus`}
        >
            {/* Grown, the gift reaches over its neighbours. Only what the member sees of it takes their taps. */}
            <span
                ref={gift}
                className="pointer-events-none relative z-1 flex size-full origin-[6px_55%] items-center justify-center"
            >
                <Image
                    src="/wrapped/gift.webp"
                    alt=""
                    width={32}
                    height={32}
                    unoptimized
                    priority
                    data-wrapped-gift="home"
                    className="pointer-events-auto max-w-none -rotate-6"
                />
                <span
                    ref={label}
                    aria-hidden
                    className="pointer-events-auto absolute top-3.5 left-8.5 origin-left scale-0 -rotate-6 rounded-xs border border-border-default bg-background-default px-2 py-0.5 text-label-l whitespace-nowrap shadow-[3px_3px_0_var(--color-shadow-primary)]"
                >
                    {wrapped('fragile')}
                </span>
            </span>
        </Link>
    )
}
