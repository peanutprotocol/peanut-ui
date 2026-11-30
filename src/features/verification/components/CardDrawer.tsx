'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { ProviderRow } from '@/components/Provider/ProviderRow'
import type { StatusWord } from '@/features/kyc-features/report'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'
import { DrawerStatusHeader } from './DrawerStatusHeader'

/** The Peanut Card (spec 5.2): what it does, or the card issuer's review or refusal. */
export function CardDrawer({
    open,
    onClose,
    word,
    providerId,
    onLimits,
    onContactSupport,
}: {
    open: boolean
    onClose: () => void
    word: StatusWord | null
    providerId: ProviderId
    onLimits: () => void
    onContactSupport: () => void
}) {
    const t = useTranslations('verification.drawers')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    const refused = word === 'not_approved'
    const waiting = word === 'under_review' || word === 'getting_ready'
    // only a review names the card issuer; while the card gets ready it reads as the accounts do (design.md)
    const body = refused
        ? t('cardRefused')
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
                        <ProviderRow label="cardProvider" providerId={providerId} nested />
                    </Card>
                    {!refused && !waiting && (
                        <div>
                            <LinkButton onClick={onLimits}>{t('limits')}</LinkButton>
                        </div>
                    )}
                    {refused ? (
                        <>
                            <Button variant="primary" className="w-full" onClick={onContactSupport}>
                                {tCommon('contactSupport')}
                            </Button>
                            <div className="mt-2 flex justify-center">
                                <LinkButton onClick={onClose}>{tCommon('close')}</LinkButton>
                            </div>
                        </>
                    ) : (
                        <Button variant="primary" className="w-full" onClick={onClose}>
                            {tCommon('gotIt')}
                        </Button>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
