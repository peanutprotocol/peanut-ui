import { twMerge } from '@/utils/tw'

/**
 * A placeholder block for content that is still loading. The caller sizes and
 * shapes it with className, to match the slot it stands in for, so the swap
 * does not jump (design.md, skeletons). The pulse is decorative, so it stops
 * for users who ask for reduced motion.
 */
export const Skeleton = ({ className }: { className?: string }) => (
    <div
        aria-hidden
        data-testid="skeleton"
        className={twMerge('animate-pulse rounded bg-background-skeleton motion-reduce:animate-none', className)}
    />
)
