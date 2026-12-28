import { Icon } from '@/components/Global/Icons/Icon'
import { CAROUSEL_CLOSE_BUTTON_POSITION, CAROUSEL_CLOSE_ICON_SIZE } from '@/constants/carousel.consts'
import { twMerge } from '@/utils/tw'

export function CarouselDismissButton({
    label,
    onClick,
}: {
    label: string
    onClick: React.MouseEventHandler<HTMLButtonElement>
}) {
    return (
        <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className={twMerge(
                CAROUSEL_CLOSE_BUTTON_POSITION,
                // 16px glyph keeps its spot; pseudo-element grows the hit area past 44px (touch law)
                'z-10 cursor-pointer p-0 text-black transition-opacity duration-instant after:absolute after:-inset-4 focus-visible:outline-[3px] focus-visible:outline-action-focus active:opacity-60'
            )}
        >
            <Icon name="cancel" size={CAROUSEL_CLOSE_ICON_SIZE} />
        </button>
    )
}
