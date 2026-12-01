'use client'

import { useTranslations } from 'next-intl'
import { LINK_BUTTON_CLASSES } from '@/components/0_Bruddle/LinkButton'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Section } from '@/components/0_Bruddle/Section'
import DocsLink from '@/components/Global/DocsLink'
import NavHeader from '@/components/Global/NavHeader'
import { useAuth } from '@/context/authContext'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useSafeBack } from '@/hooks/useSafeBack'
import { PartnerRow } from './PartnerRow'
import { partnersForUser } from './partnersForUser'
import { PeanutRoleAccordion } from './PeanutRoleAccordion'

export const PARTNERS_HELP_HREF = '/en/help/who-handles-the-money'

/**
 * Who reports the user's money, and to whom: a one-sentence answer, Peanut's role behind a toggle,
 * then the partners that serve this user first. Spec: mono local/compliance-section/design-spec.md.
 */
export const PartnersScreen = () => {
    const t = useTranslations('partners')
    const onBack = useSafeBack('/profile')
    const { user } = useAuth()
    const { capabilities } = useCapabilities()
    const { active, others } = partnersForUser({
        report: capabilities.features,
        routes: capabilities.routes,
        residenceIso2: user?.residence?.verified?.country,
    })

    return (
        <PageStack gap="6">
            <NavHeader title={t('title')} onPrev={onBack} />
            <div className="flex flex-col gap-3">
                <p className="text-body-m text-foreground-primary">{t('lead')}</p>
                <p className="text-body-s text-foreground-secondary">{t('onchain')}</p>
                <PeanutRoleAccordion />
            </div>
            {active.length > 0 && (
                <Section title={t('activeHeading')}>
                    <ListGroup>
                        {active.map((id) => (
                            <PartnerRow key={id} providerId={id} />
                        ))}
                    </ListGroup>
                </Section>
            )}
            <Section title={active.length > 0 ? t('othersHeading') : t('allHeading')}>
                <ListGroup>
                    {others.map((id) => (
                        <PartnerRow key={id} providerId={id} />
                    ))}
                </ListGroup>
            </Section>
            {/* DocsLink keeps the locale and the in-app browser; the chrome is LinkButton's */}
            <div className="flex justify-center">
                <DocsLink href={PARTNERS_HELP_HREF} className={LINK_BUTTON_CLASSES}>
                    {t('helpLink')}
                </DocsLink>
            </div>
        </PageStack>
    )
}
