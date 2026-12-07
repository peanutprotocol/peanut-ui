import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { withNuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { BalanceSection } from '../BalanceSection'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
const mockedCapture = posthog.capture as jest.MockedFunction<typeof posthog.capture>

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@/i18n/app/useAppTranslations', () => ({ useAppTranslations: () => (key: string) => key }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => null }))

let depositAccountsEnabled = true
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({
    useDepositAccountsEnabled: () => depositAccountsEnabled,
}))

type PillProps = {
    isVerified?: boolean
    balance?: bigint
    isHidden?: boolean
    isStale?: boolean
}

const renderSection = (
    onUrlUpdate?: (e: UrlUpdateEvent) => void,
    addMoneyEntry: 'picker' | 'drawer' = 'picker',
    { balance = 0n, isHidden = false, ...pill }: PillProps = {}
) =>
    render(
        <BalanceSection
            addMoneyEntry={addMoneyEntry}
            {...pill}
            balance={balance}
            isFetching={false}
            isHidden={isHidden}
            onToggleVisibility={() => {}}
        />,
        {
            wrapper: withNuqsTestingAdapter({ searchParams: '', onUrlUpdate }),
        }
    )

const actionOrder = () =>
    screen.getAllByTestId(/^home-submenu-/).map((el) => el.dataset.testid?.replace('home-submenu-', ''))

describe('BalanceSection submenu', () => {
    it('request opens its drawer while it offers two ways to be paid', async () => {
        depositAccountsEnabled = true
        const urlUpdates: UrlUpdateEvent[] = []
        renderSection((e) => urlUpdates.push(e))

        const request = screen.getByTestId('home-submenu-request')
        expect(request.tagName).toBe('BUTTON')
        fireEvent.click(request)
        await waitFor(() => expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBe('request'))
    })

    it('request links straight to /request when its drawer would hold one row', () => {
        depositAccountsEnabled = false
        const urlUpdates: UrlUpdateEvent[] = []
        renderSection((e) => urlUpdates.push(e))

        const request = screen.getByTestId('home-submenu-request')
        expect(request).toHaveAttribute('href', '/request')
        fireEvent.click(request)
        // no drawer state is written, so Back from /request lands on a plain home
        expect(urlUpdates).toHaveLength(0)
    })

    it('opens the full picker directly when setup is needed', () => {
        renderSection()
        expect(screen.getByTestId('home-submenu-add')).toHaveAttribute('href', '/add-money')
        expect(screen.getByTestId('home-submenu-send').tagName).toBe('BUTTON')
    })

    it('opens the Add drawer for a returning user with a usable method', async () => {
        const urlUpdates: UrlUpdateEvent[] = []
        renderSection((event) => urlUpdates.push(event), 'drawer')
        const add = screen.getByTestId('home-submenu-add')
        expect(add.tagName).toBe('BUTTON')
        fireEvent.click(add)
        await waitFor(() => expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBe('add'))
    })
})

