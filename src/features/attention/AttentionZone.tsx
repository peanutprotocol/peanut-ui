'use client'

import { Component, Suspense, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import * as Sentry from '@sentry/nextjs'
import posthog from 'posthog-js'
import { useTranslations } from 'next-intl'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { REFERRAL_V3_IOS_SHOWS_MONEY } from '@/constants/referral-v3.consts'
import { rewardsShowMoney } from '@/features/rewards/v3/rewardsView'
import { recoverFromChunkError } from '@/utils/chunk-error-recovery'
import { useNativePlatform } from '@/utils/native-platform'
import { useAttentionOptional, type AttentionContextValue } from './AttentionProvider'
import { ZONE_SURFACES } from './zoneSurfaces'
import { AttentionFlowHost } from './surfaces/AttentionFlowHost'
import FriendOfferCard from './surfaces/zone/FriendOfferCard'
import { useSavedFriendOffer } from './surfaces/zone/savedFriendOffer'
import { friendOfferVersion, isFriendOfferSnoozed, snoozeFriendOffer } from './surfaces/zone/friendOfferSnooze'
import type { AskId } from './types'

/**
 * Home's one attention component: the to-do list until the first payment,
 * then the next-best action with rotation (decide.ts). While the to-do list
 * shows, only a more critical ask may replace it; the list comes back once
 * that ask is dealt with. Until /users/me answers (`isUserConfirmed`), the
 * card comes from the saved profile; it shows, but its buttons stay inactive
 * and it reports nothing. The friend offer card Home last showed is saved
 * too, so a cold start draws it at once instead of a late card.
 */
export function HomeAttention({ isUserConfirmed }: { isUserConfirmed: boolean }) {
    const attention = useAttentionOptional()
    // the manager crashed and its boundary renders the app without it: Home shows no card instead of crashing
    if (!attention) return null
    // flows a card starts (document upload, QR identity check, ToS) outlive the card: its verdict can flip mid-flow
    return (
        <AttentionFlowHost key={attention.state.userId ?? ''}>
            <ZoneHost attention={attention} isUserConfirmed={isUserConfirmed} />
        </AttentionFlowHost>
    )
}

function ZoneHost({ attention, isUserConfirmed }: { attention: AttentionContextValue; isUserConfirmed: boolean }) {
    const t = useTranslations('home.attention')
    const { decision, state, session, asks, openedZone, crashed, acted, action, dismissed, snoozed } = attention
    const { isIOSNative } = useNativePlatform()
    const [dismissedOfferVersion, setDismissedOfferVersion] = useState<string | null>(null)
    const [offerCrashed, setOfferCrashed] = useState(false)
    const { saved: savedOffer, save: saveOffer } = useSavedFriendOffer(state.userId)
    const pick = decision.zone
    const id = pick?.id ?? null
    const Surface = id ? ZONE_SURFACES[id] : undefined
    const pickTier = id ? asks.find((ask) => ask.id === id)?.tier : undefined
    const higherTierZoneSettled =
        session.settleDeadlinePassed ||
        !asks.some(
            (ask) =>
                ask.tier <= 2 &&
                ask.surfaces.includes('zone') &&
                (!ask.policy.surfaceWhen?.zone || ask.policy.surfaceWhen.zone(state)) &&
                decision.trace.verdicts[ask.id] === 'unknown'
        )
    // until GET /rewards answers, the card Home showed last time stands in for it
    const offerFromLive = state.myFriendOffer !== undefined
    const offer =
        rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY) && !state.rewardsOfferStopped && !offerCrashed
            ? ((offerFromLive ? state.myFriendOffer : savedOffer) ?? null)
            : null
    const offerVersion = offer ? friendOfferVersion(offer) : null
    const offerConfirmed = isUserConfirmed && offerFromLive
    // T1/T2 anchors (critical asks and the getting-started checklist) hold Home; wait until T1/T2 zone
    // verdicts settle (or deadline passes) so the friend offer never flashes over a loading checklist.
    // A saved card showed last time, so it holds the zone until a T1/T2 card is picked
    const showFriendOffer =
        state.route === 'home' &&
        (higherTierZoneSettled || !!savedOffer) &&
        !!offer &&
        !!offerVersion &&
        dismissedOfferVersion !== offerVersion &&
        !isFriendOfferSnoozed(state.userId, offerVersion, state.now) &&
        (!pick || (pickTier !== undefined && pickTier > 2))

    const warnedFor = useRef<AskId | null>(null)
    useEffect(() => {
        if (showFriendOffer || !id || Surface || warnedFor.current === id) return
        warnedFor.current = id
        Sentry.captureMessage(`attention: no zone surface registered for ${id}`, {
            level: 'error',
            tags: { feature: 'attention' },
        })
    }, [showFriendOffer, id, Surface])

    // the saved card follows the live decision: kept while the card shows, dropped once the zone settles without it
    const zoneSettled = offerConfirmed && higherTierZoneSettled && state.route === 'home'
    useEffect(() => {
        if (offerConfirmed && showFriendOffer) saveOffer(offer)
        else if (zoneSettled && !showFriendOffer) saveOffer(null)
    }, [offerConfirmed, zoneSettled, showFriendOffer, offer, saveOffer])

    const friendOfferShownFor = useRef<string | null>(null)
    useEffect(() => {
        if (!offerConfirmed || !showFriendOffer || !offerVersion || !state.userId) return
        const key = `${state.userId}:${offerVersion}`
        if (friendOfferShownFor.current === key) return
        friendOfferShownFor.current = key
        posthog.capture(ANALYTICS_EVENTS.ATTENTION_SHOWN, { ask: 'friend-offer', surface: 'zone', tier: 3 })
    }, [offerConfirmed, showFriendOffer, offerVersion, state.userId])

    useEffect(() => {
        if (isUserConfirmed && !showFriendOffer && id && Surface) openedZone(id)
    }, [isUserConfirmed, showFriendOffer, id, Surface, openedZone])

    if (showFriendOffer && offer && offerVersion) {
        return (
            <ZoneFrame label={t('label')} confirmed={offerConfirmed}>
                <ZoneBoundary
                    key={`${state.userId}:friend-offer`}
                    askId="rewards"
                    onCrash={() => setOfferCrashed(true)}
                >
                    <FriendOfferCard
                        offer={offer}
                        nowMs={state.now}
                        onActed={() =>
                            posthog.capture(ANALYTICS_EVENTS.ATTENTION_ACTED, {
                                ask: 'friend-offer',
                                surface: 'zone',
                                tier: 3,
                                settled: false,
                            })
                        }
                        onClose={() => {
                            posthog.capture(ANALYTICS_EVENTS.ATTENTION_SNOOZED, {
                                ask: 'friend-offer',
                                surface: 'zone',
                                tier: 3,
                            })
                            snoozeFriendOffer(state.userId, offerVersion, state.now)
                            setDismissedOfferVersion(offerVersion)
                            saveOffer(null)
                        }}
                    />
                </ZoneBoundary>
            </ZoneFrame>
        )
    }

    if (!id || !Surface || !pick) return null
    return (
        <ZoneFrame label={t('label')} confirmed={isUserConfirmed}>
            <ZoneBoundary key={`${state.userId}:${id}`} askId={id} onCrash={() => crashed(id, 'zone')}>
                <Suspense fallback={null}>
                    <Surface
                        askId={id}
                        mode={pick.mode}
                        onActed={() => acted(id, 'zone')}
                        onAction={(properties) => action(id, properties, 'zone')}
                        onDismissed={() => dismissed(id, 'zone')}
                        onSnoozed={(until) => snoozed(id, until, 'zone')}
                    />
                </Suspense>
            </ZoneBoundary>
        </ZoneFrame>
    )
}

/**
 * A card drawn from saved data may be out of date ("Under review", "3 of 4 done"), so it stays inert
 * until the live answer confirms it: no tap acts or dismisses on old data. It updates in place.
 */
function ZoneFrame({ label, confirmed, children }: { label: string; confirmed: boolean; children: ReactNode }) {
    return (
        <section
            aria-label={label}
            aria-busy={!confirmed || undefined}
            inert={!confirmed || undefined}
            data-testid="home-attention"
            className="flex flex-col gap-2"
        >
            {children}
        </section>
    )
}

export const AttentionZone = HomeAttention

/** A card that throws is skipped for this load, so the next candidate takes the zone. */
class ZoneBoundary extends Component<{ askId: AskId; onCrash: () => void; children: ReactNode }, { failed: boolean }> {
    state = { failed: false }
    static getDerivedStateFromError() {
        return { failed: true }
    }
    componentDidCatch(error: Error, info: ErrorInfo) {
        recoverFromChunkError(error)
        Sentry.captureException(error, {
            tags: { feature: 'attention', ask: this.props.askId },
            extra: { componentStack: info.componentStack },
        })
        this.props.onCrash()
    }
    render() {
        return this.state.failed ? null : this.props.children
    }
}
