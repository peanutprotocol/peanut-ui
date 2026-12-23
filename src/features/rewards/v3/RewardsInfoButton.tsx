import { Button } from '@/components/0_Bruddle/Button'
import { NAV_CIRCLE_BUTTON_CLASSES } from '@/components/Global/NavHeader/navHeader.consts'
import { Icon } from '@/components/Global/Icons/Icon'

// Keep Recompensas on one line at 320px. At larger font scales the title gets its own row below the controls.
export const REWARDS_NAV_TITLE_CLASSES =
    '@max-[19rem]:text-heading-xs @max-[19rem]:py-2 @max-[17rem]:col-start-1 @max-[17rem]:col-end-4 @max-[17rem]:row-start-2'

interface RewardsInfoButtonProps {
    label: string
    onClick: () => void
    testId: string
}

export function RewardsInfoButton({ label, onClick, testId }: RewardsInfoButtonProps) {
    return (
        <Button
            type="button"
            variant="ghost"
            className={NAV_CIRCLE_BUTTON_CLASSES}
            aria-label={label}
            aria-haspopup="dialog"
            data-testid={testId}
            onClick={onClick}
        >
            <Icon name="info" size={20} />
        </Button>
    )
}
