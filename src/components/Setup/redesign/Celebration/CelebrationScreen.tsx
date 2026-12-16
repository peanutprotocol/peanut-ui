'use client'

import { useContext, useEffect } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Loading from '@/components/Global/Loading'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { NameChip } from '@/components/Setup/redesign/shell/NameChip'
import { SetupScreen } from '@/components/Setup/redesign/shell/SetupScreen'
import { useRemindLater } from '@/components/Setup/redesign/VerifyStart/useRemindLater'
import { useAuth } from '@/context/authContext'
import { useSetupFlowContext } from '@/features/setup/SetupFlowContext'
import { useSignupControl } from '@/features/setup/useSignupControl'
import { isProviderVerified } from '@/features/kyc-features/providerVerified'
import {
    paperworkVerificationPlanQuery,
    prefetchPaperworkVerification,
} from '@/features/paperwork-verification/usePaperworkVerificationStart'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useAccountSetup } from '@/hooks/useAccountSetup'
import { twMerge } from '@/utils/tw'
import { CelebrationArt } from './CelebrationArt'
import { useCelebrationRedirect } from './useCelebrationRedirect'
import { useCelebrationVerify } from './useCelebrationVerify'
import { useCelebrationVerifyCta } from './useCelebrationVerifyCta'

/**
 * 12 Celebration (step `advantage-control` after sign-up completes): full pink stage, the whistling peanut, the
 * account's name, and where the app goes next. It leaves on its own after 4.5 s. A sign-up that started from a
 * claim link says it goes back to the link (`claim-link`); the redirect itself is dev's. Contract P4 § 5.
 * A default sign-up may instead get buttons (`buttons`, signup v7, Konrad's counterproposal): the same copy, and in
 * place of the wait a white "Verify identity · 3 min" (the pink primary would vanish on pink) that opens the one verify
 * screen (Verify start on /verify, as Home's Verify row does), and a "Remind me later" link to Home that schedules
 * tomorrow morning's reminder (useRemindLater).
 */
export function CelebrationScreen({ quiet = false }: { quiet?: boolean }) {
    const t = useTranslations('setupRedesign.done')
    const tStart = useTranslations('setupRedesign.verifyStart')
    const { signupCompleted, signupEntryFlow, username: draftUsername } = useSetupFlowContext()
    const { user } = useAuth()
    const { capabilities } = useCapabilities()
    const { handleRedirect } = useAccountSetup()
    const { track } = useSignupControl()
    const queryClient = useContext(QueryClientContext)
    const eligible = useCelebrationVerifyCta(signupCompleted)
    // the gate before the id check: no verify identity here; after the wait the gate's own screen follows (/verify)
    const gated = eligible && user?.kycDepositGate?.required === true
    const buttons = eligible && !gated
    const verify = useCelebrationVerify()
    const remindLater = useRemindLater()
    // a quiet exit never shows the buttons, so it never holds the redirect for them
    useCelebrationRedirect(signupCompleted, buttons && !quiet, quiet, gated && !quiet ? '/verify' : undefined)

    const userId = user?.user.userId
    useEffect(() => {
        if (process.env.NODE_ENV === 'development') return
        if (!buttons || quiet || !userId || !queryClient) return
        // warm the exact keys cachedLoad reads on /verify so tapping verify opens without a cold loader
        void queryClient.prefetchQuery(paperworkVerificationPlanQuery(userId)).catch(() => {})
        prefetchPaperworkVerification(queryClient, userId)
    }, [buttons, quiet, userId, queryClient])

    if (!signupCompleted) return null
    // Confirm later: the account is not confirmed yet, so leave at once without the party
    if (quiet) return <Loading />
    const claim = signupEntryFlow === 'claim'
    const state = claim ? 'claim-link' : buttons ? 'buttons' : 'default'
    const username = user?.user.username || draftUsername

    return (
        <>
            <SetupScreen
                ground="pink"
                stage="full"
                artTop={104}
                smScale={0.67}
                // scale 1 on a standard phone, as the mock: the fit would shrink the art by the bottom safe area
                artBesideTitle
                chrome={{ back: false, dots: false, lang: false }}
                art={<CelebrationArt claim={claim} footer={buttons} />}
                footer={
                    buttons
                        ? {
                              primary: {
                                  label: tStart('verifyNow'),
                                  variant: 'secondary',
                                  loading: verify.starting,
                                  onClick: () => {
                                      if (verify.starting) return
                                      track('celebration-verify-now', 'tap')
                                      void verify.start()
                                  },
                                  testId: 'setup-redesign-celebration-verify-now',
                              },
                              slot: (
                                  <LinkButton
                                      onClick={() => {
                                          track('celebration-remind-later', 'tap')
                                          void remindLater()
                                          handleRedirect({ isNewAccount: true })
                                      }}
                                  >
                                      {tStart('remindLater')}
                                  </LinkButton>
                              ),
                          }
                        : null
                }
                state={state}
                stageCopy={
                    // anchored to the bottom so a longer headline grows upward. The mock measures 40 px (80 px after a claim
                    // link) from the phone's bottom edge, home bar included; the shell ends above the bottom safe area.
                    // With the buttons the footer holds them, and the copy ends 16 px above it.
                    <div
                        className={twMerge(
                            'pointer-events-none absolute inset-x-[var(--sr-gutter)] flex flex-col items-center text-center',
                            buttons
                                ? 'bottom-[calc(100%-var(--sr-footer-top,100%)+1rem)]'
                                : claim
                                  ? 'bottom-[max(0px,calc(5rem-var(--safe-bottom)))] signup-sm:bottom-10'
                                  : 'bottom-[max(0px,calc(2.5rem-var(--safe-bottom)))] signup-sm:bottom-4'
                        )}
                        data-testid="setup-redesign-celebration"
                        data-setup-state={state}
                    >
                        <h1 className="text-heading-l text-balance signup-sm:text-heading-s">
                            {t(claim || gated ? 'claimTitle' : 'title')}
                        </h1>
                        {username && (
                            <NameChip
                                username={username}
                                verified={isProviderVerified(capabilities.features)}
                                className={claim ? 'mt-2' : 'mt-4'}
                            />
                        )}
                        <p
                            // ds text tokens stay outside twMerge: it reads them as colours and drops the size. Mock .sub: 16/26, 14/20 small
                            className={`text-body-m leading-[1.625rem] text-foreground-primary signup-sm:text-body-s signup-sm:leading-5 ${twMerge('mt-2.5 signup-sm:mt-2', !claim && 'mt-4')}`}
                        >
                            {t(claim || gated ? 'claimSub' : 'sub')}
                        </p>
                        {!buttons && (
                            // a div, not a p: the spinner is a div, and a p cannot hold one
                            <div className="mt-4 flex h-9 items-center justify-center gap-2 text-body-s text-foreground-over-color-secondary signup-sm:mt-2.5">
                                <Loading className="size-4 flex-none" />
                                <span>{t(claim ? 'claimGoing' : 'going')}</span>
                            </div>
                        )}
                    </div>
                }
            />
            {verify.modals}
            <SumsubKycModals flow={verify.kycFlow} />
        </>
    )
}
