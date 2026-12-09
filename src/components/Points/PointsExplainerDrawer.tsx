'use client'

import Image from 'next/image'
import { BulletList } from '@/components/0_Bruddle/BulletList'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { Section } from '@/components/0_Bruddle/Section'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { type TierInfo } from '@/services/services.types'
import { shortenPoints } from '@/utils/format.utils'
import { useNativePlatform } from '@/utils/native-platform'
import { TIER_THRESHOLDS, getTierSticker } from './tier.utils'

type PointsExplainerDrawerProps = {
    isOpen: boolean
    onClose: () => void
    tierInfo: TierInfo
}

/** "how points work": what points are, where they come from and the tier ladder. no rates, so farmers get no recipe. */
export const PointsExplainerDrawer = ({ isOpen, onClose, tierInfo }: PointsExplainerDrawerProps) => {
    const t = useAppTranslations('badges')
    const { isIOSNative } = useNativePlatform()

    const shortTotal = (points: number) => {
        const { number, suffix } = shortenPoints(points)
        return t('points.total', { value: `${number}${suffix}`, count: points })
    }

    return (
        <Drawer
            open={isOpen}
            onOpenChange={(open) => {
                if (!open) onClose()
            }}
        >
            <DrawerContent>
                <div className="flex flex-col gap-6 pt-1 pb-6" data-testid="points-explainer">
                    <DrawerHeader className="gap-1 p-0 text-left sm:text-left">
                        <DrawerTitle>{t('points.howItWorks.title')}</DrawerTitle>
                        <DrawerDescription>{t('points.howItWorks.intro')}</DrawerDescription>
                    </DrawerHeader>
                    <Section title={t('points.howItWorks.sourcesTitle')}>
                        <BulletList
                            items={[
                                t('points.howItWorks.sourcePayments'),
                                t('points.howItWorks.sourceVerification'),
                                t('points.howItWorks.sourceFriends'),
                            ]}
                        />
                        {/* ios never ties points to friends (konrad, 26 nov), so the friends split stays off there */}
                        {!isIOSNative && (
                            <Card className="divide-y divide-dashed divide-border-default px-4 py-0">
                                <DataRow
                                    label={t('points.howItWorks.ownActivity')}
                                    value={shortTotal(tierInfo.directPoints)}
                                />
                                <DataRow
                                    label={t('points.howItWorks.friends')}
                                    value={shortTotal(tierInfo.transitivePoints)}
                                />
                            </Card>
                        )}
                    </Section>
                    <Section title={t('points.howItWorks.tiersTitle')}>
                        <Card className="divide-y divide-dashed divide-border-default px-4 py-0">
                            {TIER_THRESHOLDS.map((threshold, tier) => (
                                <DataRow
                                    key={tier}
                                    label={
                                        <Image
                                            src={getTierSticker(tier)}
                                            alt={t('points.tierAlt', { tier })}
                                            width={40}
                                            height={40}
                                        />
                                    }
                                    value={t('points.count', { count: threshold })}
                                />
                            ))}
                        </Card>
                    </Section>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
