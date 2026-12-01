'use client'

import { useTranslations } from 'next-intl'
import { LINK_BUTTON_CLASSES } from '@/components/0_Bruddle/LinkButton'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { Section } from '@/components/0_Bruddle/Section'
import DocsLink from '@/components/Global/DocsLink'
import NavHeader from '@/components/Global/NavHeader'
import { useAuth } from '@/context/authContext'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useSafeBack } from '@/hooks/useSafeBack'
import { PartnerRow } from './PartnerRow'
import { partnersForUser } from './partnersForUser'
import { PeanutRoleCard } from './PeanutRoleCard'

export const PARTNERS_HELP_HREF = '/en/help/who-handles-the-money'

/**
 * Who Peanut is and which licensed partners process the user's money, the ones that serve this
 * user first. Spec and sources: mono local/compliance-section/proposal.md (Hugo, 2026-12-01).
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
        <div className="flex min-h-[inherit] flex-col gap-6 pb-6">
            <NavHeader title={t('title')} onPrev={onBack} />
            <PeanutRoleCard />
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
            <div className="flex flex-col items-center gap-4">
                {/* DocsLink keeps the locale and the in-app browser; the chrome is LinkButton's */}
                <DocsLink href={PARTNERS_HELP_HREF} className={LINK_BUTTON_CLASSES}>
                    {t('helpLink')}
                </DocsLink>
                <DocsLink href="/terms" openInDrawer className={LINK_BUTTON_CLASSES}>
                    {t('termsLink')}
                </DocsLink>
            </div>
        </div>
    )
}
