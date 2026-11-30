'use client'

import Card from '@/components/Global/Card'
import { Section } from '@/components/0_Bruddle/Section'
import { Icon } from '@/components/Global/Icons/Icon'
import { Button } from '@/components/0_Bruddle/Button'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { BANK_ACCOUNT_HREF } from '@/utils/unlock-payments.utils'

/** Prompt to unlock fiat payments (bank deposits/withdraws + QR pay). */
export default function FiatLimitsLockedCard() {
    const t = useTranslations('limits.fiatLocked')
    const router = useRouter()

    return (
        <Section title={t('title')}>
            <Card position="solo" className="p-0">
                <div className="flex flex-col items-center justify-center gap-3 px-4 py-6">
                    <div className="flex size-10 items-center justify-center rounded-full bg-action-primary">
                        <Icon name="globe-lock" size={20} />
                    </div>
                    <div className="text-center">
                        <div className="font-bold">{t('locked')}</div>
                        <div className="mt-1 text-body-s text-foreground-secondary">{t('description')}</div>
                    </div>
                    <Button
                        variant="primary"
                        shadowSize="4"
                        size="medium"
                        onClick={() => router.push(BANK_ACCOUNT_HREF)}
                        className="mt-2"
                    >
                        {t('cta')}
                    </Button>
                </div>
            </Card>
        </Section>
    )
}
