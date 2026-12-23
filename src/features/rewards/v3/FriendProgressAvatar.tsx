import { UserAvatar } from '@/components/Avatar/UserAvatar'
import type { Person } from '@/lib/person/person.types'

interface FriendProgressAvatarProps {
    person: Person
    /** how far the friend is toward their next step, in tenths from GET /rewards (0 to 0.9); 0 draws no ring */
    progress: number
}

// the ring has its own box: the wrapper pads the avatar by 1/8 of its size, so the ring is part of the layout and
// no ancestor can clip it (a negative inset was cut off at the top of the sheet). in the 40-unit svg the stroke
// (r 19, width 2) leaves a gap of 1/16 of the avatar to the art.
export function FriendProgressAvatar({ person, progress }: FriendProgressAvatarProps) {
    return (
        <span className="relative inline-flex shrink-0 p-1" data-testid="friend-progress-avatar">
            <UserAvatar person={person} size="s" decorative />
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
        </span>
    )
}
