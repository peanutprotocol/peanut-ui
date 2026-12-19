'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Icon } from '@/components/Global/Icons/Icon'
import { SUPPORT_EMAIL } from '@/constants/crisp'
import type { useLegacyValidatorUpgrade } from '@/hooks/wallet/useLegacyValidatorUpgrade'

export default function LegacyValidatorUpgradeModal({ status, update }: ReturnType<typeof useLegacyValidatorUpgrade>) {
    const t = useTranslations('global.walletSecurity')
    const common = useTranslations('common')
    const updating = status === 'updating'
    const error = status === 'error'

    return (
        <main className="flex h-dvh flex-col overflow-y-auto bg-background-page pt-safe-top pb-safe-bottom">
            <div className="m-auto flex w-full max-w-md flex-col items-center gap-6 p-6">
                <Icon name="shield" size={48} />
                <TitleBlock align="center" size="m" title={<h1>{t('title')}</h1>} description={t('body')} />
                {error && (
                    <p role="alert" className="text-error text-center text-body-s">
                        {t('error')}
                    </p>
                )}
                <Button size="large" className="w-full" disabled={updating} loading={updating} onClick={update}>
                    {updating ? t('updating') : error ? common('retry') : t('update')}
                </Button>
                {error && <LinkButton href={`mailto:${SUPPORT_EMAIL}`}>{common('contactSupport')}</LinkButton>}
            </div>
        </main>
    )
}
