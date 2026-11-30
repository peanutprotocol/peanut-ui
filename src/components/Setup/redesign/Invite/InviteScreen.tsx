'use client'

import { motion } from 'framer-motion'
import { useFormatter, useTranslations } from 'next-intl'
import { useEffect, useId, useState } from 'react'
import { FieldError } from '@/components/0_Bruddle/FieldError'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Icon } from '@/components/Global/Icons/Icon'
import type { StepComponentProps } from '@/components/Setup/Setup.types'
import { SetupScreen } from '@/components/Setup/redesign/shell/SetupScreen'
import { useSetupShell } from '@/components/Setup/redesign/shell/SetupShellContext'
import { useShellDevice } from '@/components/Setup/redesign/shell/useShellDevice'
import {
    REFERRAL_V3_FRIEND_REWARD_USD,
    REFERRAL_V3_FRIEND_SPEND_USD,
    REFERRAL_V3_IOS_SHOWS_MONEY,
    REFERRAL_V3_OFFER_END,
} from '@/constants/referral-v3.consts'
import { setupCountrySuggestion } from '@/features/setup/country-signals'
import { showsReferralOfferLine } from '@/features/setup/referral-offer-line'
import { useSetupCountrySignals } from '@/features/setup/useSetupCountrySignals'
import { useSetupFlowContext } from '@/features/setup/SetupFlowContext'
import { useSignupControl } from '@/features/setup/useSignupControl'
import { type InviteStatus, useInviteStep } from '@/features/setup/useInviteStep'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { notifyHaptic } from '@/utils/haptics'
import { InviteArt } from './InviteArt'
import { InviteField } from './InviteField'
import { InviterSuggestions } from './InviterSuggestions'
import { SAMPLE_FRIEND_HANDLE } from './invite-art.consts'
import { CHIP_MARKERS, splitSuggestionLine } from './suggestion-line'
import { useInviterSuggestions } from './useInviterSuggestions'
import { SETUP_LEAD_CLASS } from '@/components/Setup/redesign/shell/shell.consts'

const MISS: readonly InviteStatus[] = ['not-found', 'self', 'check-failed']
const ERROR_KEY = { 'not-found': 'notFound', self: 'isSelf', 'check-failed': 'checkFailed' } as const

/**
 * 04 Invite (step `invite`): who invited you, before the account exists. Optional: Continue only after the
 * lookup finds the person; Skip works unless the field shows the inviter from the invite link. An invite link
 * prefills the field, names the inviter in the title and, where the offer runs, says the friend's offer
 * (referral v3, TASK-25479). Mock: scaffold screens/04-invite; contract: mono
 * _temp/signup-redesign/r2/r9/build/contract/P2.md. Behaviour lives in useInviteStep.
 */
