import type { ReactNode } from 'react'
import { Icon } from '@/components/Global/Icons/Icon'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { MARKETING_BAND_PADDING, PROSE_WIDTH } from '@/constants/layout.consts'

export type FAQsProps = {
    heading: string
    /** Translated label for the per-question "learn more" link. Without it the
     *  link is not rendered — there is no English fallback to leak. */
    learnMoreLabel?: string
    questions: Array<{
        id: string
        question: string
        answer: string
        /** Rich JSX answer body — rendered instead of `answer`, which still feeds SEO schemas */
        answerContent?: ReactNode
        redirectUrl?: string
        redirectText?: string
        calModal?: boolean
        /** Article that answers this question in full. Renders a "learn more" link under the answer. */
        learnMoreHref?: string
    }>
    /** Set when the panel sits inside a page's content column (marketing
     *  pages): the caller owns width and side padding, and the panel drops the
     *  band's own padding. The look is the same flat heading + ruled list. */
    inline?: boolean
}

function linkifyText(text: string) {
    const markdownLinkRegex = /\[([^\]]+)\]\(([^\s)]+)\)/g
    const parts: (string | JSX.Element)[] = []
    let lastIndex = 0
    let match: RegExpExecArray | null

    while ((match = markdownLinkRegex.exec(text)) !== null) {
        if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index))
        const isExternal = match[2].startsWith('http')
        parts.push(
            <a
                key={match.index}
                href={match[2]}
                {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className="text-foreground-primary underline hover:text-action-ghost-press"
            >
                {match[1]}
            </a>
        )
        lastIndex = match.index + match[0].length
    }
    if (lastIndex < text.length) parts.push(text.slice(lastIndex))
    return parts
}

export function FAQsPanel({ heading, questions, learnMoreLabel, inline = false }: FAQsProps) {
    return (
        // drift fix: was near-miss hex — snapped to the page-background token
        <section
            className={
                // inline: the prose block above sets the gap (its own bottom margin:
                // 16 under an h2, 24 under a paragraph). pt-3 only keeps overflow-hidden
                // from cutting Chinese glyphs, which rise above the heading's line box.
                inline
                    ? 'relative overflow-hidden pt-3 pb-12 text-foreground-primary'
                    : `relative overflow-hidden bg-background-page text-foreground-primary ${MARKETING_BAND_PADDING}`
            }
        >
            <div className={`mx-auto ${PROSE_WIDTH}`}>
                {/* the one marketing FAQ heading pair: headingSmall 42 → headingMedium 80.
                    The old inline step-down existed for long localized
                    headings (TASK-22366); the copy is "FAQ." everywhere now, so it fits
                    every column at headingSmall. */}
                <h2 className="font-roboto-flex-extrabold text-headingSmall font-extraBlack uppercase md:text-headingMedium">
                    {heading}
                </h2>
                <div className="mt-10 border-y-2 border-border-default">
                    {questions.map((faq, idx) => (
                        <details key={faq.id} className={`group ${idx > 0 ? 'border-t-2 border-border-default' : ''}`}>
                            {/* native details/summary, deliberately not the DS
                                Accordion: radix unmounts closed content, and
                                these answers must stay in the server HTML for
                                search on ~700 pages. The row's vertical padding
                                sits on the summary so the whole row is the tap
                                target. */}
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-4 text-heading-card uppercase focus-visible:outline-[3px] focus-visible:outline-offset-[-3px] focus-visible:outline-action-focus focus-visible:outline-solid md:text-heading-xs [&::-webkit-details-marker]:hidden">
                                <span>{faq.question}</span>
                                <Icon
                                    name="plus"
                                    size={20}
                                    className="shrink-0 transition-transform duration-fast group-open:rotate-45"
                                />
                            </summary>
                            <div className="pb-4 text-body-l text-foreground-primary">
                                {faq.answerContent ?? <p className="whitespace-pre-line">{linkifyText(faq.answer)}</p>}
                                {/* english-only label, and latent: nothing sets calModal
                                    today. cal.com binds [data-cal-link] on any element,
                                    so a button keeps the behaviour and is keyboard
                                    reachable — the hrefless anchor was neither focusable
                                    nor exposed as a link. */}
                                {faq.calModal && (
                                    <button
                                        type="button"
                                        data-cal-link="kkonrad+hugo0/15min?duration=30"
                                        data-cal-config='{"layout":"month_view"}'
                                        className="cursor-pointer underline"
                                    >
                                        Let&apos;s talk!
                                    </button>
                                )}
                                {faq.redirectUrl && faq.redirectText && (
                                    <a
                                        href={faq.redirectUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-foreground-primary underline"
                                    >
                                        {faq.redirectText}
                                    </a>
                                )}
                                {faq.learnMoreHref && learnMoreLabel && (
                                    <p className="mt-4 text-right">
                                        <LinkButton href={faq.learnMoreHref} icon>
                                            {learnMoreLabel}
                                        </LinkButton>
                                    </p>
                                )}
                            </div>
                        </details>
                    ))}
                </div>
            </div>
        </section>
    )
}
