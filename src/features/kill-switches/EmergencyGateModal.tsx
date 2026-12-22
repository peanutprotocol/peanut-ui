'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import PeanutMascot from '@/components/Global/PeanutMascot'
import { MASCOT_STATE_CLASS } from '@/components/Global/PeanutMascot/PeanutMascot.consts'
import { SUPPORT_EMAIL } from '@/constants/crisp'
import { MIGRATION_SURFACES } from '@/constants/migration.consts'
import { useOtaUpdate } from '@/context/OtaUpdateContext'
import { isAndroidNative, isCapacitor, isIOSNative, openInOsApp } from '@/utils/capacitor'
import { openStore } from '@/utils/migration.utils'
import * as Sentry from '@/utils/sentry-lazy'
import type { EmergencyGate } from './kill-switches.types'
import { isSafeEmergencyGateUrl } from './kill-switches.utils'

const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`
const MANUAL_RESTART_COPY = 'Close Peanut completely and reopen it to finish the update.'
const UP_TO_DATE_WAITING_COPY = 'You are on the latest version. Re-check below or wait for access to resume.'
const CHECKING_UPDATE_LABEL = 'Checking for update...'
const CONTACT_SUPPORT_LABEL = 'Contact support'

function openSafeUrl(url: string): void {
    if (!isSafeEmergencyGateUrl(url)) return
    if (isCapacitor()) {
        // Opening in the OS browser bypasses Universal Links / App Links for https://peanut.me root `/`.
        // mailto: needs the OS too: the in-app browser rejects it on iOS.
        openInOsApp(url).catch((error) => {
            Sentry.captureException(error, {
                tags: { feature: 'emergency-gate' },
                extra: { url },
            })
        })
        return
    }
    if (url.toLowerCase().startsWith('mailto:')) {
        window.location.href = url
        return
    }
    window.open(url, '_blank', 'noopener,noreferrer')
}

function getNativeStorePlatform(): 'ios' | 'android' | null {
    if (isIOSNative()) return 'ios'
    if (isAndroidNative()) return 'android'
    return null
}

/**
 * Full-screen non-dismissible gate rendered before AppShell mounts when the
 * backend activates a per-user or fleet-wide emergency gate.
 */
export function EmergencyGateModal({ gate }: { gate: EmergencyGate }) {
    const { pendingBundle, storeUpdateRequired, applyState, emergencyOtaState, applyNow, retryEmergencyOtaCheck } =
        useOtaUpdate()
    const native = isCapacitor()
    const storePlatform = getNativeStorePlatform()
    const safeCtaUrl = gate.ctaUrl && isSafeEmergencyGateUrl(gate.ctaUrl) ? gate.ctaUrl : undefined

    const handleSupport = () => openSafeUrl(SUPPORT_MAILTO)

    const renderPrimaryAction = () => {
        if (gate.mode === 'ota_now' && native) {
            if (storeUpdateRequired || emergencyOtaState === 'store-update-required') {
                return (
                    <Button
                        shadowSize="4"
                        size="medium"
                        className="w-full max-w-xs"
                        onClick={() => {
                            if (safeCtaUrl) openSafeUrl(safeCtaUrl)
                            else if (storePlatform) openStore(storePlatform, MIGRATION_SURFACES.ATTENTION_UPDATE)
                        }}
                    >
                        {gate.ctaLabel ?? 'Update in store'}
                    </Button>
                )
            }
            if (applyState === 'manual-restart') {
                return <p className="text-text-secondary max-w-xs text-center text-body-s">{MANUAL_RESTART_COPY}</p>
            }
            if (pendingBundle) {
                return (
                    <Button
                        shadowSize="4"
                        size="medium"
                        className="w-full max-w-xs"
                        disabled={applyState === 'applying'}
                        onClick={() => void applyNow()}
                    >
                        {applyState === 'applying'
                            ? 'Applying update...'
                            : applyState === 'failed'
                              ? 'Try update again'
                              : (gate.ctaLabel ?? 'Update & restart now')}
                    </Button>
                )
            }
            if (emergencyOtaState === 'checking') {
                return (
                    <Button shadowSize="4" size="medium" className="w-full max-w-xs" disabled>
                        {CHECKING_UPDATE_LABEL}
                    </Button>
                )
            }
            return (
                <>
                    {emergencyOtaState === 'up-to-date' && (
                        <p className="text-text-secondary max-w-xs text-center text-body-s">
                            {UP_TO_DATE_WAITING_COPY}
                        </p>
                    )}
                    <Button
                        shadowSize="4"
                        size="medium"
                        className="w-full max-w-xs"
                        onClick={() => void retryEmergencyOtaCheck()}
                    >
                        {emergencyOtaState === 'failed'
                            ? 'Retry update check'
                            : emergencyOtaState === 'up-to-date'
                              ? 'Check again'
                              : (gate.ctaLabel ?? 'Check for update')}
                    </Button>
                </>
            )
        }

        if (gate.mode === 'store_update') {
            if (safeCtaUrl || storePlatform) {
                return (
                    <Button
                        shadowSize="4"
                        size="medium"
                        className="w-full max-w-xs"
                        onClick={() => {
                            if (safeCtaUrl) openSafeUrl(safeCtaUrl)
                            else if (storePlatform) openStore(storePlatform, MIGRATION_SURFACES.ATTENTION_UPDATE)
                        }}
                    >
                        {gate.ctaLabel ?? 'Update app'}
                    </Button>
                )
            }
            return null
        }

        // mode === 'freeze' (or ota_now on web)
        if (safeCtaUrl) {
            return (
                <Button
                    shadowSize="4"
                    size="medium"
                    className="w-full max-w-xs"
                    onClick={() => openSafeUrl(safeCtaUrl)}
                >
                    {gate.ctaLabel ?? 'Continue'}
                </Button>
            )
        }
        if (gate.mode === 'ota_now' && !native) {
            return (
                <Button
                    shadowSize="4"
                    size="medium"
                    className="w-full max-w-xs"
                    onClick={() => window.location.reload()}
                >
                    {gate.ctaLabel ?? 'Reload'}
                </Button>
            )
        }
        return null
    }

    return (
        <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="emergency-gate-title"
            className="flex h-dvh w-full flex-col items-center justify-center gap-6 bg-background-page p-6"
        >
            {/* a new version is good news; only a freeze (paused) reads as sad */}
            <PeanutMascot pose={gate.mode === 'freeze' ? 'sad' : 'waving-chill'} className={MASCOT_STATE_CLASS} />
            <div className="flex max-w-md flex-col items-center gap-2 text-center">
                <h1 id="emergency-gate-title" className="text-heading-s">
                    {gate.title}
                </h1>
                <p className="text-body-s">{gate.body}</p>
            </div>
            <div className="flex w-full flex-col items-center gap-4">
                {renderPrimaryAction()}
                <LinkButton onClick={handleSupport}>{CONTACT_SUPPORT_LABEL}</LinkButton>
                {/* A phone with no mail app opens nothing, so the address must be readable and copyable. */}
                <p className="text-body-xs text-foreground-secondary select-text">{SUPPORT_EMAIL}</p>
            </div>
        </div>
    )
}
