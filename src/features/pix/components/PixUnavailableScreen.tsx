'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import NavHeader from '@/components/Global/NavHeader'
import { useAuth } from '@/context/authContext'
import { useModalsContext } from '@/context/ModalsContext'
import { usePixRouteRefusalLine } from '@/features/pix/usePixRouteRefusalLine'
import { useSafeBack } from '@/hooks/useSafeBack'
import type { CapabilityRoute } from '@/types/capabilities'
import { buildContactSupportMessage } from '@/utils/contact-support.utils'

/**
 * Pix is not available to this user: the route is refused, or the API sent
 * none, or the setup step needs support to finish. It says why with the
 * route's reason, in a localized line where this build knows the reason, and
 * offers support. `reason` stands for the route's where another answer named it
 * (the activation's refusal); `description` replaces the line; `onBack` the way back.
 */
export function PixUnavailableScreen({
    title,
    route,
    reason: givenReason,
    description: line,
    statusTitle,
    onBack,
}: {
    title: string
    route: CapabilityRoute | undefined
    reason?: CapabilityRoute['reason']
    description?: string
    statusTitle?: string
    onBack?: () => void
}) {
    const t = useTranslations()
    const { openSupportWithMessage } = useModalsContext()
    const { user } = useAuth()
    const safeBack = useSafeBack('/home')
    const back = onBack ?? safeBack
    const reason = givenReason ?? route?.reason
    const refusalLine = usePixRouteRefusalLine()
    const description = line ?? refusalLine(reason)
    return (
        <PageStack>
            <NavHeader title={title} onPrev={back} />
            <PageStack.Center>
                <EmptyState
                    icon="alert"
                    title={statusTitle ?? t('pix.unavailableTitle')}
                    description={description}
                    cta={
                        <Button
                            variant="primary"
                            className="mt-4 w-full"
                            // the route's reason tells support which case this is
                            onClick={() =>
                                openSupportWithMessage(
                                    buildContactSupportMessage({ reason, userId: user?.user?.userId })
                                )
                            }
                        >
                            {t('common.contactSupport')}
                        </Button>
                    }
                />
            </PageStack.Center>
        </PageStack>
    )
}
