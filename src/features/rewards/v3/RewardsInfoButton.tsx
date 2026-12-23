import { Button } from '@/components/0_Bruddle/Button'
import { NAV_CIRCLE_BUTTON_CLASSES } from '@/components/Global/NavHeader/navHeader.consts'
import { Icon } from '@/components/Global/Icons/Icon'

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
