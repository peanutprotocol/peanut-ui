'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useTranslations } from 'next-intl'
import type { IdCheckGate } from '../idCheckStage'
import { waitIsLate } from '../waitIsLate'

/**
 * What a user taps before the ID check (spec 5.2): it opens after the check. After a final refusal
 * of the documents nothing opens, and support is the one step. Its one button starts the ID check, or
 * continues one left part way or sent back for a retake or a fix; while the sent check is in review it
 * says so (TASK-25514), and a week after the documents were sent it carries the Verification screen's late
 * notice, whose link asks support to chase it.
 */
export function AfterIdCheckDrawer({
    open,
    onClose,
    title,
    documentsRefused,
    onContactSupport,
    idCheck,
    onIdCheck,
    submittedAt,
}: {
    open: boolean
    onClose: () => void
    title: string
    documentsRefused: boolean
    onContactSupport: () => void
    /** where the ID check stands; null keeps "Got it" alone */
    idCheck: IdCheckGate | null
    /** starts the ID check, or continues it at what it needs */
    onIdCheck: () => void
    /** when the documents were sent: a review older than a week offers support */
    submittedAt?: string
}) {
    const t = useTranslations('verification.drawers')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    const late = !documentsRefused && idCheck === 'wait' && waitIsLate(submittedAt)
    // a late review drops "Nothing to do for now": the notice below says it is late
    const description = documentsRefused
        ? t('afterIdRefused')
        : idCheck === 'wait' && !late
          ? tRoot('verification.screen.inReview')
          : t('afterIdCheck')
    const idCheckLabel =
        idCheck === 'start'
            ? tRoot('home.gettingStarted.verifyIdentity')
            : idCheck === 'resume'
              ? tCommon('continue')
              : null
    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={title} className="py-4">
                <div
                    className="flex flex-col items-center gap-4 text-center"
                    data-testid="verification-after-id-drawer"
                >
                    <IconBubble icon="user-id" color="yellow" />
                    <TitleBlock align="center" title={title} description={description} />
                    {late && (
                        <Callout
                            priority="info"
                            className="w-full text-left"
                            data-testid="verification-after-id-late"
                            title={tRoot('verification.late.idCheck')}
                            ctas={[{ label: tRoot('verification.late.messageUs'), onClick: onContactSupport }]}
                        >
                            {tRoot('verification.late.body')}
                        </Callout>
                    )}
                    {documentsRefused ? (
                        <Button variant="primary" className="w-full" onClick={onContactSupport}>
                            {tCommon('contactSupport')}
                        </Button>
                    ) : idCheckLabel ? (
                        <Button
                            variant="primary"
                            className="w-full"
                            onClick={onIdCheck}
                            data-testid={`verification-after-id-${idCheck}`}
                        >
                            {idCheckLabel}
                        </Button>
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
