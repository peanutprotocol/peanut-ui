'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { USERNAME_MIN_LENGTH } from '@/constants/general.consts'
import { useAuth } from '@/context/authContext'
import { useSetupFlowContext } from '@/features/setup/SetupFlowContext'
import { useSignupControl } from '@/features/setup/useSignupControl'
import { useStashedInviteCode } from '@/features/setup/useStashedInviteCode'
import { useSetupFlow } from '@/hooks/useSetupFlow'
import { invitesApi } from '@/services/invites'
import { toInviteCode } from '@/utils/invite-code.utils'
import { toResidenceCountryCode } from '@/utils/residence-options'
import { EInviteType } from '@/services/services.types'
import {
    clearInvite,
    readInviteCode,
    readInviteIntent,
    readInviteSource,
    stashInvite,
    subscribeInviteStash,
} from '@/utils/invite-stash'
import { isIOSNative } from '@/utils/capacitor'
import { type ClipboardPasteResult, clipboardMayHoldHandoff, pasteClipboardHandoff } from '@/utils/deferred-link'

/** The lookup waits this long after the last edit (dev's ValidatedInput default). */
export const INVITE_CHECK_DEBOUNCE_MS = 750

/** Below the minimum username length the value counts as still changing: no lookup, no error. */
export const shouldCheckInviter = (value: string): boolean => toInviteCode(value).length >= USERNAME_MIN_LENGTH

/**
 * Where the inviter field stands. `typing` also covers a value too short to check. `not-found` is a confirmed
 * miss (no such user, or a campaign-only code); `check-failed` means the lookup itself did not work.
 */
export type InviteStatus = 'default' | 'typing' | 'checking' | 'found' | 'not-found' | 'self' | 'check-failed'

const MISS_STATUSES: readonly InviteStatus[] = ['not-found', 'self', 'check-failed']

/**
 * Whether the person chose the stashed inviter on this step, by typing or by the paste tap. On ios only the paste
 * tap stashes a clipboard inviter (launch never reads it); android launch reads write it too.
 */
function chosenHere(): boolean {
    const source = readInviteSource()
    return source === 'typed' || (isIOSNative() && source === 'clipboard')
}

/**
 * The optional inviter step (step `invite`), before the account exists. Continue only stores the chosen code in
 * `inviteSelection`; the invite is accepted after the passkey (`settlePendingInviteAttribution` in
 * useSignupPasskey), and it accepts the stash, so the stash always holds the inviter on show. An invite-link
 * inviter locks the field until its lookup misses; then Continue stashes the chosen inviter and Skip clears the
 * link stash. A passive (acquisition) stash fills the field but leaves it editable: Continue with another inviter
 * replaces it and Skip clears it (Kush, 4 Dec). On iOS, when the first launch saw a url on the clipboard, a paste tap
 * reads the invite page's hand-off and fills its inviter like typing: editable, with Skip (TASK-25291).
 * Contract: mono _temp/signup-redesign/r2/r9/build/contract/P2.md § 4, § 6, § 9.
 */
