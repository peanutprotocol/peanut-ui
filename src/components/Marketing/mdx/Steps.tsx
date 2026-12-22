import { Children, isValidElement, type ReactNode } from 'react'
import { Steps as StepsCards } from '@/components/Marketing/Steps'
import { JsonLd } from '@/components/Marketing/JsonLd'
import { extractText } from './mdx.utils'
import { CloudsCss } from '@/components/LandingPage/CloudsCss'
import { Stars } from './Stars'
import { getTranslations } from '@/i18n'
import { DEFAULT_LOCALE, type Locale } from '@/i18n/types'
import { BASE_URL } from '@/constants/general.consts'
import { PROSE_WIDTH } from '../constants'

interface StepProps {
    title: string
    children: ReactNode
}

/** Individual step. Used as a child of <Steps>. */
export function Step({ title, children }: StepProps) {
    return <div data-title={title}>{children}</div>
}

interface StepsProps {
    title?: string
    /** Injected by createMdxComponents — never authored in MDX. */
    locale?: Locale
    children: ReactNode
}

const stepsClouds = [
    { top: '15%', width: 160, speed: '40s', direction: 'ltr' as const },
    { top: '60%', width: 140, speed: '34s', direction: 'rtl' as const },
    { top: '85%', width: 120, speed: '46s', direction: 'ltr' as const, delay: '6s' },
]

/**
 * MDX Steps component. Full-bleed yellow section with numbered step cards,
 * clouds, and HowTo JSON-LD. Matches LP styling.
 *
 * Usage in MDX:
 *   <Steps title="How It Works">
 *   <Step title="Sign up">Create a Peanut account...</Step>
 *   <Step title="Deposit">Send stablecoins or bank transfer.</Step>
 *   </Steps>
 */
export function Steps({ title, children, locale = DEFAULT_LOCALE }: StepsProps) {
    const heading = title ?? getTranslations(locale).howItWorks
    const steps: Array<{ title: string; description: string }> = []

    Children.forEach(children, (child) => {
        if (!isValidElement(child)) return
        if (child.type === Step || child.props?.title) {
            steps.push({
                title: child.props.title,
                description: extractText(child.props.children),
            })
        }
    })

    if (steps.length === 0) return null

    const baseUrl = BASE_URL || 'https://peanut.me'
    const howToSchema = {
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        name: heading,
        inLanguage: locale,
        publisher: { '@id': `${baseUrl}/#organization` },
        step: steps.map((step, i) => ({
            '@type': 'HowToStep',
            position: i + 1,
            name: step.title,
            text: step.description || step.title,
        })),
    }

    return (
        <section className="relative px-6 py-16 md:px-4 md:py-24">
            {/* the yellow band is its own layer so it runs the full width of the
                viewport even inside a narrow column (blog posts render this MDX
                in the 640px prose column). the clouds and stars ride the band.
                100vw overshoots by the scrollbar width — the marketing layout
                clips the x axis, so the page never scrolls sideways. */}
            <div className="absolute inset-y-0 left-1/2 z-0 w-[100vw] -translate-x-1/2 overflow-hidden bg-background-accent-yellow">
                <CloudsCss clouds={stepsClouds} />
                <Stars />
            </div>
            <div className={`relative z-10 mx-auto ${PROSE_WIDTH}`}>
                <h2 className="mb-8 text-heading-l md:text-heading-xl">{heading}</h2>
                <StepsCards steps={steps} />
            </div>
            <JsonLd data={howToSchema} />
        </section>
    )
}