export function InviteScreen(_props: StepComponentProps) {
    const t = useTranslations('setupRedesign')
    // ios shows points, not dollars (guess, konrad q4), unless the config says the money line may show there
    const tAppCopy = useAppTranslations('setupRedesign')
    const tOffer = REFERRAL_V3_IOS_SHOWS_MONEY ? t : tAppCopy
    const format = useFormatter()
    const { reducedMotion } = useSetupShell()
    const device = useShellDevice()
    const { username, residenceCountry } = useSetupFlowContext()
    const suggestedCountry = setupCountrySuggestion(useSetupCountrySignals())?.country ?? null
    const { track } = useSignupControl()
    const errorId = useId()
    const {
        draft,
        code,
        invitedCode,
        status,
        missConfirmed,
        canContinue,
        busy,
        onChange,
        onClear,
        onContinue,
        onSkip,
    } = useInviteStep()
    const suggestions = useInviterSuggestions(code, missConfirmed)
    const [foundBeat, setFoundBeat] = useState(0)
    const [missBeat, setMissBeat] = useState(0)

    const found = status === 'found'
    const missed = MISS.includes(status)
    const showsInviter = found && !!invitedCode && code === invitedCode
    // the residence answered earlier in sign-up comes first; the ip suggestion covers a skipped residence
    const showsOffer = !!invitedCode && showsReferralOfferLine(residenceCountry || suggestedCountry)

    // Found and miss are events: one beat each time the answer arrives, with its haptic.
    useEffect(() => {
        if (status === 'found') {
            setFoundBeat((n) => n + 1)
            notifyHaptic('success')
        } else if (MISS.includes(status)) {
            setMissBeat((n) => n + 1)
            notifyHaptic('error')
        }
    }, [status])

    const line = suggestions.length
        ? splitSuggestionLine(
              suggestions.length > 1
                  ? t('invite.suggestTwo', CHIP_MARKERS)
                  : t('invite.suggestOne', { a: CHIP_MARKERS.a })
          )
        : null
    // Small phones: the lead words move up beside the error line, so two chips fit the row under it.
    const liftLead = !!line && device === 'sm'

    return (
        <SetupScreen
            ground="sky"
            stage="std"
            artTop={212}
            smArtTop={236}
            state={busy ? 'continuing' : status}
            title={showsInviter ? t('invite.titleInvited', { name: code }) : t('invite.title')}
            art={
                <InviteArt
                    friendHandle={found ? code : SAMPLE_FRIEND_HANDLE}
                    ownHandle={username}
                    found={found}
                    missed={missed}
                    foundBeat={foundBeat}
                />
            }
            footer={{
                primary: {
                    label: t('common.continue'),
                    disabled: !canContinue,
                    loading: busy,
                    onClick: () => void onContinue(),
                },
                slot: showsInviter ? undefined : (
                    <LinkButton onClick={onSkip} disabled={busy}>
                        {t('common.skip')}
                    </LinkButton>
                ),
            }}
        >
            <p className={SETUP_LEAD_CLASS}>
                {showsOffer
                    ? tOffer('invite.offer', {
                          spend: REFERRAL_V3_FRIEND_SPEND_USD,
                          reward: REFERRAL_V3_FRIEND_REWARD_USD,
                          end: format.dateTime(new Date(`${REFERRAL_V3_OFFER_END}T00:00:00Z`), {
                              day: 'numeric',
                              month: 'long',
                              timeZone: 'UTC',
                          }),
                      })
                    : t('invite.desc')}
            </p>
            <InviteField
                value={draft}
                status={status}
                foundHandle={found ? code : ''}
                label={t('invite.fieldLabel')}
                placeholder={t('invite.placeholder')}
                clearLabel={t('invite.clearAria')}
                errorId={errorId}
                missBeat={missBeat}
                foundBeat={foundBeat}
                reducedMotion={reducedMotion}
                onChange={onChange}
                onClear={onClear}
                // as the Continue button: only while it is on (review R2-10)
                onSubmit={() => {
                    if (canContinue) void onContinue()
                }}
            />
            <div className="mt-2 flex min-h-5 items-center text-body-xs" aria-live="polite">
                <motion.div
                    key={status}
                    className="flex items-center gap-1"
                    initial={found || missed ? { opacity: 0 } : false}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2, ease: 'linear' }}
                >
                    {found && (
                        <>
                            <span className="flex size-5 flex-none items-center justify-center rounded-full bg-background-icon-bubble-green text-foreground-inverse">
                                <Icon name="check" size={12} />
                            </span>
                            <span className="text-foreground-primary">{t('invite.found', { name: code })}</span>
                        </>
                    )}
                    {missed && (
                        <FieldError id={errorId}>
                            {t(`invite.${ERROR_KEY[status as keyof typeof ERROR_KEY]}`)}
                        </FieldError>
                    )}
                    {liftLead && <span className="text-foreground-secondary">{line.lead}</span>}
                </motion.div>
            </div>
            {line && (
                <InviterSuggestions
                    lead={liftLead ? '' : line.lead}
                    parts={line.parts}
                    names={suggestions}
                    onPick={(name, position) => {
                        track('inviter_suggestion', 'tap', String(position))
                        onChange(name)
                    }}
                />
            )}
        </SetupScreen>
    )
}
