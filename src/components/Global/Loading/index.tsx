'use client'

import { LOGO } from '@/assets/brand'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { twMerge } from '@/utils/tw'

/** 'spinner' = inline border spinner (buttons, rows). 'mascot' = screen-level
 *  spinning peanutman (the old PeanutLoading, folded in by DS 06). the union is
 *  discriminated so mascot-only props don't silently no-op on the spinner. */
type LoadingProps =
    | {
          variant?: 'spinner'
          className?: string
          coverFullScreen?: never
          message?: never
      }
    | {
          variant: 'mascot'
          className?: never
          /** overlay the whole screen */
          coverFullScreen?: boolean
          /** caption under the mascot */
          message?: string
      }

const Loading = ({ className, variant = 'spinner', coverFullScreen = false, message }: LoadingProps) => {
    const t = useTranslations('common')
    if (variant === 'mascot') {
        return (
            <div role="status" className="w-full flex-col items-center justify-center self-center text-center">
                <div
                    className={twMerge(
                        'flex w-full flex-col items-center justify-center self-center',
                        coverFullScreen &&
                            'fixed top-0 left-0 z-50 flex h-screen w-full items-center justify-center bg-background-page'
                    )}
                >
                    <div className="animate-spin">
                        <Image src={LOGO} alt="Peanut mascot" className="h-10 w-auto" />
                        {/* one accessible copy: the visible caption announces when present */}
                        {!message && <span className="sr-only">{t('loading')}</span>}
                    </div>
                    {message && <div className="mt-6 text-center font-medium">{message}</div>}
                </div>
            </div>
        )
    }

    return (
        <div
            className={`inline-block aspect-square animate-spin rounded-full border-2 border-solid border-current border-e-transparent align-middle ${className ?? 'h-4 w-4'}`}
            role="status"
        >
            <span className="sr-only">{t('loading')}</span>
        </div>
    )
}

export default Loading
