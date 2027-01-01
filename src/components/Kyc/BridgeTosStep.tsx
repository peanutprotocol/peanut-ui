'use client'

import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import ActionModal from '@/components/Global/ActionModal'
import IframeWrapper, { type IframeCloseSource } from '@/components/Global/IframeWrapper'
import { type IconName } from '@/components/Global/Icons/Icon'
import { getBridgeTosLink } from '@/app/actions/users'
import { USER } from '@/constants/query.consts'
import { useAuth } from '@/context/authContext'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { useOptionalQueryClient } from '@/hooks/useOptionalQueryClient'
import { resolveBridgeTosClose } from '@/hooks/useMultiPhaseKycFlow'
import { useBridgeProviderId } from '@/hooks/useBridgeProviderId'
import { markBridgeTosAccepted } from '@/hooks/useBridgeTosAccepted'
import { BridgeTermsCard } from '@/components/Kyc/BridgeTermsCard'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import posthog from 'posthog-js'
import { useKycControl } from '@/features/paperwork-verification/analytics'

interface BridgeTosStepProps {
    visible: boolean
    country?: string
    /** Exact `accept-tos` action key being completed (e.g. `accept-tos` vs `accept-tos:sepa`). */
    actionKey?: string
    /** Fires as soon as Bridge confirms the signature, even if capabilities have not flipped yet. */
    onAccepted?: () => void
    onComplete: (acceptedActionKey: string | undefined) => void
    onSkip: () => void
}

