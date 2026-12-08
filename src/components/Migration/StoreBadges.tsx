'use client'
import { useEffect, useRef, useState } from 'react'
import {
    copyAndroidClipboardHandoff,
    copyClipboardHandoff,
    playStoreUrlWithReferrer,
    trackDeferredHandoffCreated,
} from '@/utils/deferred-link'
import { Button } from '@/components/0_Bruddle/Button'
import { STORE_NAME, STORE_URL, iosStoreUrlWithCampaign, type MigrationSurface } from '@/constants/migration.consts'
import { buildIosOpenPeanutUrl, currentCampaignToken } from '@/utils/in-app-handoff'
import { storeForDevice, storeIcon, trackStoreClick } from '@/utils/migration.utils'
import { useDeviceType } from '@/hooks/useGetDeviceType'
import { useNativePlatform } from '@/utils/native-platform'

/** Show the device's store when known, or both stores on desktop. */
export default function StoreBadges({
    surface,
    payload,
    iosPayload,
    openAppLabel,
}: {
    surface: MigrationSurface
    payload?: string
    iosPayload?: string
    openAppLabel?: string
}) {
    // Repeated taps must not inflate the handoff count used to measure successful installs.
    const counted = useRef(new Set<string>())
    const countHandoff = (store: 'ios' | 'android', handoff: string) => {
        const key = `${store}:${handoff}`
        if (counted.current.has(key)) return
        counted.current.add(key)
        trackDeferredHandoffCreated(store)
    }
    const { deviceType } = useDeviceType()
    const nativePlatform = useNativePlatform()
    const thisPlatform = storeForDevice(deviceType)
    const stores = thisPlatform ? ([thisPlatform] as const) : (['ios', 'android'] as const)
    // Resolve browser campaign token after mount so SSR and initial client href match cleanly.
    const [campaignToken, setCampaignToken] = useState<string | undefined>(undefined)
    useEffect(() => {
        setCampaignToken(currentCampaignToken())
    }, [])
    const iosHandoff = iosPayload ?? payload
    const iosOpenAppHref =
        !nativePlatform.isCapacitor && !nativePlatform.isNativeBridge && thisPlatform === 'ios' && iosHandoff
            ? buildIosOpenPeanutUrl(iosHandoff)
            : null
    return (
        <div className="flex w-full flex-col gap-4">
            {stores.map((s, i) => (
                <a
                    key={s}
                    href={
                        s === 'android'
                            ? payload
                                ? playStoreUrlWithReferrer(payload)
                                : STORE_URL.android
                            : iosStoreUrlWithCampaign(campaignToken)
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                        const handoff = s === 'ios' ? (iosPayload ?? payload) : payload
                        trackStoreClick(s, surface, !!handoff)
                        if (!handoff) return
                        if (s === 'android') {
                            countHandoff(s, handoff)
                            copyAndroidClipboardHandoff(handoff)
                        } else
                            void copyClipboardHandoff(handoff)
                                .then(() => countHandoff(s, handoff))
                                .catch(() => {})
                    }}
                    className="w-full"
                >
                    {/* no size: full-width store CTAs are medium (44px, 20px icon) like
                        every primary/secondary CTA — small (40px) was under the DS default
                        and mismatched the setup flow's h-11 siblings */}
                    <Button
                        variant={i === 0 ? 'primary' : 'secondary'}
                        shadowSize="4"
                        icon={storeIcon(s)}
                        className="w-full"
                    >
                        {STORE_NAME[s]}
                    </Button>
                </a>
            ))}
            {iosOpenAppHref && (
                <Button href={iosOpenAppHref} variant="secondary" shadowSize="4" className="w-full">
                    {openAppLabel ?? 'Open Peanut'}
                </Button>
            )}
        </div>
    )
}
