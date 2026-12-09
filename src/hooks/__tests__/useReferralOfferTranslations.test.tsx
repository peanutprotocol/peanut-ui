jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import React, { type ReactNode } from 'react'
import { render, renderHook, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/i18n/app/messages/en.json'
import InviteFriendsModal from '@/components/Global/InviteFriendsModal'
import { referralOfferValues } from '@/utils/referral-offer.utils'
import { useReferralOfferTranslations } from '../useReferralOfferTranslations'

// the money switch is on here; InvitesPage.test.tsx shows it off hiding a real surface, and
// kill-switches-store.test.ts covers off, missing and failed answers
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    ...jest.requireActual('@/features/kill-switches/useKillSwitches'),
    useReferralOfferLive: () => true,
}))

const mockIsIOSNative = jest.fn()
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isIOSNative: () => mockIsIOSNative(),
}))
let mockShowsMoney = false
jest.mock('@/constants/referral-v3.consts', () => ({
    ...jest.requireActual('@/constants/referral-v3.consts'),
    get REFERRAL_V3_IOS_SHOWS_MONEY() {
        return mockShowsMoney
    },
}))

let mockShareProps: { text?: string } = {}
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: (props: { text?: string; children?: ReactNode }) => {
        mockShareProps = props
        return <button type="button">{props.children}</button>
    },
}))
jest.mock('@/components/Global/ActionModal', () => ({
    __esModule: true,
    default: ({ title, description, content }: { title: string; description: string; content?: ReactNode }) => (
        <div>
            <h2>{title}</h2>
            <p data-testid="invite-description">{description}</p>
            {content}
        </div>
    ),
}))
jest.mock('react-qr-code', () => ({ __esModule: true, default: () => null }))
jest.mock('@/hooks/useAppOrigin', () => ({ useAppOrigin: () => 'https://peanut.me' }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() }, capture: jest.fn() }))
// the api has put this user on the old rewards
jest.mock('@/features/rewards/v3/useRewardsV3Screen', () => ({ useOldRewardsPromise: () => true }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { username: 'mike' }, residence: { verified: null, declared: { country: 'AR' } } },
    }),
}))

const wrapper = ({ children }: { children: ReactNode }) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {children}
    </NextIntlClientProvider>
)
const offer = referralOfferValues()
const MONEY = 'Invite a friend. When they spend $100, you get $20.'

describe('useReferralOfferTranslations (TASK-25478, guess konrad q4)', () => {
    beforeEach(() => {
        mockShowsMoney = false
        mockIsIOSNative.mockReturnValue(false)
    })

    it('gives the money copy on the web', () => {
        const { result } = renderHook(() => useReferralOfferTranslations('global'), { wrapper })
        expect(result.current('inviteFriendsModal.descriptionOffer', offer)).toBe(MONEY)
    })

    it('gives the ios twin on ios', () => {
        mockIsIOSNative.mockReturnValue(true)
        const { result } = renderHook(() => useReferralOfferTranslations('global'), { wrapper })
        expect(result.current('inviteFriendsModal.descriptionOffer', offer)).toBe(
            en.global.iosCopy.inviteFriendsModal.descriptionOffer
        )
        expect(result.current('inviteFriendsModal.shareTextOffer', offer)).toBe('Join me on Peanut.')
    })

    it('gives the money copy on ios once the switch allows it', () => {
        mockIsIOSNative.mockReturnValue(true)
        mockShowsMoney = true
        const { result } = renderHook(() => useReferralOfferTranslations('global'), { wrapper })
        expect(result.current('inviteFriendsModal.descriptionOffer', offer)).toBe(MONEY)
    })
})

describe('share sheet on ios native', () => {
    beforeEach(() => {
        jest.useFakeTimers({ now: new Date('2026-12-15T12:00:00Z'), doNotFake: ['nextTick', 'queueMicrotask'] })
        mockShowsMoney = false
        mockIsIOSNative.mockReturnValue(false)
    })
    afterEach(() => jest.useRealTimers())

    it('shows no money and never ties a reward to the invite', () => {
        mockIsIOSNative.mockReturnValue(true)
        render(<InviteFriendsModal visible onClose={jest.fn()} username="mike" />, { wrapper })

        const description = screen.getByTestId('invite-description').textContent ?? ''
        expect(description).toBe(en.global.iosCopy.inviteFriendsModal.descriptionOffer)
        for (const copy of [description, mockShareProps.text ?? '']) {
            expect(copy).not.toMatch(/\$|USD|\breward|\bearn/i)
        }
        expect(mockShareProps.text).toBe('Join me on Peanut.')
    })

    it('shows the offer on the web for a sharer in a paid market', () => {
        render(<InviteFriendsModal visible onClose={jest.fn()} username="mike" />, { wrapper })

        expect(screen.getByTestId('invite-description')).toHaveTextContent(MONEY)
        expect(mockShareProps.text).toBe(
            'Join me on Peanut. In eligible countries, get $10 back on your first $100 spent with the Peanut Card or QR.'
        )
    })
})
