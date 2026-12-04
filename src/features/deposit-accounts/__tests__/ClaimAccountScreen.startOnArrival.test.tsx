/**
 * TASK-25708 B2: "Set up bank accounts" asked again for a choice made at signup, then "Open USD
 * account" confirmed it a third time. A bank account picked at signup now starts on arrival; the gate
 * still shows the set-up screen while Bridge's terms are owed (KycFeatureActivationGate.bridgeTerms).
 */
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useAuth } from '@/context/authContext'
import { KycFeatureActivationGate } from '@/features/paperwork-verification/KycFeatureActivationGate'
import { ClaimAccountScreen } from '../components/ClaimAccountScreen'
import { DEPOSIT_RAILS } from '../rails'

jest.mock('@/context/authContext', () => ({ useAuth: jest.fn() }))
jest.mock('@/features/paperwork-verification/KycFeatureActivationGate', () => ({
    KycFeatureActivationGate: jest.fn(({ children }: { children: ReactNode }) => <>{children}</>),
}))
jest.mock('../components/ClaimAccountContent', () => ({ ClaimAccountContent: () => null }))

const claim = (user: unknown) => {
    jest.mocked(useAuth).mockReturnValue({ user } as ReturnType<typeof useAuth>)
    render(
        <ClaimAccountScreen
            rail={DEPOSIT_RAILS.ACH_US}
            userName="Demo User"
            isClaiming={false}
            onClaim={() => {}}
            onBack={() => {}}
        />
    )
    return jest.mocked(KycFeatureActivationGate).mock.calls.at(-1)?.[0]
}

beforeEach(() => jest.clearAllMocks())

it('starts on arrival when the signup plan asked for bank', () => {
    expect(claim({ signupIntents: { qr: true, bank: true, local: false, card: false } })).toMatchObject({
        feature: 'bank',
        startOnArrival: true,
    })
})

it('reads an older API that sends only the signup answers', () => {
    expect(claim({ signupPreferences: { fundingChannel: 'bank', paymentChannel: 'qr' } })).toMatchObject({
        startOnArrival: true,
    })
})

it('asks for the tap when bank was not picked at signup', () => {
    expect(claim({ signupIntents: { qr: true, bank: false, local: false, card: true } })).toMatchObject({
        startOnArrival: false,
    })
    expect(claim(null)).toMatchObject({ startOnArrival: false })
})
