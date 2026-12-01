'use client'

import { useTranslations } from 'next-intl'
import { BulletList } from '@/components/0_Bruddle/BulletList'
import Card from '@/components/Global/Card'

/** Who Peanut is: self-custodial software, not a financial institution. It leads the partners screen. */
export const PeanutRoleCard = () => {
    const t = useTranslations('partners.peanut')

    return (
        <Card position="solo" className="flex flex-col gap-3 p-4">
            <h2 className="text-heading-card text-foreground-primary">{t('heading')}</h2>
            <BulletList items={[t('selfCustody'), t('noLicense'), t('partners')]} />
        </Card>
    )
}
