'use client'

import { useHydrationSnapshot, useNativePlatform } from '@/utils/native-platform'
import { useEffect, useRef } from 'react'
import Image from 'next/image'
import type { StaticImageData } from 'next/image'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import Carousel from '@/components/Global/Carousel'
import { useDeviceType, DeviceType } from '@/hooks/useGetDeviceType'
import { useGetBrowserType, BrowserType } from '@/hooks/useGetBrowserType'

import { canOpenAppSettings, openAppSettings } from '@/utils/native-settings'
import {
    ANDROID_CHROME_1,
    ANDROID_CHROME_2,
    ANDROID_CHROME_3,
    IOS_CHROME_1,
    IOS_CHROME_2,
    IOS_SAFARI_1,
    IOS_SAFARI_2,
    IOS_SAFARI_3,
} from '@/assets/camera-permission'

// ============================================================================
// instruction sets per platform + browser
// ============================================================================

interface Step {
    image: StaticImageData
    labelKey: string
}

const INSTRUCTIONS = {
    android_chrome: [
        { image: ANDROID_CHROME_1, labelKey: 'qrScanner.cameraPermission.androidChrome1' },
        { image: ANDROID_CHROME_2, labelKey: 'qrScanner.cameraPermission.androidChrome2' },
        { image: ANDROID_CHROME_3, labelKey: 'qrScanner.cameraPermission.androidChrome3' },
    ],
    ios_chrome: [
        { image: IOS_CHROME_1, labelKey: 'qrScanner.cameraPermission.iosChrome1' },
        { image: IOS_CHROME_2, labelKey: 'qrScanner.cameraPermission.iosChrome2' },
    ],
    ios_safari: [
        { image: IOS_SAFARI_1, labelKey: 'qrScanner.cameraPermission.iosSafari1' },
        { image: IOS_SAFARI_2, labelKey: 'qrScanner.cameraPermission.iosSafari2' },
        { image: IOS_SAFARI_3, labelKey: 'qrScanner.cameraPermission.iosSafari3' },
    ],
} as const satisfies Record<string, readonly Step[]>

/*
 * Native has no browser chrome, so every screenshot above is wrong there: the
 * camera grant is an OS permission on the app, reachable only through Settings.
 * Text steps carry it instead — the deep link lands the user on the app's own
 * settings page, so there is nothing left worth screenshotting.
 */
const NATIVE_STEPS = {
    ios: ['qrScanner.cameraPermission.native.step1', 'qrScanner.cameraPermission.native.iosStep2'],
    android: [
        'qrScanner.cameraPermission.native.step1',
        'qrScanner.cameraPermission.native.androidStep2',
        'qrScanner.cameraPermission.native.androidStep3',
    ],
} as const satisfies Record<string, readonly string[]>

function getInstructionKey(device: DeviceType, browser: BrowserType | null): keyof typeof INSTRUCTIONS | null {
    if (device === DeviceType.ANDROID) return 'android_chrome'
    if (device === DeviceType.IOS) {
        if (browser === BrowserType.SAFARI) return 'ios_safari'
        if (browser === BrowserType.CHROME) return 'ios_chrome'
        return null
    }
    return null
}

// ============================================================================
// component
// ============================================================================

interface CameraPermissionDrawerProps {
    visible: boolean
    onRetry: () => void
    onClose: () => void
    onUploadImage: () => void
    isDecodingImage?: boolean
    /** a photo the user picked could not be read: shown above the buttons until the next pick */
    message?: React.ReactNode
}

