import type { ScreenId } from '@/components/Setup/Setup.types'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import type { StoredRedirect } from '@/utils/general.utils'
import { isReturningDevice } from '@/utils/returning-device'
import posthog from 'posthog-js'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'

export const SIGNUP_FLOW_VERSION = 2

export type SignupEntryFlow = 'default' | 'add-money' | 'identity-verification' | 'card' | 'claim' | 'other'
export type SignupAnalyticsScreenId = ScreenId | 'account-ready' | 'setup-error' | 'unsupported-browser'
export type SignupNavigationType = 'initial' | 'forward' | 'back' | 'jump'
export type SignupControlAction = 'tap' | 'open' | 'dismiss' | 'select' | 'change' | 'error' | 'toggle'
/** The verify prelude reuses the residence and payment plan screens for older accounts. */
export type SetupHost = 'signup' | 'verify-prelude'

const PEANUT_ORIGIN = 'https://peanut.me'

const VERIFICATION_PAGES = [
    VERIFICATION_HREF,
    '/profile/accounts',
    '/profile/payments',
    '/profile/accounts-and-payments',
    '/profile/identity-verification',
]

/**
 * Converts redirect_uri into a low-cardinality acquisition branch. Keeping the
 * raw destination out of custom properties avoids IDs/query values fragmenting
 * dashboards while still preserving the signup intent needed by funnels.
 */
export function classifySignupEntryFlow(redirectUri: string | null): SignupEntryFlow {
    if (!redirectUri?.trim()) return 'default'

    let decoded = redirectUri.trim()
    try {
        decoded = decodeURIComponent(decoded)
    } catch {
        // URLSearchParams already decodes normal values. A malformed escape is
        // simply an unclassified destination, not a reason to break analytics.
    }

    try {
        const destination = new URL(decoded, PEANUT_ORIGIN)
        if (destination.origin !== PEANUT_ORIGIN) return 'other'

        const path = destination.pathname.replace(/\/+$/, '') || '/'
        if (path === '/' || path === '/home') return 'default'
        if (path === '/add-money' || path.startsWith('/add-money/')) return 'add-money'
        // The two pages the old one split into (2026-09-25) and both retired
        // URLs (redirect_uri values from old links/bookmarks still arrive with
        // them) bucket into the same stable analytics label.
        if (VERIFICATION_PAGES.some((page) => path === page || path.startsWith(`${page}/`))) {
            return 'identity-verification'
        }
        if (path === '/card' || path.startsWith('/card/')) return 'card'
        if (path === '/claim' || path.startsWith('/claim/')) return 'claim'
        return 'other'
    } catch {
        return 'other'
    }
}

/**
 * Resolves the immutable signup-entry category without consuming the post-auth
 * destination. An explicit redirect always wins. A stored session-end record
 * belongs to the previous account, while a legacy unclassified record remains
 * eligible during the redirect-v2 rollout for the same reason the post-auth
 * consumer still honours it.
 */
export function resolveSignupEntryFlow(
    explicitRedirectUri: string | null,
    storedRedirect: Pick<StoredRedirect, 'destination' | 'origin'> | null
): SignupEntryFlow {
    if (explicitRedirectUri !== null) return classifySignupEntryFlow(explicitRedirectUri)
    if (storedRedirect?.origin === 'session-end') return 'default'
    return classifySignupEntryFlow(storedRedirect?.destination ?? null)
}

export function signupAnalyticsContext(signupEntryFlow: SignupEntryFlow) {
    return {
        flow_version: SIGNUP_FLOW_VERSION,
        signup_entry_flow: signupEntryFlow,
        returning_device: isReturningDevice(),
    }
}

export function captureSignupStepViewed({
    screenId,
    stepIndex,
    totalSteps,
    navType,
    signupEntryFlow,
}: {
    screenId: SignupAnalyticsScreenId
    /** One-based index in the semantic signup flow. */
    stepIndex: number
    totalSteps: number
    navType: SignupNavigationType
    signupEntryFlow: SignupEntryFlow
}) {
    posthog.capture(ANALYTICS_EVENTS.SIGNUP_STEP_VIEWED, {
        screen_id: screenId,
        step_index: stepIndex,
        total_steps: totalSteps,
        nav_type: navType,
        ...signupAnalyticsContext(signupEntryFlow),
    })
}

export function captureSignupControlUsed({
    screenId,
    control,
    action,
    value,
    host,
    signupEntryFlow,
}: {
    screenId: SignupAnalyticsScreenId
    control: string
    action: SignupControlAction
    /** Low-cardinality only: an ISO code, a channel id, on/off or an error category. */
    value?: string
    host: SetupHost
    signupEntryFlow: SignupEntryFlow
}) {
    posthog.capture(ANALYTICS_EVENTS.CONTROL_USED, {
        flow: 'signup',
        screen_id: screenId,
        control,
        action,
        ...(value !== undefined && { value }),
        setup_host: host,
        ...signupAnalyticsContext(signupEntryFlow),
    })
}