// shown immediately after sumsub kyc approval when bridge rails need ToS acceptance.
// displays a prompt that names the account provider and links its terms, then
// opens the bridge ToS iframe. The prompt accepts nothing: the user accepts on
// Bridge's page. The `tos_acceptance_link` endpoint serves the terms the
// customer still owes (base or SEPA v2), so the prompt is the same for both.
export const BridgeTosStep = ({ visible, country, actionKey, onAccepted, onComplete, onSkip }: BridgeTosStepProps) => {
    const { track } = useKycControl('tos', 'kyc_legacy')
    const t = useTranslations('kyc')
    const tCommon = useTranslations('common')
    const { fetchUser, user } = useAuth()
    const queryClient = useOptionalQueryClient()
    const providerId = useBridgeProviderId()
    const [showIframe, setShowIframe] = useState(false)
    const [tosLink, setTosLink] = useState<string | null>(null)
    const [isLoading, setIsLoading] = useState(false)
    const [isConfirming, setIsConfirming] = useState(false)
    const [error, setError] = useState<string | null>(null)
    // a confirm that failed retries as a confirm: the closed page may hold a signature
    const [failedConfirm, setFailedConfirm] = useState<Exclude<IframeCloseSource, 'manual'> | null>(null)
    const [signed, setSigned] = useState(false)
    const openPage = useRef(false)
    const confirming = useRef(false)
    const lifetime = useRef(0)
    // Capture the exact accept-tos action key before an attempt starts and freeze it while the page is open or
    // confirming, so a live `/users/me` refresh advancing to another terms variant (e.g. SEPA v2) neither cancels
    // the in-flight confirmation nor marks the new key as accepted.
    const activeActionKey = useRef<string | undefined>(actionKey)
    if (!openPage.current && !confirming.current && !signed && !failedConfirm) activeActionKey.current = actionKey

    // The profile refresh in `confirm` renders the parent again: its callbacks from before still see the old gate.
    const callbacks = useRef({ onAccepted, onComplete })
    useLayoutEffect(() => {
        callbacks.current = { onAccepted, onComplete }
    })

    // reset state when step is hidden
    useEffect(() => {
        openPage.current = false
        confirming.current = false
        activeActionKey.current = actionKey
        setSigned(false)
        setShowIframe(false)
        setIsConfirming(false)
        setIsLoading(false)
        setTosLink(null)
        setError(null)
        setFailedConfirm(null)
        return () => {
            lifetime.current += 1
        }
        // Only reset when the step hides or switches country/user — never on a live actionKey refresh mid-attempt.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, country, user?.user?.userId])

    const confirm = useCallback(
        async (source: Exclude<IframeCloseSource, 'manual'>) => {
            if (confirming.current) return
            const generation = lifetime.current
            const attemptActionKey = activeActionKey.current
            confirming.current = true
            setIsConfirming(true)
            try {
                const outcome = await resolveBridgeTosClose(fetchUser, source, country)
                if (generation !== lifetime.current) return
                // `unconfirmed`: Bridge has the signature and the account still asks for terms
                // (TASK-24909). Another terms page cannot change it, so the step ends as accepted.
                if (outcome === 'accepted' || outcome === 'unconfirmed') {
                    markBridgeTosAccepted(user?.user?.userId, attemptActionKey)
                    void queryClient?.invalidateQueries({ queryKey: [USER] })
                    void queryClient?.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
                    // react-query tells its readers in a later task: let the refreshed profile render first
                    await new Promise((resolve) => setTimeout(resolve, 0))
                    if (generation !== lifetime.current) return
                    callbacks.current.onAccepted?.()
                    callbacks.current.onComplete(attemptActionKey)
                    return
                }
                // only a confirmed missing signature sends the next tap to a new terms page, also after the
                // page reported one: Bridge can still ask for other terms
                if (outcome === 'not-accepted') setSigned(false)
                setFailedConfirm(outcome === 'failed' ? source : null)
                setError(t(outcome === 'failed' ? 'bridgeTos.confirmError' : 'bridgeTos.notAcceptedYet'))
            } catch (error) {
                if (generation !== lifetime.current) return
                Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_confirm' } })
                setFailedConfirm(source)
                setError(t('bridgeTos.confirmError'))
            } finally {
                if (generation === lifetime.current) {
                    confirming.current = false
                    setIsConfirming(false)
                }
            }
        },
        [fetchUser, country, queryClient, t, user?.user?.userId]
    )

    const handleContinue = useCallback(async () => {
        track(error ? 'retry' : 'continue', 'tap')
        if (signed || failedConfirm) return confirm(failedConfirm ?? 'tos_accepted')
        const generation = lifetime.current
        setIsLoading(true)
        setError(null)

        try {
            const response = await getBridgeTosLink()
            if (generation !== lifetime.current) return

            if (response.error || !response.data?.tosLink) {
                // if we can't get the tos link (e.g. bridge customer not created yet),
                // skip this step — the activity feed will show a reminder later
                setError(response.error || t('bridgeTos.loadFailed'))
                return
            }

            setTosLink(response.data.tosLink)
            openPage.current = true
            setShowIframe(true)
            posthog.capture(ANALYTICS_EVENTS.KYC_TOS_OPENED)
        } catch (error) {
            if (generation !== lifetime.current) return
            Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_open' } })
            setError(t('bridgeTos.genericError'))
        } finally {
            if (generation === lifetime.current) setIsLoading(false)
        }
    }, [t, error, track, signed, failedConfirm, confirm])

    const handleIframeClose = useCallback(
        async (source: IframeCloseSource = 'manual') => {
            if (!openPage.current) return
            openPage.current = false
            setShowIframe(false)
            if (source === 'manual') {
                track('tos_page', 'dismiss')
                onSkip()
                return
            }
            if (source === 'tos_accepted') setSigned(true)
            await confirm(source)
        },
        [confirm, onSkip, track]
    )

    if (!visible) return null

    const busy = isLoading || isConfirming

    return (
        <>
            {/* confirmation modal — stays visible while confirming so the user sees progress instead of dead taps behind it */}
            <ActionModal
                visible={visible && !showIframe}
                preventClose={isConfirming}
                hideModalCloseButton={isConfirming}
                onClose={() => {
                    if (isConfirming) return
                    track('tos', 'dismiss')
                    onSkip()
                }}
                tone={error ? 'error' : 'info'}
                icon={error ? ('alert' as IconName) : ('badge' as IconName)}
                title={error ? t('bridgeTos.errorTitle') : t('bridgeTos.title')}
                description={error || t('bridgeTos.description')}
                content={error ? undefined : <BridgeTermsCard providerId={providerId} />}
                ctas={[
                    {
                        text: error ? tCommon('tryAgain') : tCommon('continue'),
                        onClick: handleContinue,
                        disabled: busy,
                        loading: busy,
                        variant: 'primary',
                        className: 'w-full',
                        shadowSize: '4',
                    },
                ]}
                tertiaryCta={{
                    text: t('bridgeTos.notNow'),
                    disabled: busy,
                    onClick: () => {
                        track('not_now', 'tap')
                        onSkip()
                    },
                }}
            />

            {tosLink && <IframeWrapper src={tosLink} visible={showIframe} onClose={handleIframeClose} />}
        </>
    )
}
