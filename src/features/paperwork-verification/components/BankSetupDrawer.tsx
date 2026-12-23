'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { BridgeTermsSentence } from '@/components/Kyc/BridgeTermsSentence'
import { kycFeatureRefusalCopy } from '@/utils/kyc-feature-outcome.utils'

import type { BankSetupOutcome } from '../useBankSetup'

/**
 * "Set up bank accounts" while Bridge's terms are owed (TASK-25694, Aleks 2026-12-04): Bridge's sentence
 * with the documents of the user's region and one Accept, which records the acceptance and then sets
 * the bank accounts up. A set-up that did not start shows here too, with the bank page's error copy: a
 * failed call offers Try again, a feature the API does not open says so, and an open ID restart sends the
 * user to finish the ID check (TASK-25960). No icon and no close control (design.md, drawer); opened from
 * inside another drawer it is `nested`.
 */
export function BankSetupDrawer({
    open,
    onOpenChange,
    nested = false,
    documents,
    outcome = null,
    busy,
    failed,
    onAccept,
    onRetry,
    onContinueIdCheck,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    nested?: boolean
    documents: { terms: string; privacy: string } | null
    /** the set-up did not start; wins over the terms, which were accepted by then or never owed */
    outcome?: BankSetupOutcome | null
    busy: boolean
    /** the last acceptance was not saved */
    failed: boolean
    onAccept: () => void
    onRetry?: () => void
    onContinueIdCheck?: () => void
}) {
    const t = useTranslations('kyc')
    const tCommon = useTranslations('common')
    const title = t('paperworkVerification.activation.title.bank')
    const callout =
        outcome === 'failed'
            ? { priority: 'error' as const, body: t('paperworkVerification.loadFailed.description') }
            : outcome === 'unavailable'
              ? { priority: 'error' as const, body: t(kycFeatureRefusalCopy(), { feature: t('documents.bank') }) }
              : outcome === 'restart_pending'
                ? { priority: 'attention' as const, body: t('paperworkVerification.activation.identityRequired') }
                : failed
                  ? { priority: 'error' as const, body: t('bridgeTerms.saveFailed') }
                  : null
    const action =
        outcome === 'failed'
            ? { label: t('paperworkVerification.loadFailed.retry'), onClick: () => onRetry?.() }
            : outcome === 'unavailable'
              ? { label: t('paperworkVerification.addLater.doneCta'), onClick: () => onOpenChange(false) }
              : outcome === 'restart_pending'
                ? { label: tCommon('continue'), onClick: () => onContinueIdCheck?.() }
                : documents
                  ? { label: t('bridgeTerms.accept'), onClick: onAccept }
                  : null
    if (!action) return null
    return (
        <Drawer nested={nested} open={open} onOpenChange={onOpenChange}>
            <DrawerContent accessibleTitle={title} className="py-4">
                <div className="flex flex-col gap-6" data-testid="bank-setup-drawer">
                    <TitleBlock
                        title={title}
                        description={!outcome && documents ? <BridgeTermsSentence documents={documents} /> : undefined}
                    />
                    {callout && <Callout priority={callout.priority}>{callout.body}</Callout>}
                    <Button
                        variant="primary"
                        className="w-full"
                        loading={busy}
                        disabled={busy}
                        onClick={action.onClick}
                        data-testid={outcome ? `bank-setup-${outcome}` : 'bank-setup-accept'}
                    >
                        {action.label}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
