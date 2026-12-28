'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Section } from '@/components/0_Bruddle/Section'
import { useMantecaLimitIncrease } from '@/hooks/useMantecaLimitIncrease'
import type { MantecaLimitIncreaseGeo } from '@/services/manteca-limit-increase'
import { useTranslations } from 'next-intl'
import type { ProviderLimit } from '../providerLimits'
import ProviderLimitCard from './ProviderLimitCard'

/**
 * The Limits section of a drawer (Release 174 review, Kush). One card that can request a higher limit: the
 * request is the drawer's primary button and the card ends at its numbers. Several: each card keeps an
 * "Increase {currency} limit" link and the drawer has no button. No "Got it": a drawer closes by a swipe.
 */
export default function ProviderLimitsSection({
    title,
    boxes,
    onRequestHigherLimit,
}: {
    title: string
    boxes: ProviderLimit[]
    onRequestHigherLimit?: (geo: MantecaLimitIncreaseGeo) => void
}) {
    const t = useTranslations('limits')
    const geos = boxes.flatMap((limit) => (limit.kind === 'manteca' ? [limit.geo] : []))
    // ponytail: Manteca has two entities (AR, BR); the cards read the same cached queries
    const ar = useMantecaLimitIncrease({ geo: 'AR', enabled: geos.includes('AR') })
    const br = useMantecaLimitIncrease({ geo: 'BR', enabled: geos.includes('BR') })
    const requestable = [
        { geo: 'AR' as const, state: ar },
        { geo: 'BR' as const, state: br },
    ].filter(({ geo, state }) => geos.includes(geo) && state.canRequest)
    const single = onRequestHigherLimit && requestable.length === 1 ? requestable[0] : null

    if (boxes.length === 0) return null
    return (
        <>
            <Section title={title}>
                {boxes.map((limit) => (
                    <ProviderLimitCard
                        key={`${limit.kind}-${limit.currency}-${limit.kind === 'manteca' ? limit.geo : ''}`}
                        limit={limit}
                        onRequestHigherLimit={requestable.length > 1 ? onRequestHigherLimit : undefined}
                    />
                ))}
            </Section>
            {single && (
                <Button
                    variant="primary"
                    className="w-full"
                    data-testid={`request-higher-limit-${single.geo}`}
                    onClick={() => onRequestHigherLimit?.(single.geo)}
                >
                    {single.state.request?.status === 'REJECTED' ? t('provider.uploadNewDocument') : t('increase.cta')}
                </Button>
            )}
        </>
    )
}
