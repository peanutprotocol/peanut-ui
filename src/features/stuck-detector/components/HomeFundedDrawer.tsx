'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import type { FirstPaymentRoute } from '@/utils/activation-step.utils'
import { StuckDrawerShell } from './StuckDrawerShell'

interface HomeFundedDrawerProps {
    open: boolean
    /** The server's first-payment route, the same answer the Home checklist's "First payment" row uses. */
    firstPaymentRoute: FirstPaymentRoute | null
    /** A card is issued or applied for: the card button says "pay with", not "get". */
    cardHeld: boolean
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
    firstPaymentRoute,
    cardHeld,
    onClose,
    onOpenQrScanner,
    onNavigate,
    onContactSupport,
}: HomeFundedDrawerProps) {
    const t = useTranslations('stuckBuddy')

    const qr: HomeFundedAction = { kind: 'qr', label: t('drawers.homeFunded.qrCta'), testId: 'stuck-drawer-qr' }
    const card: HomeFundedAction = {
        kind: 'route',
        href: '/card',
        label: t(cardHeld ? 'drawers.homeFunded.cardHeldCta' : 'drawers.homeFunded.cardCta'),
        testId: 'stuck-drawer-card',
    }
    const send: HomeFundedAction = {
        kind: 'route',
        href: '/send',
        label: t('drawers.homeFunded.sendCta'),
        testId: 'stuck-drawer-send',
    }
    // Same order as the Home checklist: the card first where it is open, QR where it is the way to pay,
    // and Send when neither is known to work (route none, or still loading).
    const [primaryAction, secondaryAction]: [HomeFundedAction, HomeFundedAction | null] =
        firstPaymentRoute === 'card_qr'
            ? [card, qr]
            : firstPaymentRoute === 'card'
              ? [card, send]
              : firstPaymentRoute === 'qr'
                ? [qr, send]
                : [send, null]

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
