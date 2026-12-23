'use client'

import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Card from '@/components/Global/Card'
import { Icon } from '@/components/Global/Icons/Icon'
import { ProviderRow } from '@/components/Provider/ProviderRow'
import { CARD_ISSUER_NAME } from '@/constants/providers.consts'
import { toMarketingLocale } from '@/i18n/localeBridge'
import { cardTermsLinksFor } from '@/utils/card-terms.utils'
import { useKycControl } from '@/features/paperwork-verification/analytics'

/**
 * Pre-handoff consent card for Rain's hosted terms prompt (design.md § consent screens):
 * names the card provider (Rain / Third National) and links each legal document that
 * applies to the user's residence before the Continue button opens Rain's hosted page.
 */
export function CardTermsCard({ isUsResident }: { isUsResident: boolean }) {
    const { track } = useKycControl('provider-request', 'kyc_provider_request')
    const locale = useLocale()
    const tPolicies = useTranslations('profile.about.policies')
    const tTerms = useTranslations('card.terms')
    const links = useMemo(() => cardTermsLinksFor(toMarketingLocale(locale)), [locale])

    const documents = [
        {
            id: 'card_terms',
            href: isUsResident ? links.cardTermsUs : links.cardTermsInternational,
            label: tPolicies(isUsResident ? 'cardTermsUs' : 'cardTermsInternational'),
        },
        {
            id: 'esign',
            href: links.eSign,
            label: tPolicies('cardEsign'),
        },
        {
            id: 'issuer_privacy',
            href: links.issuerPrivacy,
            label: tTerms('issuerPrivacyPolicy', { issuer: CARD_ISSUER_NAME }),
        },
        ...(isUsResident
            ? [
                  {
                      id: 'account_opening_privacy',
                      href: links.accountOpeningPrivacy,
                      label: tPolicies('cardPrivacy'),
                  },
              ]
            : []),
    ]

    return (
        <Card position="solo" className="w-full px-4 py-0 text-left" data-testid="card-terms-card">
            <ProviderRow
                providerId="third-national"
                label="cardProvider"
                prospective
                onDocumentClick={(document) => track(`provider_${document}`, 'tap')}
                onOpenChange={(open) => track('provider_help', open ? 'open' : 'dismiss')}
            />
            <ul className="flex flex-col pb-2">
                {documents.map((doc) => (
                    <li key={doc.id}>
                        <a
                            href={doc.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => track(`terms_${doc.id}`, 'tap')}
                            className="inline-flex min-h-11 w-full items-center justify-between gap-2 rounded text-body-s text-foreground-primary underline focus-visible:outline-[3px] focus-visible:outline-action-focus"
                        >
                            <span>{doc.label}</span>
                            <Icon name="arrow-up-right" size={16} className="shrink-0 text-foreground-secondary" />
                        </a>
                    </li>
                ))}
            </ul>
        </Card>
    )
}
