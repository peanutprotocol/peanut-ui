/**
 * The withdraw CTA of Rates & fees goes to /withdraw when the user saved an account in the
 * currency, else to the empty bank form. The profile saved on the device holds no bank accounts,
 * so the CTA waits for /users/me, and after a failed read it goes to /withdraw, which shows that
 * error instead of an empty form.
 */
import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}))
let mockAuth: { isUserConfirmed: boolean; isUserLive: boolean; user: { accounts: unknown[] } }
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ spendableBalance: 100n * 10n ** 6n, isFetchingSpendableBalance: false }),
}))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ rails: [] }) }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/utils/native-platform', () => ({ useNativePlatform: () => ({ isCapacitor: false }) }))
jest.mock('../useRatesAndFees', () => ({
    useAllDisplayRates: () => ({ data: undefined, isLoading: false }),
    useFeeSchedule: () => ({ schedule: undefined }),
    useReferenceBenchmarks: () => ({ data: undefined, isLoading: false }),
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('../MarketBenchmarksList', () => ({ MarketBenchmarksList: () => null }))
jest.mock('../AllCurrenciesView', () => ({ AllCurrenciesView: () => null }))
jest.mock('../FeesScheduleView', () => ({ FeesScheduleView: () => null }))
jest.mock('../RateConverterCard', () => ({
    RateConverterCard: ({ ctaDisabled, onCtaClick }: { ctaDisabled: boolean; onCtaClick: () => void }) => (
        <button data-testid="rates-cta" disabled={ctaDisabled} onClick={onCtaClick} />
    ),
}))

import { RatesAndFeesScreen } from '../RatesAndFeesScreen'

const WALLET = { type: 'peanut-wallet', identifier: '0xwallet' }
const EUR_ACCOUNT = { id: 'a1', type: 'iban', identifier: 'DE89370400440532013000', details: { countryCode: 'DEU' } }

const renderScreen = () =>
    render(
        <NuqsTestingAdapter searchParams={{ cur: 'EUR', dir: 'withdraw' }}>
            <RatesAndFeesScreen />
        </NuqsTestingAdapter>
    )

const pushed = () => {
    fireEvent.click(screen.getByTestId('rates-cta'))
    return mockPush.mock.calls.at(-1)?.[0] as string | undefined
}

beforeEach(() => mockPush.mockReset())

describe('Rates & fees withdraw CTA and the saved accounts', () => {
    it('waits for /users/me while only the saved copy is up', () => {
        mockAuth = { isUserConfirmed: false, isUserLive: false, user: { accounts: [WALLET] } }
        renderScreen()
        expect(screen.getByTestId('rates-cta')).toBeDisabled()
    })

    it('goes to /withdraw after a failed read, not to the empty bank form', () => {
        mockAuth = { isUserConfirmed: true, isUserLive: false, user: { accounts: [WALLET] } }
        renderScreen()
        expect(pushed()).toMatch(/^\/withdraw\?returnTo=/)
    })

    it('goes to /withdraw for a saved account in the currency, and to the bank form without one', () => {
        mockAuth = { isUserConfirmed: true, isUserLive: true, user: { accounts: [WALLET, EUR_ACCOUNT] } }
        const { unmount } = renderScreen()
        expect(pushed()).toMatch(/^\/withdraw\?returnTo=/)
        unmount()

        mockAuth = { isUserConfirmed: true, isUserLive: true, user: { accounts: [WALLET] } }
        renderScreen()
        // a country route (here the currency list, the region is not unlocked)
        expect(pushed()).toContain('currencyCode=EUR')
    })
})
