'use client'

import { useTranslations } from 'next-intl'
import { SetupSupportInlineLink } from '@/components/Setup/SetupSupportInlineLink'
import { useSetupSupportClick } from '@/components/Setup/useSetupSupportClick'

/** "Still stuck? Contact support" under the buttons of a failure screen; opens in-app SupportDrawer when mounted. */
export function PasskeySupportLine({ onSupport }: { onSupport: () => void }) {
    const t = useTranslations('setupRedesign.common')
    const supportLink = useSetupSupportClick({ key: 'setupPasskey' }, onSupport)
    return (
        <span>
            {t.rich('support', {
                link: (chunks) => <SetupSupportInlineLink supportLink={supportLink}>{chunks}</SetupSupportInlineLink>,
            })}
        </span>
    )
}
