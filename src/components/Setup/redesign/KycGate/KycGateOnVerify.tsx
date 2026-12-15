'use client'

import { useRouter } from 'next/navigation'
import { kycGateMode, type KycGate } from '@/features/paperwork-verification/kycGate'
import { KycGateIntro } from './KycGateIntro'

/** Add money's crypto screen: the one way to add money before the ID check. */
const ADD_MONEY_PATH = '/add-money/crypto'

/**
 * The gate where the ID check starts (/verify): every start lands here while the gate applies. "Not now" goes
 * back to where the person came from.
 */
export function KycGateOnVerify({ gate, onExit }: { gate: KycGate; onExit: () => void }) {
    const router = useRouter()
    return (
        <KycGateIntro
            gate={gate}
            dismiss="link"
            onLater={onExit}
            onContinue={() => {
                // design branch: the fee's payment screen is not built (see the design note, "How the fee is collected")
                if (kycGateMode(gate) === 'deposit') router.push(ADD_MONEY_PATH)
            }}
        />
    )
}
