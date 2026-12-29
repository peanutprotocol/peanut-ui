import { useTranslations } from 'next-intl'
import { Icon } from '@/components/Global/Icons/Icon'

/** The info icon beside a DataRow label; its tooltip text describes it (aria-describedby). */
export function DataRowInfoButton({ tooltipId }: { tooltipId: string }) {
    const t = useTranslations('common')
    return (
        // 16px icon stays visually compact; pseudo-element expands the hit area to 44x44px.
        <button
            type="button"
            aria-label={t('moreInfo')}
            aria-describedby={tooltipId}
            className="relative inline-flex items-center justify-center rounded-sm after:absolute after:-inset-3.5 focus-visible:outline-[3px] focus-visible:outline-action-focus"
        >
            <Icon name="info" size={16} />
        </button>
    )
}
