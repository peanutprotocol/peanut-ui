'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import NavHeader from '@/components/Global/NavHeader'
import { useResidenceDoor } from '@/hooks/useResidenceDoor'
import { useTranslations } from 'next-intl'

/**
 * A corridor the user's residence does not reach.
 *
 * The account cannot open, so the screen states the rule and offers the one
 * thing that changes it — the residence on the account — and, where the country
 * still takes QR payments, the way in that works without an account. The
 * Manteca top-ups for Argentina and Brazil reach this screen. The copy is keyed
 * by the residence country, not by one provider's flow.
 */

/** the residence-gated corridors, by the country each one opens for */
const CORRIDOR_COPY_BASE = {
    AR: 'corridors.BANK_TRANSFER_AR',
    BR: 'corridors.PIX_BR',
} as const

export function ResidenceRequiredScreen({
    residenceIso2,
    qrPayHref,
    returnTo,
    onBack,
}: {
    /** the country the corridor opens for — the residence the user is missing */
    residenceIso2: keyof typeof CORRIDOR_COPY_BASE
    /** the QR flow any balance can pay from; omit where the country takes none */
    qrPayHref?: string
    /** where Back from the residence screen lands */
    returnTo?: string
    onBack: () => void
}) {
    const t = useTranslations('depositAccounts')
    const residenceDoor = useResidenceDoor()
    const base = CORRIDOR_COPY_BASE[residenceIso2]
    // Residence closes the account, not the country: the QR payment stays open
    // wherever the user lives, so its line shows whenever the caller offers one.
    const qrPay = qrPayHref ? t(`${base}.qrPay`) : undefined

    return (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onBack} />
            <PageStack.Center>
                <EmptyState
                    icon="globe-lock"
                    title={t(`${base}.residenceTitle`)}
                    description={
                        <span className="inline">
                            {t(`${base}.residenceRequired`)}
                            {qrPay ? ` ${qrPay}` : ''}
                        </span>
                    }
                    cta={
                        // a tertiary LinkButton under the primary keeps gap-6: its
                        // hit area reaches 14px above the text (design.md)
                        <div className="mt-4 flex w-full flex-col items-center gap-6">
                            {/* the residence row on Unlock payments, opened on arrival */}
                            <Button variant="primary" className="w-full" onClick={() => residenceDoor.open(returnTo)}>
                                {residenceDoor.label}
                            </Button>
                            {qrPayHref && (
                                <LinkButton href={qrPayHref} data-testid="corridor-qr-pay">
                                    {t('details.qrPayCta')}
                                </LinkButton>
                            )}
                        </div>
                    }
                />
            </PageStack.Center>
        </PageStack>
    )
}
