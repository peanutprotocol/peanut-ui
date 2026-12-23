import { Icon } from '@/components/Global/Icons/Icon'

interface RewardsInfoButtonProps {
    label: string
    onClick: () => void
    testId: string
}

export function RewardsInfoButton({ label, onClick, testId }: RewardsInfoButtonProps) {
    return (
        <button
            type="button"
            className="relative flex size-10 items-center justify-center after:absolute after:-inset-0.5"
            aria-label={label}
            aria-haspopup="dialog"
            data-testid={testId}
            onClick={onClick}
        >
            <Icon name="info" size={24} />
        </button>
    )
}
