'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { StuckDrawerShell } from './StuckDrawerShell'

interface HomeFundedDrawerProps {
    open: boolean
    canUseQrPay: boolean
    canUseCard: boolean
    onClose: () => void
    onOpenQrScanner: () => void
    onNavigate: (href: string) => void
    onContactSupport: (topic: string) => void
}

type HomeFundedAction =
    | { kind: 'qr'; label: string; testId: string }
    | { kind: 'route'; href: string; label: string; testId: string }

export function HomeFundedDrawer({
    open,
    canUseQrPay,
    canUseCard,
    onClose,
    onOpenQrScanner,
    onNavigate,
    onContactSupport,
}: HomeFundedDrawerProps) {
    const t = useTranslations('stuckBuddy')

    const primaryAction: HomeFundedAction = canUseQrPay
        ? { kind: 'qr', label: t('drawers.homeFunded.qrCta'), testId: 'stuck-drawer-qr' }
        : canUseCard
          ? { kind: 'route', href: '/card', label: t('drawers.homeFunded.cardCta'), testId: 'stuck-drawer-card' }
          : { kind: 'route', href: '/send', label: t('drawers.homeFunded.sendCta'), testId: 'stuck-drawer-send' }

    const secondaryAction: HomeFundedAction | null =
        canUseQrPay && canUseCard
            ? { kind: 'route', href: '/card', label: t('drawers.homeFunded.cardCta'), testId: 'stuck-drawer-card' }
            : primaryAction.kind !== 'route' || primaryAction.href !== '/send'
              ? { kind: 'route', href: '/send', label: t('drawers.homeFunded.sendCta'), testId: 'stuck-drawer-send' }
              : null

    const runAction = (action: HomeFundedAction) => {
        onClose()
        if (action.kind === 'qr') {
            onOpenQrScanner()
            return
        }
        onNavigate(action.href)
    }

    return (
        <StuckDrawerShell
            open={open}
            onClose={onClose}
            icon="star"
            iconColor="yellow"
            title={t('drawers.homeFunded.title')}
            description={t('drawers.homeFunded.description')}
            testId="stuck-drawer-home_funded"
        >
            <div className="flex w-full flex-col items-center gap-4">
                <Button
                    className="w-full justify-center"
                    onClick={() => runAction(primaryAction)}
                    data-testid={primaryAction.testId}
                >
                    {primaryAction.label}
                </Button>
                {secondaryAction && (
                    <Button
                        variant="secondary"
                        className="w-full justify-center"
                        onClick={() => runAction(secondaryAction)}
                        data-testid={secondaryAction.testId}
                    >
                        {secondaryAction.label}
                    </Button>
                )}
                <div className="mt-2">
                    <LinkButton
                        onClick={() => {
                            onContactSupport(t('supportTopics.homeFunded'))
                            onClose()
                        }}
                    >
                        {t('drawers.homeFunded.tertiarySupport')}
                    </LinkButton>
                </div>
            </div>
        </StuckDrawerShell>
    )
}