export function useInviteStep() {
    const { username, inviteSelection, setInviteSelection, residenceCountry } = useSetupFlowContext()
    const { user } = useAuth()
    const { handleNext, isLoading } = useSetupFlow()
    const { track, trackOnce, trackError } = useSignupControl()
    // an invite link the person opened but did not choose (a passive stash) fills the field, checked at once, so
    // the step does not ask for an inviter the app already knows (blind qa, release 171)
    const [initial] = useState(() => inviteSelection || (readInviteIntent() === 'acquisition' ? readInviteCode() : ''))
    // the api's offer answer for the value on show; the api owns the market list
    const [offerEligible, setOfferEligible] = useState(false)
    const [draft, setDraft] = useState(initial)
    const [status, setStatus] = useState<InviteStatus>(initial ? 'typing' : 'default')
    // true only when the API said "no such user" for the value on show; the suggestion chips wait for it
    const [missConfirmed, setMissConfirmed] = useState(false)
    const valueRef = useRef(initial)
    // every edit and every lookup takes a new id, so an answer for an older value changes nothing
    const requestRef = useRef(0)

    const ownUsername = toInviteCode(user?.user.username ?? username)
    const stashedCode = useStashedInviteCode()
    // only an explicit invite link locks the inviter; a passive (acquisition) stash keeps the optional step
    const invitedCode = stashedCode && readInviteIntent() === 'explicit' ? toInviteCode(stashedCode) : ''
    const acquisitionCode = stashedCode && readInviteIntent() === 'acquisition' ? toInviteCode(stashedCode) : ''
    // set once a link inviter's lookup misses, or on a paste; the person then owns the field until a new link arrives
    const [unlocked, setUnlocked] = useState(false)
    // a remount after Continue, or a restore, keeps a typed or pasted inviter editable
    useEffect(() => {
        if (chosenHere()) setUnlocked(true)
    }, [])
    const locked = !!invitedCode && !unlocked
    const lockedRef = useRef(locked)
    lockedRef.current = locked
    // read after mount: the launch check writes it in storage, which the prerendered html cannot know
    const [pasteOffered, setPasteOffered] = useState(false)
    useEffect(() => setPasteOffered(clipboardMayHoldHandoff()), [])
    const [pasteMissed, setPasteMissed] = useState(false)
    // the paste stashes its inviter before it returns; the link effect below must not take that for a new link
    const pastingRef = useRef(false)

    const check = (value: string) => {
        if (value !== valueRef.current || !shouldCheckInviter(value)) return
        const code = toInviteCode(value)
        const id = ++requestRef.current
        if (ownUsername && code === ownUsername) {
            setStatus('self')
            trackError('inviter_username', 'self')
            return
        }
        setStatus('checking')
        setOfferEligible(false)
        // the friend's own residence answer decides the offer; the api refuses a code it does not know, so only a
        // code from the residence list goes out
        void invitesApi.validateInviteCode(code, toResidenceCountryCode(residenceCountry)).then((result) => {
            if (id !== requestRef.current || valueRef.current !== value) return
            const valid = result.success && result.attributionResolved
            posthog.capture(ANALYTICS_EVENTS.INVITE_CODE_VALIDATED, { valid, source: 'signup_optional_inviter' })
            // "Not found" only for a confirmed miss; a failed request says the check did not work.
            const notFound = result.notFound || (result.success && !result.attributionResolved)
            setStatus(valid ? 'found' : notFound ? 'not-found' : 'check-failed')
            setMissConfirmed(result.notFound === true)
            setOfferEligible(valid && result.referralOfferEligible)
            trackError('inviter_username', valid ? null : notFound ? 'not_found' : 'check_failed')
        })
    }
    // the debounce timer fires after renders; it must call this render's check (current own username)
    const checkRef = useRef(check)
    checkRef.current = check
    const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    // A value restored from the draft (Back from Passkey, a resume) is checked at once, as dev's field did.
    useEffect(() => {
        if (valueRef.current) checkRef.current(valueRef.current)
        return () => clearTimeout(timerRef.current)
    }, [])

    // the stash is read after mount and can change (a second link), so the field follows it: attribution
    // accepts the stashed code, not the field. a value equal to the stash is already shown and checked
    useEffect(() => {
        if (!invitedCode || valueRef.current === invitedCode || pastingRef.current) return
        setUnlocked(chosenHere())
        valueRef.current = invitedCode
        requestRef.current++
        setDraft(invitedCode)
        // a truncated link code is too short to name any user: a miss, so the step unlocks below
        if (shouldCheckInviter(invitedCode)) {
            setStatus('typing')
            checkRef.current(invitedCode)
        } else setStatus('not-found')
    }, [invitedCode])

    // a new link for the inviter already on show keeps the code the same, so the effect above does not see it
    useEffect(
        () =>
            subscribeInviteStash(() => {
                if (pastingRef.current || chosenHere()) return
                if (toInviteCode(valueRef.current) === toInviteCode(readInviteCode())) setUnlocked(false)
            }),
        []
    )

    // a link inviter the lookup cannot confirm unlocks the step, so the person is never stuck
    useEffect(() => {
        if (locked && MISS_STATUSES.includes(status)) setUnlocked(true)
    }, [locked, status])

    const code = toInviteCode(draft)

    const onChange = useCallback(
        (value: string) => {
            if (lockedRef.current) return
            valueRef.current = value
            requestRef.current++
            setDraft(value)
            setStatus(value ? 'typing' : 'default')
            setMissConfirmed(false)
            setPasteMissed(false)
            trackOnce('inviter_username', 'change')
            trackError('inviter_username', null)
            clearTimeout(timerRef.current)
            if (value) timerRef.current = setTimeout(() => checkRef.current(value), INVITE_CHECK_DEBOUNCE_MS)
        },
        [trackOnce, trackError]
    )

    const onClear = useCallback(() => {
        if (lockedRef.current) return
        valueRef.current = ''
        requestRef.current++
        setDraft('')
        setStatus('default')
        setMissConfirmed(false)
        setPasteMissed(false)
        clearTimeout(timerRef.current)
        trackError('inviter_username', null)
        track('inviter_username_clear', 'tap')
    }, [track, trackError])

    /** The paste tap. Resolves null when a paste is already running or the field is locked. */
    const onPaste = async (): Promise<ClipboardPasteResult['outcome'] | null> => {
        if (lockedRef.current || pastingRef.current) return null
        pastingRef.current = true
        setPasteMissed(false)
        // a pasted inviter is the person's own pick: the stash it writes must not lock the step
        setUnlocked(true)
        try {
            const result = await pasteClipboardHandoff()
            if (result.outcome === 'found') {
                setPasteOffered(false)
                valueRef.current = result.inviter
                requestRef.current++
                clearTimeout(timerRef.current)
                setDraft(result.inviter)
                setStatus('typing')
                setMissConfirmed(false)
                checkRef.current(result.inviter)
            } else if (result.outcome === 'no-invite') {
                setPasteMissed(true)
                // a consumed hand-off without an inviter leaves nothing to paste again
                setPasteOffered(clipboardMayHoldHandoff())
            }
            return result.outcome
        } finally {
            pastingRef.current = false
        }
    }

    const canContinue = status === 'found' && !isLoading && !!code

    const onContinue = async () => {
        if (!canContinue) return
        track('continue', 'tap')
        // after a failed link lookup, or over a passive stash, the person chose another inviter; attribution
        // reads only the stash
        if ((unlocked && invitedCode && code !== invitedCode) || (acquisitionCode && code !== acquisitionCode))
            stashInvite(code, EInviteType.DIRECT, 'typed')
        setInviteSelection(code)
        await handleNext()
    }

    const onSkip = () => {
        if (isLoading || locked) return
        track('skip', 'tap')
        // a link whose inviter could not be confirmed, or a passive stash, must not be accepted after Skip
        if ((unlocked && invitedCode) || acquisitionCode) clearInvite()
        setInviteSelection('')
        posthog.capture(ANALYTICS_EVENTS.SIGNUP_INVITE_SKIPPED)
        void handleNext()
    }

    return {
        draft,
        code,
        locked,
        status,
        missConfirmed: status === 'not-found' && missConfirmed,
        // the offer belongs to the inviter the stash will credit: a locked link inviter or the passive one
        showsOffer: status === 'found' && offerEligible && (locked || (!!acquisitionCode && code === acquisitionCode)),
        canContinue,
        busy: isLoading,
        offersPaste: pasteOffered && !draft && !locked,
        pasteMissed,
        onChange,
        onClear,
        onPaste,
        onContinue,
        onSkip,
    }
}
