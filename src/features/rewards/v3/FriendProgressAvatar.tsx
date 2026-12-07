import { UserAvatar } from '@/components/Avatar/UserAvatar'
import type { Person } from '@/lib/person/person.types'
import type { AvatarSize } from '@/components/Profile/avatar-size.consts'

interface FriendProgressAvatarProps {
    person: Person
    /** 0 to 1: how far the friend is toward their next step; 0 draws no ring */
    progress: number
    /** the friend's activity word while they are active (the green dot's name); null draws no dot */
    activeLabel: string | null
    /** s in a friend row, xl on the friend sheet; the ring and the dot scale with it */
    size?: AvatarSize
}

// the ring box is the avatar plus a gap of 1/8 of it on each side, so the 40-unit svg keeps its 2-unit stroke in
// scale; the dot sits on the circle's 45 degree point
const RING_CLASSES: Record<AvatarSize, string> = { s: '-inset-1 size-10', xl: '-inset-3 size-30' }
const DOT_CLASSES: Record<AvatarSize, string> = {
    s: '-right-0.5 -bottom-0.5 size-2.5 border',
    xl: 'right-0.5 bottom-0.5 size-6 border-2',
}

/**
 * an invited friend's avatar in a rewards row or on the friend sheet: a pink ring around it, from 12 o'clock, for the way to the
 * friend's next step, and a green dot while the friend is active (Konrad's approved review, TASK-25297).
 * the ring is a progress indicator like ProgressBar, not art; the avatar itself is the DS UserAvatar
 */
export function FriendProgressAvatar({ person, progress, activeLabel, size = 's' }: FriendProgressAvatarProps) {
    return (
        <span className="relative inline-flex shrink-0">
            <UserAvatar person={person} size={size} decorative />
            {progress > 0 && (
                <svg
                    aria-hidden
                    viewBox="0 0 40 40"
                    className={`pointer-events-none absolute -rotate-90 ${RING_CLASSES[size]}`}
                    data-testid="friend-progress-ring"
                >
                    <circle
                        cx="20"
                        cy="20"
                        r="19"
                        fill="none"
                        pathLength={1}
                        strokeDasharray={`${Math.min(progress, 1)} 1`}
                        strokeWidth={2}
                        strokeLinecap="round"
                        className="stroke-action-primary"
                    />
                </svg>
            )}
            {activeLabel && (
                <span
                    role="img"
                    aria-label={activeLabel}
                    className={`absolute rounded-full border-border-default bg-background-icon-bubble-green ${DOT_CLASSES[size]}`}
                />
            )}
        </span>
    )
}
