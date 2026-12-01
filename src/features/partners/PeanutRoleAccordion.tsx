'use client'

import { useTranslations } from 'next-intl'
import { Accordion } from '@/components/0_Bruddle/Accordion'
import { BulletList } from '@/components/0_Bruddle/BulletList'

/** Peanut's role, closed by default under the lead: self-custody, no license, who reports. */
export const PeanutRoleAccordion = () => {
    const t = useTranslations('partners.role')

    return (
        <Accordion type="single" collapsible>
            <Accordion.Item value="peanut-role">
                <Accordion.Trigger title={t('title')} />
                <Accordion.Content>
                    <BulletList items={[t('selfCustody'), t('noLicense'), t('partners')]} />
                </Accordion.Content>
            </Accordion.Item>
        </Accordion>
    )
}
