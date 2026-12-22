import { PEANUTMAN_PFP, PEANUTMAN_PFP_SANTA } from '@/assets/mascot'
import Loading from '@/components/Global/Loading'
import { useChristmasThemeActive } from '@/features/seasonal/useChristmasThemeActive'
import Image from 'next/image'
import { useState, useEffect } from 'react'
import QRCode from 'react-qr-code'
import { twMerge } from '@/utils/tw'

interface QRCodeWrapperProps {
    url: string
    isLoading?: boolean
    disabled?: boolean
    isBlurred?: boolean
    centerImage?: string
    /** Merged onto the root — pass a `max-w-*` to override the default 160px width. */
    className?: string
}

const QRCodeWrapper = ({
    url,
    isLoading = false,
    disabled = false,
    isBlurred = false,
    centerImage,
    className,
}: QRCodeWrapperProps) => {
    const [qrRendered, setQrRendered] = useState(false)
    const christmasActive = useChristmasThemeActive()

    // Mark QR as rendered after a short delay to ensure it's painted on iOS
    useEffect(() => {
        if (url && !isLoading) {
            const timer = setTimeout(() => {
                setQrRendered(true)
            }, 100) // Small delay to ensure QR code renders
            return () => clearTimeout(timer)
        } else {
            setQrRendered(false)
            return undefined
        }
    }, [url, isLoading])

    // Show loading if explicitly loading or if QR hasn't rendered yet or if URL is empty
    const showLoading = isLoading || !qrRendered || !url
    const useSantaEmblem = !centerImage && christmasActive
    const resolvedCenterImage = centerImage ?? (useSantaEmblem ? PEANUTMAN_PFP_SANTA : PEANUTMAN_PFP)

    return (
        <div className={twMerge('relative mx-auto h-auto w-full max-w-[160px]', className)}>
            <div
                className={twMerge(
                    'relative min-h-[160px] rounded-sm border-2 border-border-default bg-background-default p-4',
                    (showLoading || disabled) && 'blur-sm'
                )}
            >
                {/* QR Code with white buffer */}
                {url && (
                    <div className={twMerge('relative', isBlurred && 'blur-[3px]')}>
                        <QRCode
                            value={url}
                            size={256}
                            // ph-no-capture: the code encodes an address or a payment payload
                            className="ph-no-capture h-auto w-full max-w-full"
                            viewBox={`0 0 256 256`}
                            level="H" // Highest error correction level to allow for logo
                        />

                        {/* Centered Logo */}
                        <div className="absolute top-1/2 left-1/2 flex h-1/5 w-1/5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white p-0.5">
                            <Image
                                src={resolvedCenterImage}
                                alt="qr center logo"
                                // keep the borderless santa emblem unclipped so its hat pom-pom stays intact
                                className={twMerge('h-full w-full object-contain', !useSantaEmblem && 'rounded-full')}
                                width={48}
                                height={48}
                            />
                        </div>
                    </div>
                )}
            </div>

            {/* Loading overlay */}
            {showLoading && (
                <div className="absolute inset-0 flex items-center justify-center">
                    <Loading variant="mascot" />
                </div>
            )}
        </div>
    )
}

export default QRCodeWrapper
