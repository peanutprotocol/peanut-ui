'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { ProviderRow } from '@/components/Provider/ProviderRow'
import type { StatusWord } from '@/features/kyc-features/report'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'
import { waitIsLate } from '../waitIsLate'
import { DrawerStatusHeader } from './DrawerStatusHeader'

/**
 * The Peanut Card (spec 5.2): what it does, the card issuer's review or refusal, why it is closed for the
 * approved document, or the step it asks for.
 */
export function CardDrawer({
    open,
    onClose,
    word,
    providerId,
    since,
    onContactSupport,
    onStep,
}: {
    open: boolean
    onClose: () => void
    word: StatusWord | null
    providerId: ProviderId
    /** the card entry's `since`: when the wait last changed; a week without change offers support */
    since?: string
    onContactSupport: () => void
    /** the card screen, which holds the step an Action needed card asks for, and the ID check a closed one offers */
    onStep: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    const refused = word === 'not_approved'
    const step = word === 'action_needed'
    const closed = word === 'not_available'
    const waiting = word === 'under_review' || word === 'getting_ready'
    // a week without change reads late and offers support, in the account drawers' words (Release 171 review)
    const late = waiting && waitIsLate(since)
    // only a review names the card issuer; while the card gets ready, or once a wait is late, it reads as the
    // accounts do (design.md)
    const body = refused
        ? t('cardRefused')
        : closed
          ? tRoot('identity.reasons.document_country_closed')
          : step
            ? t('cardStepBody')
            : late
              ? `${t(word === 'under_review' ? 'reviewing' : 'settingUp')} ${tRoot('verification.late.body')}`
              : word === 'under_review'
                ? t('cardReviewing')
                : word === 'getting_ready'
                  ? `${t('settingUp')} ${t('nothingToDo')}`
                  : t('cardBody')
    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-card-drawer">
                    <DrawerStatusHeader title={tRoot('card.entry.navTitle')} word={word} />
                    <p className="text-body-m text-foreground-primary">{body}</p>
                    <Card position="solo" className="px-4 py-0">
                        {/* Provider help uses a separate portal. Reset it when its parent closes. */}
                        <ProviderRow
                            key={open ? 'open' : 'closing'}
                            label="cardProvider"
                            providerId={providerId}
                            nested
                        />
                    </Card>
                    {step ? (
                        <>
                            <Button variant="primary" className="w-full" onClick={onStep}>
                                {t('stepCta')}
                            </Button>
                            <div className="mt-2 flex justify-center">
                                <LinkButton onClick={onClose}>{t('notNow')}</LinkButton>
                            </div>
                        </>
                    ) : refused ? (
                        <Button variant="primary" className="w-full" onClick={onContactSupport}>
                            {tCommon('contactSupport')}
                        </Button>
                    ) : (
                        <Button variant="primary" className="w-full" onClick={onClose}>
                            {tCommon('gotIt')}
                        </Button>
                    )}
                    {closed && (
                        <div className="mt-2 flex justify-center">
                            <LinkButton onClick={onStep}>{tRoot('card.status.documentClosedTitle')}</LinkButton>
                        </div>
                    )}
                    {/* the support link sits under the button, as every tertiary does (design.md, tertiary CTA) */}
                    {late && (
                        <div className="mt-2 flex justify-center">
                            <LinkButton onClick={onContactSupport}>{tRoot('verification.late.messageUs')}</LinkButton>
                        </div>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
