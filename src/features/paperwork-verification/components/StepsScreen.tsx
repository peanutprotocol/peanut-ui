'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Icon } from '@/components/Global/Icons/Icon'
import { NAV_CIRCLE_BUTTON_CLASSES } from '@/components/Global/NavHeader/navHeader.consts'
import { twMerge } from '@/utils/tw'
import { useInsetColor } from '../useInsetColor'
import { StepTimeline, type StepTimelineState } from './StepTimeline'
import { useKycControl } from '../analytics'

const SCREEN_HEIGHT = 'min-h-[calc(100dvh_-_var(--safe-top)_-_var(--safe-bottom))]'

type StepKey = 'residence' | 'questions' | 'photo' | 'selfie' | 'review'
type StepRow = { key: StepKey; label: `steps.${StepKey}`; state: StepTimelineState }

/**
 * Loading, waiting for the review, or verified: one timeline of the four steps, its rows filled in as far as the
 * user got. Before the ID check the intro is Verify start (VerifyStartIntro), not this screen. A first-time
 * approval ends on the page after the ID check (`VerifiedPage`); `verified` is a reverification's end.
 */
export type StepsPhase = 'loading' | 'review' | 'verified'

// the rows while the server says which steps are left
const SKELETON_ROWS = 4
const skeleton = 'animate-pulse bg-foreground-primary/10 motion-reduce:animate-none'

const PHASE_COPY = {
    loading: {
        title: 'steps.title',
        note: null,
        cta: 'continue',
        testId: 'verify-steps-continue',
        screenId: 'steps-overview',
        control: 'continue',
    },
    review: {
        title: 'steps.title',
        note: 'review.description',
        cta: 'review.cta',
        testId: 'verify-review-home',
        screenId: 'id-checking',
        control: 'home',
    },
    verified: {
        title: 'steps.title',
        note: 'steps.verifiedNote',
        cta: 'continue',
        testId: 'verify-verified-payments',
        screenId: 'id-confirmed',
        control: 'set_up_payments',
    },
} as const

// every step the user acts on is done; in review the review itself is the step in progress, so the timeline
// does not say "Done" while the note says "in review" (Release 171 UX audit R4, as production showed it)
const stepRows = (phase: 'review' | 'verified', hasQuestions: boolean): StepRow[] => [
    ...(['residence', ...(hasQuestions ? (['questions'] as const) : []), 'photo', 'selfie'] as const).map(
        (key): StepRow => ({ key, label: `steps.${key}`, state: 'done' })
    ),
    ...(phase === 'review' ? [{ key: 'review', label: 'steps.review', state: 'current' } as const] : []),
]

/**
 * Where the user is on the way to verified: the questions show only when the
 * features ask any. `loading` is every visit's first frame while the server
 * says which steps are left: the screen with its rows still to fill. After the
 * selfie the same timeline waits on the review.
 */
export function StepsScreen({
    phase,
    hasQuestions = true,
    note,
    title,
    cta,
    onBack,
    onContinue,
}: {
    phase: StepsPhase
    hasQuestions?: boolean
    /** in place of the phase's note */
    note?: string
    title?: string
    cta?: string
    onBack: () => void
    onContinue?: () => void
}) {
    const t = useTranslations('kyc.paperworkVerification')
    useInsetColor(false)
    const loading = phase === 'loading'
    const rows = loading ? [] : stepRows(phase, hasQuestions)
    const copy = PHASE_COPY[phase]
    const control = useKycControl(copy.screenId)
    const noteText = note ?? (copy.note ? t(copy.note) : null)
    return (
        <div className={twMerge('flex w-full flex-col bg-background-page px-6 pt-4 pb-6', SCREEN_HEIGHT)}>
            <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-center gap-x-6">
                <Button
                    variant="ghost"
                    onClick={() => {
                        control.track('back', 'tap')
                        onBack()
                    }}
                    className={NAV_CIRCLE_BUTTON_CLASSES}
                    aria-label={t('back')}
                    data-testid="verify-back"
                >
                    <Icon name="chevron-up" size={20} className="-rotate-90" />
                </Button>
                <h1 className="text-center text-heading-xs tracking-[-0.3px] whitespace-pre-line text-foreground-primary">
                    {title ?? t(copy.title)}
                </h1>
                <span />
            </div>
            {noteText && (
                <p className="mt-3 text-center text-body-s text-foreground-secondary" data-testid="verify-steps-note">
                    {noteText}
                </p>
            )}
            {loading ? (
                <ol aria-hidden className="mt-10 flex flex-col" data-testid="verify-steps-loading">
                    {Array.from({ length: SKELETON_ROWS }, (_, index) => (
                        <li
                            key={index}
                            className="relative grid min-h-[4.625rem] grid-cols-[2rem_minmax(0,1fr)] gap-x-4 pb-6 last:min-h-8 last:pb-0"
                        >
                            {index < SKELETON_ROWS - 1 && (
                                <span className="absolute top-8 bottom-0 left-[15.5px] w-px bg-border-subtle" />
                            )}
                            <span className={twMerge('relative z-10 size-8 rounded-full', skeleton)} />
                            <span className="flex h-8 items-center">
                                <span className={twMerge('h-4 rounded-full', skeleton, index % 2 ? 'w-36' : 'w-52')} />
                            </span>
                        </li>
                    ))}
                </ol>
            ) : (
                <StepTimeline
                    rows={rows.map((row) => ({ ...row, label: t(row.label) }))}
                    doneLabel={t('steps.done')}
                    spinCurrent={phase === 'review'}
                    className="mt-10"
                    testId="verify-steps"
                    phase={phase}
                />
            )}
            <div className="mt-auto flex flex-col gap-4 pt-8">
                <Button
                    shadowSize="4"
                    className="w-full"
                    onClick={() => {
                        control.track(cta ? 'follow_up' : copy.control, 'tap')
                        onContinue?.()
                    }}
                    disabled={loading || !onContinue}
                    data-testid={copy.testId}
                >
                    {cta ?? t(copy.cta)}
                </Button>
            </div>
        </div>
    )
}
