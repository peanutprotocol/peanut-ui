'use client'

import { useTranslations } from 'next-intl'
import { Callout } from '@/components/0_Bruddle/Callout'
import { useHydrationSnapshot } from '@/utils/native-platform'
import { canOpenAppSettings, openAppSettings } from '@/utils/native-settings'

export type PhotoMessageKind = 'noQr' | 'photosDenied'

/**
 * Why a picked photo was not read. Inline above the scanner's buttons, never a
 * toast: a toast covered Dismiss and was gone before it was read (ui#4808).
 */
export default function PhotoMessage({
    kind,
    offerSettings = true,
}: {
    kind: PhotoMessageKind
    /** false where the screen's own primary button already opens Settings */
    offerSettings?: boolean
}) {
    const t = useTranslations('global')
    const settingsAvailable = useHydrationSnapshot(canOpenAppSettings, () => false)
    const showSettings = kind === 'photosDenied' && offerSettings && settingsAvailable
    return (
        <Callout
            priority="error"
            data-testid="qr-photo-message"
            ctas={
                showSettings
                    ? [
                          {
                              label: t('qrScanner.cameraPermission.native.openSettings'),
                              onClick: () => void openAppSettings(),
                          },
                      ]
                    : undefined
            }
        >
            {t(kind === 'noQr' ? 'qrScanner.noQrInImage' : 'qrScanner.photosAccessDenied')}
        </Callout>
    )
}
