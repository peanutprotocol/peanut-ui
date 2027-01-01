import STAR_STRAIGHT_ICON from '@/assets/icons/starStraight.svg'
import Image from 'next/image'
import { twMerge } from '@/utils/tw'

const InvitesIcon = ({
    animate = true,
    className,
    priority,
}: {
    animate?: boolean
    className?: HTMLImageElement['className']
    priority?: boolean
}) => {
    return (
        <Image
            className={twMerge(animate && 'motion-safe:animate-star-pulsate-wiggle', className)}
            src={STAR_STRAIGHT_ICON}
            alt="star"
            width={20}
            height={20}
            priority={priority}
        />
    )
}

export default InvitesIcon
