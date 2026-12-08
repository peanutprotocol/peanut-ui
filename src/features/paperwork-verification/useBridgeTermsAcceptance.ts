'use client'

import { useCallback, useRef, useState } from 'react'
import { acceptBridgeTerms } from '@/app/actions/users'

/**
 * The ID check's Bridge terms step (TASK-25694): records the acceptance, true when the flow may go on.
 * "Nothing to accept" goes on too: the API places the residence under no Bridge documents, or the
 * customer exists, and Bridge's own page asks for the terms then. A failed record stays on the step.
 */
export function useBridgeTermsAcceptance() {
    const [accepting, setAccepting] = useState(false)
    const [failed, setFailed] = useState(false)
    const inFlight = useRef<Promise<boolean> | null>(null)
    const accept = useCallback((): Promise<boolean> => {
        if (inFlight.current) return inFlight.current
        setAccepting(true)
        setFailed(false)
        const promise = acceptBridgeTerms()
            .then((outcome) => outcome.accepted || !!outcome.nothingToAccept)
            .catch(() => false)
            .then((ok) => {
                setFailed(!ok)
                return ok
            })
            .finally(() => {
                inFlight.current = null
                setAccepting(false)
            })
        inFlight.current = promise
        return promise
    }, [])
    return { accept, accepting, failed }
}
