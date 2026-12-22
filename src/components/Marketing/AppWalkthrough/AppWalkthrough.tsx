import Image from 'next/image'
import { getTranslations, t } from '@/i18n'
import { HREFLANG_MAP } from '@/i18n/config'
import { DEFAULT_LOCALE, type Translations } from '@/i18n/types'
import { PROSE_WIDTH } from '../constants'
import { PhoneFrame } from '../StarLp/PhoneFrame'
import { CAPTURED_ON, WALKTHROUGH_SCREENS } from './appWalkthrough.screens'
import type { AppWalkthroughFlow, AppWalkthroughProps } from './appWalkthrough.types'

/** Caption and alt of each step, in the order of WALKTHROUGH_SCREENS. */
const STEPS: Record<AppWalkthroughFlow, ReadonlyArray<{ caption: keyof Translations; alt: keyof Translations }>> = {
    'qr-argentina': [
        { caption: 'walkthroughQrScan', alt: 'walkthroughAltQrArgentinaScan' },
        { caption: 'walkthroughQrReview', alt: 'walkthroughAltQrArgentinaReview' },
        { caption: 'walkthroughQrReceipt', alt: 'walkthroughAltQrArgentinaReceipt' },
    ],
    'pix-brazil': [
        { caption: 'walkthroughQrScan', alt: 'walkthroughAltPixScan' },
        { caption: 'walkthroughQrReview', alt: 'walkthroughAltPixReview' },
        { caption: 'walkthroughQrReceipt', alt: 'walkthroughAltPixReceipt' },
    ],
    'bank-accounts': [
        { caption: 'walkthroughBankChoose', alt: 'walkthroughAltBankChoose' },
        { caption: 'walkthroughBankShare', alt: 'walkthroughAltBankShare' },
        { caption: 'walkthroughBankReceive', alt: 'walkthroughAltBankReceive' },
    ],
}

/**
 * Three real app screens of one flow, for content pages. A swipeable strip on
 * phones, three columns from md.
 *
 * Usage in MDX:
 *   <AppWalkthrough flow="qr-argentina" />
 */
export function AppWalkthrough({ flow, title, locale = DEFAULT_LOCALE }: AppWalkthroughProps) {
    const screens = WALKTHROUGH_SCREENS[flow]
    if (!screens) return null

    const i18n = getTranslations(locale)
    const heading = title ?? i18n.walkthroughTitle
    const capturedOn = new Intl.DateTimeFormat(HREFLANG_MAP[locale], { dateStyle: 'long', timeZone: 'UTC' }).format(
        new Date(CAPTURED_ON)
    )
    // The bank screens show no exchange rate, so their note needs no date.
    const note = flow === 'bank-accounts' ? i18n.walkthroughNote : t(i18n.walkthroughNoteRates, { date: capturedOn })

    return (
        <section className="my-14 md:my-16">
            <h2
                className={`mx-auto mb-6 ${PROSE_WIDTH} px-6 text-heading-s text-foreground-primary md:px-4 md:text-heading-m`}
            >
                {heading}
            </h2>
            {/* a scrollable strip needs a tab stop, or a keyboard cannot reach steps 2 and 3 */}
            <div
                role="group"
                aria-label={heading}
                tabIndex={0}
                className="overflow-x-auto focus-visible:outline-[3px] focus-visible:-outline-offset-4 focus-visible:outline-action-focus focus-visible:outline-solid max-md:snap-x max-md:snap-mandatory"
            >
                <ol className="mx-auto flex w-max gap-4 px-6 pb-2 md:w-full md:max-w-[1280px] md:justify-center md:gap-8 md:px-4">
                    {STEPS[flow].map((step, i) => (
                        <li key={step.alt} className="w-[72vw] max-w-72 shrink-0 snap-center md:w-72 md:shrink">
                            <div className="mb-4 flex min-h-12 items-center gap-3">
                                <span
                                    aria-hidden
                                    className="flex size-10 shrink-0 items-center justify-center rounded-full bg-action-primary text-body-m-semibold"
                                >
                                    {i + 1}
                                </span>
                                <h3 className="text-heading-card text-foreground-primary">{i18n[step.caption]}</h3>
                            </div>
                            {/* `interactive` without a label drops the frame's own role, so the image's alt is read */}
                            <PhoneFrame interactive className="max-w-none" screenClassName="block p-0">
                                <Image
                                    src={screens[i][locale]}
                                    alt={i18n[step.alt]}
                                    sizes="(min-width: 768px) 264px, 66vw"
                                    loading="lazy"
                                    className="block h-auto w-full"
                                />
                            </PhoneFrame>
                        </li>
                    ))}
                </ol>
            </div>
            <p className={`mx-auto mt-6 ${PROSE_WIDTH} px-6 text-body-s break-words text-foreground-secondary md:px-4`}>
                {note}
                {flow === 'pix-brazil' && ` ${i18n.walkthroughNotePix}`}
            </p>
        </section>
    )
}