describe('BalanceSection low-balance Add button', () => {
    beforeEach(() => mockedCapture.mockClear())
    const verified = { isVerified: true }

    it('keeps the plain Add in the centre and tracks taps without the pink button', () => {
        renderSection()
        expect(screen.getByTestId('home-submenu-add')).toHaveTextContent('add')
        expect(actionOrder()).toEqual(['send', 'add', 'request'])
        fireEvent.click(screen.getByTestId('home-submenu-send'))
        expect(mockedCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.HOME_SUBMENU_TAPPED, {
            action: 'send',
            add_cta_active: false,
        })
        expect(mockedCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.HOME_ADD_CTA_SHOWN, expect.anything())
    })

    it('turns the centre Add pink with its label, same picker link, and tracks it', () => {
        renderSection(undefined, 'picker', verified)
        const add = screen.getByTestId('home-submenu-add')
        expect(add).toHaveAttribute('href', '/add-money')
        expect(add).toHaveTextContent('add')
        expect(actionOrder()).toEqual(['send', 'add', 'request'])
        expect(mockedCapture).toHaveBeenCalledTimes(1)
        expect(mockedCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.HOME_ADD_CTA_SHOWN, {
            balance_bucket: '0',
            label: 'add_money',
        })
        fireEvent.click(add)
        expect(mockedCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.HOME_SUBMENU_TAPPED, {
            action: 'add',
            add_cta_active: true,
        })
    })

    it('reads "Add money" for a user who funded before and has $3 left', () => {
        renderSection(undefined, 'picker', { ...verified, balance: 3_000_000n })
        expect(screen.getByTestId('home-submenu-add')).toHaveTextContent('add')
        expect(actionOrder()).toEqual(['send', 'add', 'request'])
        expect(mockedCapture).toHaveBeenCalledWith(ANALYTICS_EVENTS.HOME_ADD_CTA_SHOWN, {
            balance_bucket: '1-10',
            label: 'add_money',
        })
    })

    it.each<[string, PillProps]>([
        ['the balance is $10 or more', { ...verified, balance: 10_000_000n }],
        ['the balance is hidden', { ...verified, isHidden: true }],
        ['the balance is stale', { ...verified, isStale: true }],
        ['the user is not verified', { isVerified: false }],
    ])('keeps the plain Add in the centre while %s', (_, props) => {
        renderSection(undefined, 'picker', props)
        expect(screen.getByTestId('home-submenu-add')).toHaveTextContent(/^add$/)
        expect(actionOrder()).toEqual(['send', 'add', 'request'])
        expect(mockedCapture).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.HOME_ADD_CTA_SHOWN, expect.anything())
    })

    it('opens the Add drawer from the pink button for a returning user', async () => {
        const urlUpdates: UrlUpdateEvent[] = []
        renderSection((event) => urlUpdates.push(event), 'drawer', verified)
        const add = screen.getByTestId('home-submenu-add')
        expect(add.tagName).toBe('BUTTON')
        fireEvent.click(add)
        await waitFor(() => expect(urlUpdates.at(-1)?.searchParams.get('drawer')).toBe('add'))
    })
})

describe('BalanceSection unavailable and updating states', () => {
    it('shows Balance unavailable (never $0) with Try again when read fails with no previous balance', () => {
        const onRetry = jest.fn()
        render(
            <BalanceSection
                isVerified
                balance={undefined}
                isFetching={false}
                isUnavailable
                isRetrying={false}
                onRetry={onRetry}
                isHidden={false}
                onToggleVisibility={() => {}}
            />,
            { wrapper: withNuqsTestingAdapter({ searchParams: '' }) }
        )

        expect(screen.getByTestId('balance-unavailable')).toHaveTextContent('balanceUnavailable')
        expect(screen.queryByText('$')).not.toBeInTheDocument()
        expect(screen.queryByText('0.00')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'hideBalance' })).toBeInTheDocument()

        fireEvent.click(screen.getByTestId('balance-retry'))
        expect(onRetry).toHaveBeenCalledTimes(1)
    })

    it('hides Try again while an unavailable read is actively retrying', () => {
        render(
            <BalanceSection
                balance={undefined}
                isFetching={false}
                isUnavailable
                isRetrying
                onRetry={jest.fn()}
                isHidden={false}
                onToggleVisibility={() => {}}
            />,
            { wrapper: withNuqsTestingAdapter({ searchParams: '' }) }
        )

        expect(screen.getByTestId('balance-unavailable')).toHaveTextContent('balanceUnavailable')
        expect(screen.queryByTestId('balance-retry')).not.toBeInTheDocument()
    })

    it('shows the last known balance with an updating indicator while stale and refreshing', () => {
        render(
            <BalanceSection
                balance={420_000_000n}
                isFetching={false}
                isStale
                isUnavailable={false}
                isRetrying
                isHidden={false}
                onToggleVisibility={() => {}}
            />,
            { wrapper: withNuqsTestingAdapter({ searchParams: '' }) }
        )

        expect(screen.getByText('420')).toBeInTheDocument()
        expect(screen.getByTestId('balance-updating')).toHaveTextContent('balanceUpdating')
        expect(screen.queryByTestId('balance-retry')).not.toBeInTheDocument()
    })

    it('shows the last known balance with Try again when a refresh failed', () => {
        const onRetry = jest.fn()
        render(
            <BalanceSection
                balance={420_000_000n}
                isFetching={false}
                isStale
                isUnavailable
                isRetrying={false}
                onRetry={onRetry}
                isHidden={false}
                onToggleVisibility={() => {}}
            />,
            { wrapper: withNuqsTestingAdapter({ searchParams: '' }) }
        )

        expect(screen.getByText('420')).toBeInTheDocument()
        expect(screen.getByTestId('balance-updating')).toHaveTextContent('balanceRefreshFailed')
        fireEvent.click(screen.getByTestId('balance-retry'))
        expect(onRetry).toHaveBeenCalledTimes(1)
    })
})
