'use client'

import { useCallback, useState } from 'react'
import { useBridgeTermsAcceptance } from './useBridgeTermsAcceptance'
import { useKycFeatureActivation } from './useKycFeatureActivation'

/**
 * The "Set up" tap of a bank row that is not set up (TASK-25694, Aleks 2026-12-04). With no Bridge terms
 * owed it sets the bank accounts up at once, and the row then reads "Getting ready". With terms owed it
 * opens `BankSetupDrawer`, whose Accept records them and then sets the accounts up. A step the activation
 * names (questions, an ID check, a re-verification) opens as from any other tap.
 */
export function useBankSetup() {
    const activation = useKycFeatureActivation('bank')
    const terms = useBridgeTermsAcceptance()
    const [open, setOpen] = useState(false)
    const { activate, bridgeTerms } = activation
    const start = useCallback(() => {
        if (bridgeTerms) setOpen(true)
        else void activate()
    }, [activate, bridgeTerms])
    const acceptTerms = terms.accept
    const accept = useCallback(async () => {
        if (!(await acceptTerms())) return
        setOpen(false)
        await activate()
    }, [acceptTerms, activate])
    return {
        start,
        /** props for `BankSetupDrawer`; null while no terms are owed */
        drawer: bridgeTerms
            ? {
                  open,
                  onOpenChange: setOpen,
                  documents: bridgeTerms,
                  accepting: terms.accepting || activation.isLoading,
                  failed: terms.failed,
                  onAccept: () => void accept(),
              }
            : null,
    }
}
