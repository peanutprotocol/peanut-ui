'use client'

import { useTranslations } from 'next-intl'
import DocsLink from '@/components/Global/DocsLink'
import { PROVIDERS } from '@/constants/providers.consts'
import { useBridgeProviderId } from '@/hooks/useBridgeProviderId'
import type { DepositRail } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'

/** Section 8A of the terms; DocsLink retargets it at the reader's locale. */
const VIRTUAL_ACCOUNT_TERMS_HREF = '/en/terms#virtual-accounts'

const PROVIDER_TERMS = {
    open: 'claim.providerTerms',
    reopen: 'claim.providerTermsReopen',
    switchOn: 'paused.providerTerms',
} as const

/**
 * The terms the tap agrees to: the provider's own, named by their title. It sits under the button that opens the
 * account, so the shell reservation still clears the button.
 */
export function AccountTermsLine({
    rail,
    action = 'open',
}: {
    rail: DepositRail
    /** what the button does */
    action?: keyof typeof PROVIDER_TERMS
}) {
    const { t } = useDepositAccountCopy()
    const tProvider = useTranslations('provider')
    const bridgeProviderId = useBridgeProviderId()
    const provider = rail.provider === 'bridge' && bridgeProviderId ? PROVIDERS[bridgeProviderId] : undefined
    return (
        <p className="text-center text-body-xs text-foreground-secondary">
            {provider?.termsUrl && provider.termsName
                ? t.rich(PROVIDER_TERMS[action], {
                      termsName: tProvider(`termsName.${provider.termsName}`),
                      terms: (chunks) => (
                          <a
                              href={provider.termsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline underline-offset-2"
                          >
                              {chunks}
                          </a>
                      ),
                  })
                : t.rich('claim.termsAgreement', {
                      currency: rail.currency,
                      terms: (chunks) => (
                          <DocsLink href={VIRTUAL_ACCOUNT_TERMS_HREF} className="underline underline-offset-2">
                              {chunks}
                          </DocsLink>
                      ),
                  })}
        </p>
    )
}
