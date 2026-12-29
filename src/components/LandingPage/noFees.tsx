'use client'

import gotItHand from '@/assets/illustrations/got-it-hand.svg'
import gotItHandFlipped from '@/assets/illustrations/got-it-hand-flipped.svg'
import scribbleCircle from '@/assets/illustrations/scribble-circle.svg'
import Star from '@/assets/illustrations/star.svg'
import Image from 'next/image'
import ExchangeRateWidget from '../Global/ExchangeRateWidget'
import { useRouter } from 'next/navigation'
import { Band } from '@/components/Marketing/StarLp/Band'
import { PopIn } from '@/components/Marketing/StarLp/PopIn'
import { KnerdTitle } from '@/components/Marketing/StarLp/KnerdTitle'
import { PROSE_WIDTH } from '@/components/Marketing/constants'
import { ContextualLinks } from './ContextualLinks'
import { AnimateOnView } from '@/components/Global/AnimateOnView'
import { CloudsCss } from './CloudsCss'
import type { NoFeesStrings } from './landingStrings'
import type { NoFeesHrefs } from './landingContentHrefs'
import { useAppModal } from '@/components/Migration/AppModalProvider'
import { MIGRATION_SURFACES } from '@/constants/migration.consts'

export function NoFees({
    className,
    strings,
    contentHrefs,
}: {
    className?: string
    strings: NoFeesStrings
    contentHrefs: NoFeesHrefs
}) {
    const router = useRouter()
    const interceptAppCta = useAppModal()

    // The scribble circles the closing word of the line, so each catalog picks
    // what gets circled just by putting that word last.
    const lastSpace = strings.reallyZero.lastIndexOf(' ')
    const reallyZeroLead = lastSpace === -1 ? '' : strings.reallyZero.slice(0, lastSpace + 1)
    const reallyZeroCircled = lastSpace === -1 ? strings.reallyZero : strings.reallyZero.slice(lastSpace + 1)

    /*
     * Session is read from the cookie rather than AuthProvider: that context is
     * the only thing that kept react-query mounted on the
     * marketing site. Native keeps its token outside cookies, but the landing
     * page there is a bootstrap shell that redirects away before this matters.
     */
    const handleCtaAction = async (sourceCurrency: string, destinationCurrency: string) => {
        // During migration, this CTA downloads the app without a preset send destination.
        if (interceptAppCta(MIGRATION_SURFACES.LANDING_RATES, 'rates')) return

        const signedIn = typeof document !== 'undefined' && /(^|;\s*)jwt-token=/.test(document.cookie)
        if (!signedIn) {
            router.push('/setup')
            return
        }
        const { resolveExchangeCtaRoute } = await import('./exchangeCtaRoute')
        router.push(await resolveExchangeCtaRoute(sourceCurrency, destinationCurrency))
    }

    return (
        <Band ground="sky" id="no-fees" className={className}>
            {/* CSS keyframes rather than framer-motion: these loop forever, and a
                perpetual rAF loop on the main thread was the landing page's single
                largest blocking cost. transform animations run on the compositor. */}
            <CloudsCss
                clouds={[
                    { top: '20%', width: 200, speed: '37s', direction: 'ltr' },
                    { top: '60%', width: 220, speed: '33s', direction: 'rtl' },
                ]}
            />

            <div className={`relative mx-auto w-full ${PROSE_WIDTH} text-center`}>
                {/* Animated stars */}
                <AnimateOnView className="absolute -top-12 -right-36" y="20px" x="5px" rotate="22deg" delay="0.2s">
                    <Image src={Star} alt="Floating Star" width={50} height={50} />
                </AnimateOnView>
                <AnimateOnView className="absolute top-30 -right-58" y="28px" x="-5px" rotate="-17deg" delay="0.4s">
                    <Image src={Star} alt="Floating Star" width={50} height={50} />
                </AnimateOnView>
                <AnimateOnView
                    className="absolute -top-16 -right-0 md:top-58"
                    y="20px"
                    x="5px"
                    rotate="22deg"
                    delay="0.6s"
                >
                    <Image src={Star} alt="Floating Star" width={50} height={50} />
                </AnimateOnView>
                <AnimateOnView className="absolute -top-20 -left-36" y="15px" x="-5px" rotate="-7deg" delay="0.8s">
                    <Image src={Star} alt="Floating Star" width={50} height={50} />
                </AnimateOnView>
                <AnimateOnView className="absolute -bottom-6 -left-10" y="25px" x="-5px" rotate="-5deg" delay="1.0s">
                    <Image src={Star} alt="Floating Star" width={50} height={50} />
                </AnimateOnView>

                {/* h2: the home hero owns the page's one h1. One word in Knerd (Konrad, round 2:
                    "ZERO" instead of "Zero transfer fees"); screen readers and heading lists
                    still hear what is zero. */}
                <h2 className="mb-4 md:mb-6">
                    <PopIn as="span" className="inline-block">
                        <KnerdTitle text={strings.zeroFees} size="display" />
                    </PopIn>
                    <span className="sr-only"> {strings.zeroFeesSr}</span>
                </h2>

                {/* Was a single SVG with the copy baked into vector paths — the
                    lettering is real text now so it localizes; only the doodles
                    stay as art, positioned in em so they track the lettering
                    size. */}
                {/* below xs the line takes the long-word headline step, so
                    es/pt keep the 390 proportion (headline = this line) */}
                <div className="mx-auto mb-1 w-full max-w-xs md:max-w-md">
                    <div className="font-roboto-flex-extrabold text-heading-m text-balance text-foreground-primary xs:text-headingSmall">
                        <p>
                            {reallyZeroLead}
                            {/* inline-block margins open the line box to the scribble's reach,
                                so the circle clears the words above and below when the line wraps;
                                the left one clears the word before it */}
                            <span className="relative my-[0.27em] ml-[0.2em] inline-block">
                                {reallyZeroCircled}
                                <Image
                                    src={scribbleCircle}
                                    alt=""
                                    aria-hidden
                                    className="pointer-events-none absolute -top-[0.23em] -left-[0.27em] h-[1.54em] w-[calc(100%+0.52em)] max-w-none"
                                />
                            </span>
                        </p>
                        <p className="flex items-center justify-center gap-[0.19em]">
                            <PopIn as="span" className="inline-block w-[0.887em] shrink-0">
                                <Image src={gotItHand} alt="" aria-hidden className="w-full" />
                            </PopIn>
                            <span>{strings.noHiddenFees}</span>
                            <PopIn as="span" className="inline-block w-[0.887em] shrink-0">
                                <Image src={gotItHandFlipped} alt="" aria-hidden className="w-full" />
                            </PopIn>
                        </p>
                    </div>
                </div>

                <ExchangeRateWidget
                    ctaIcon="arrow-up-right"
                    ctaLabel={strings.sendMoney}
                    ctaAction={handleCtaAction}
                    labels={strings.exchange}
                    restrictToRoutable
                />

                <ContextualLinks
                    className="mt-6"
                    label={strings.seeMarkupOn}
                    links={[
                        // the route is `peanut-vs-<slug>` — generateStaticParams builds
                        // no bare-slug page, so the short form 404s
                        { label: 'Wise', href: contentHrefs.wiseComparison },
                        { label: 'PayPal', href: contentHrefs.paypalComparison },
                    ]}
                />
            </div>
        </Band>
    )
}