export default function CameraPermissionDrawer({
    visible,
    onRetry,
    onClose,
    onUploadImage,
    isDecodingImage,
    message,
}: CameraPermissionDrawerProps) {
    const nativePlatform = useNativePlatform()

    const t = useTranslations('global')
    const tCommon = useTranslations('common')
    const { deviceType } = useDeviceType()
    const { browserType } = useGetBrowserType()

    const isNative = nativePlatform.isNativeBridge
    const settingsAvailable = useHydrationSnapshot(canOpenAppSettings, () => false)
    const canDeepLinkToSettings = isNative && settingsAvailable

    const key = isNative ? null : getInstructionKey(deviceType, browserType)
    const steps = key ? INSTRUCTIONS[key] : null
    // the bridge names the platform outright, so native copy does not ride on
    // the user-agent sniff the browser instructions have to fall back to
    const nativeStepKeys = isNative
        ? nativePlatform.isAndroidNativeBridge
            ? NATIVE_STEPS.android
            : NATIVE_STEPS.ios
        : null

    const onRetryRef = useRef(onRetry)
    onRetryRef.current = onRetry

    /*
     * Changing a permission in Settings terminates the app on both OSes, so
     * this only catches the user who came back having changed nothing — but
     * without it that user is staring at a modal whose only button sends them
     * back to Settings again.
     */
    useEffect(() => {
        if (!visible || !canDeepLinkToSettings) return
        let cancelled = false
        let remove: (() => void) | undefined
        import('@capacitor/app')
            .then(({ App }) =>
                App.addListener('appStateChange', ({ isActive }) => {
                    if (isActive) onRetryRef.current()
                })
            )
            .then((handle) => {
                if (cancelled) handle.remove()
                else remove = () => handle.remove()
            })
            .catch(() => {})
        return () => {
            cancelled = true
            remove?.()
        }
    }, [visible, canDeepLinkToSettings])

    return (
        <Drawer
            open={visible}
            onOpenChange={(isOpen) => {
                if (!isOpen) onClose()
            }}
        >
            <DrawerContent>
                <div className="flex flex-col items-center pt-1 pb-6 text-center">
                    {/* the head owns the M/12 beneath it; everything after it
                        keeps the drawer's L/16 rhythm */}
                    <div className="mb-3 flex w-full flex-col items-center gap-4">
                        <IconBubble icon="camera" color="yellow" />
                        <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                            <DrawerTitle data-testid="camera-permission-title">
                                {t('qrScanner.cameraPermission.title')}
                            </DrawerTitle>
                        </DrawerHeader>
                    </div>
                    <div className="flex w-full flex-col gap-4 text-left">
                        <p className="text-body-s text-foreground-secondary">
                            {nativeStepKeys
                                ? t('qrScanner.cameraPermission.native.hint')
                                : steps
                                  ? t('qrScanner.cameraPermission.withStepsHint')
                                  : t('qrScanner.cameraPermission.noStepsHint')}
                        </p>

                        {nativeStepKeys && (
                            <ol className="flex flex-col gap-2">
                                {nativeStepKeys.map((stepKey, i) => (
                                    <li key={stepKey} className="flex gap-2 text-body-s text-foreground-secondary">
                                        <span className="text-foreground-primary">{i + 1}.</span>
                                        <span>{t(stepKey)}</span>
                                    </li>
                                ))}
                            </ol>
                        )}

                        {steps && (
                            /* data-vaul-no-drag: the horizontal carousel swipe must not start a drawer drag */
                            <div data-vaul-no-drag>
                                <Carousel>
                                    {steps.map((step, i) => {
                                        const label = t(step.labelKey)
                                        return (
                                            <div key={i} className="embla__slide flex flex-col items-center gap-2">
                                                <Image
                                                    src={step.image}
                                                    alt={label}
                                                    className="w-full rounded-sm"
                                                    placeholder="blur"
                                                />
                                                <p className="text-center text-body-xs text-foreground-secondary">
                                                    {label}
                                                </p>
                                            </div>
                                        )
                                    })}
                                </Carousel>
                            </div>
                        )}

                        {/* one primary, one secondary, then the tertiary Dismiss
                            link. The old paste CTA made two secondaries, off the
                            recipe (ruled 2026-09-03, kush); trade-off accepted: a
                            camera-denied native user loses the paste entry here.
                            Photos is the one secondary: a second path of equal
                            weight that needs no camera (UX audit l1-cam, 24 Dec) */}
                        {message}
                        {canDeepLinkToSettings ? (
                            <Button
                                variant="primary"
                                shadowSize="4"
                                className="w-full justify-center"
                                onClick={() => {
                                    void openAppSettings()
                                }}
                            >
                                {t('qrScanner.cameraPermission.native.openSettings')}
                            </Button>
                        ) : (
                            <Button
                                variant="primary"
                                shadowSize="4"
                                className="w-full justify-center"
                                onClick={onRetry}
                            >
                                {tCommon('tryAgain')}
                            </Button>
                        )}
                        <Button
                            variant="secondary"
                            icon="image"
                            className="w-full justify-center"
                            onClick={onUploadImage}
                            loading={isDecodingImage}
                        >
                            {t('qrScanner.photos')}
                        </Button>
                        {/* mt-2 on the gap-4 column: 24px above the tertiary */}
                        <div className="mt-2 flex justify-center">
                            <LinkButton onClick={onClose}>{t('qrScanner.cameraPermission.dismiss')}</LinkButton>
                        </div>
                    </div>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
