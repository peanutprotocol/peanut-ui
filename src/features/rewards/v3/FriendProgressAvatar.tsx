import { UserAvatar } from '@/components/Avatar/UserAvatar'
import type { Person } from '@/lib/person/person.types'
import type { AvatarSize } from '@/components/Profile/avatar-size.consts'

interface FriendProgressAvatarProps {
    person: Person
    /** how far the friend is toward their next step, in tenths from GET /rewards (0 to 0.9); 0 draws no ring */
    progress: number
    /** the friend's activity word while they are active (the green dot's name); null draws no dot */
    activeLabel: string | null
    /** s in a friend row, xl on the friend sheet; the ring and the dot scale with it */
    size?: AvatarSize
}

// the ring has its own box: the wrapper pads the avatar by 1/8 of its size, so the ring is part of the layout and
// no ancestor can clip it (a negative inset was cut off at the top of the sheet). in the 40-unit svg the stroke
// (r 19, width 2) leaves a gap of 1/16 of the avatar to the art. the dot's centre is on the ring's 45 degree
// point or just outside it, so it never covers the art: 32px avatar, dot centre 21px from the middle (art 16);
// 96px avatar, 62px (art 48)
const BOX_CLASSES: Record<AvatarSize, string> = { s: 'p-1', xl: 'p-3' }
const DOT_CLASSES: Record<AvatarSize, string> = {
    s: 'right-0 bottom-0 size-2.5 border',
    xl: 'right-1 bottom-1 size-6 border-2',
}

/**
 * an invited friend's avatar in a rewards row or on the friend sheet: a pink ring around it, from 12 o'clock, for the way to the
 * friend's next step, and a green dot while the friend is active (Konrad's approved review, TASK-25297).
 * the ring is a progress indicator like ProgressBar, not art; the avatar itself is the DS UserAvatar
 */
export function FriendProgressAvatar({ person, progress, activeLabel, size = 's' }: FriendProgressAvatarProps) {
    return (
        <span className={`relative inline-flex shrink-0 ${BOX_CLASSES[size]}`} data-testid="friend-progress-avatar">
            <UserAvatar person={person} size={size} decorative />
            {progress > 0 && (
                <svg
                    aria-hidden
                    viewBox="0 0 40 40"
                    className="pointer-events-none absolute inset-0 size-full -rotate-90"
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
