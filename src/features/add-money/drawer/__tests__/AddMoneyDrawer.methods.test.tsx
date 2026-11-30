import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { AddMoneyDrawer } from '../AddMoneyDrawer'
import type { DrawerBankPlan } from '../addMoneyDrawerPlan'

const mockCapture = jest.fn()
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: { capture: (...args: unknown[]) => mockCapture(...args) },
}))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
    DrawerContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DrawerTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ onPrev }: { onPrev: () => void }) => <button onClick={onPrev}>back</button>,
}))
jest.mock('@/components/AddMoney/components/NetworkList', () => ({
    __esModule: true,
    default: ({ onSelect }: { onSelect: (network: string) => void }) => (
        <button onClick={() => onSelect('SOL')}>network-sol</button>
    ),
}))
// the views below the choice have their own tests
jest.mock('../DrawerCryptoDepositView', () => ({
    DrawerCryptoDepositView: ({ network }: { network: string }) => <div>address-{network}</div>,
}))
jest.mock('../DrawerBankDetailsView', () => ({
    DrawerBankDetailsView: ({ corridor }: { corridor: string }) => <div>details-{corridor}</div>,
}))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({
    useDepositAccounts: () => ({ accounts: {} }),
}))
jest.mock('@/features/deposit-accounts/useDepositAccountCopy', () => ({
    useDepositAccountCopy: () => ({ accountRailName: () => 'ACH' }),
}))
let region = { refused: false, known: true }
jest.mock('@/features/card/useBankRegionRefusal', () => ({ useBankRegionRefusal: () => region }))
// the ID check it opens has its own test (useIdentityCheckStart.returnTo)
const mockIdCheck = jest.fn<void, [{ source: string; returnTo: () => string }]>()
const idCheckOpened = () => mockIdCheck.mock.calls.at(-1)?.[0]
jest.mock('../DrawerIdentityCheck', () => ({
    DrawerIdentityCheck: (props: { source: string; returnTo: () => string }) => {
        mockIdCheck(props)
        return null
    },
}))

// the place's URL; a step edited after the drawer opened moves it
let placeUrl = '/send/ana?amount=50'

beforeEach(() => {
    jest.clearAllMocks()
    placeUrl = '/send/ana?amount=50'
    region = { refused: false, known: true }
})

function renderDrawer(plan: DrawerBankPlan) {
    const props = {
        open: true,
        funded: false,
        targetUsd: 50,
        gapUsd: 40,
        residenceIso2s: ['US'],
        returnTo: () => placeUrl,
        place: 'send' as const,
        onShow: jest.fn(),
        onDismiss: jest.fn(),
        onBankSent: jest.fn(),
    }
    const view = render(<AddMoneyDrawer {...props} plan={plan} />)
    return {
        ...view,
        props,
        rerender: (next: DrawerBankPlan) => view.rerender(<AddMoneyDrawer {...props} plan={next} />),
    }
}

const opened = () => mockCapture.mock.calls.filter(([name]) => name === ANALYTICS_EVENTS.SEND_ADD_MONEY_DRAWER_OPENED)

it('lists each ready bank way and crypto, and back from crypto returns to the choice', () => {
    renderDrawer({
        kind: 'rows',
        rows: [
            { kind: 'account', corridor: 'ACH_US' },
            { kind: 'page', corridor: 'PIX_BR' },
        ],
    })
    expect(screen.getByTestId('card-add-money-rail-ach_us')).toBeInTheDocument()
    expect(screen.getByTestId('card-add-money-rail-pix_br')).toBeInTheDocument()
    expect(opened()).toEqual([[ANALYTICS_EVENTS.SEND_ADD_MONEY_DRAWER_OPENED, { method: null, view: 'methods' }]])

    fireEvent.click(screen.getByTestId('add-money-method-crypto'))
    fireEvent.click(screen.getByText('network-sol'))
    expect(screen.getByText('address-SOL')).toBeInTheDocument()
    fireEvent.click(screen.getByText('back'))
    fireEvent.click(screen.getByText('back'))
    expect(screen.getByTestId('add-money-method-crypto')).toBeInTheDocument()
})

it('opens a held account in the drawer and sends a page way to its page with the gap and a way back', () => {
    renderDrawer({
        kind: 'rows',
        rows: [
            { kind: 'account', corridor: 'ACH_US' },
            { kind: 'page', corridor: 'BANK_TRANSFER_AR' },
        ],
    })
    fireEvent.click(screen.getByTestId('card-add-money-rail-bank_transfer_ar'))
    const href = mockPush.mock.calls[0][0] as string
    expect(href).toContain('amount=40.00')
    expect(href).toContain(`returnTo=${encodeURIComponent('/send/ana?amount=50')}`)

    fireEvent.click(screen.getByTestId('card-add-money-rail-ach_us'))
    expect(screen.getByText('details-ACH_US')).toBeInTheDocument()
    fireEvent.click(screen.getByText('back'))
    expect(screen.getByTestId('add-money-method-crypto')).toBeInTheDocument()
})

it('a bank the user can act on is one row with its badge; its status has a back to the choice', () => {
    renderDrawer({ kind: 'not-verified' })
    const bank = screen.getByTestId('add-money-method-bank')
    expect(bank).toHaveTextContent('verification.status.notSetUp')
    fireEvent.click(bank)
    expect(screen.getByTestId('card-add-money-status-not-verified')).toBeInTheDocument()
    fireEvent.click(screen.getByText('back'))
    expect(screen.getByTestId('add-money-method-bank')).toBeInTheDocument()
})

it.each<[string, DrawerBankPlan, typeof region, string, 'first' | 'last']>([
    ['under review', { kind: 'under-review' }, region, 'list.badgeUnderReview', 'first'],
    ['setting up', { kind: 'setting-up', corridor: 'ACH_US' }, region, 'verification.status.gettingReady', 'first'],
    [
        'refused for the residence',
        { kind: 'not-offered' },
        { refused: true, known: true },
        'depositAccounts.list.badgeNotOffered',
        'last',
    ],
])(
    'with bank %s, the choice still shows the bank row, disabled with its badge, next to crypto (Kush 2026-11-27)',
    (_, plan, nextRegion, badge, place) => {
        region = nextRegion
        renderDrawer(plan)
        const bank = screen.getByTestId('add-money-method-bank')
        expect(bank).toHaveTextContent(badge)
        expect(bank).toHaveAttribute('aria-disabled', 'true')
        fireEvent.click(bank)
        // a disabled row opens nothing: the choice stays, the root with no back
        expect(screen.getByTestId('add-money-method-crypto')).toBeInTheDocument()
        expect(screen.queryByText('back')).not.toBeInTheDocument()
        const rows = screen.getAllByTestId(/^add-money-method-/).map((row) => row.dataset.testid)
        expect(rows).toEqual(
            place === 'first'
                ? ['add-money-method-bank', 'add-money-method-crypto']
                : ['add-money-method-crypto', 'add-money-method-bank']
        )
        expect(opened()).toEqual([[ANALYTICS_EVENTS.SEND_ADD_MONEY_DRAWER_OPENED, { method: null, view: 'methods' }]])
    }
)

it('waits while the residence rule is unknown instead of guessing a not-offered status', () => {
    region = { refused: false, known: false }
    renderDrawer({ kind: 'not-offered' })
    expect(screen.queryByTestId('add-money-method-bank')).not.toBeInTheDocument()
    expect(screen.queryByTestId('card-add-money-status-not-offered')).not.toBeInTheDocument()
    expect(opened()).toEqual([])
})

it('waits on the plan instead of showing a choice it may take back', () => {
    const { rerender } = renderDrawer({ kind: 'loading' })
    expect(screen.queryByTestId('add-money-method-crypto')).not.toBeInTheDocument()
    expect(screen.queryByText('network-sol')).not.toBeInTheDocument()
    expect(opened()).toEqual([])
    rerender({ kind: 'finish-setup' })
    expect(screen.getByTestId('add-money-method-bank')).toHaveTextContent('kyc.actionNeeded')
})

it('counts every pick in the choice as the method picked: crypto, the bank row, a rail', () => {
    const picked = () =>
        mockCapture.mock.calls.filter(([name]) => name === ANALYTICS_EVENTS.SEND_ADD_MONEY_METHOD_PICKED)
    const first = renderDrawer({ kind: 'not-verified' })
    fireEvent.click(screen.getByTestId('add-money-method-bank'))
    first.unmount()
    const second = renderDrawer({ kind: 'rows', rows: [{ kind: 'page', corridor: 'PIX_BR' }] })
    fireEvent.click(screen.getByTestId('card-add-money-rail-pix_br'))
    second.unmount()
    renderDrawer({ kind: 'not-verified' })
    fireEvent.click(screen.getByTestId('add-money-method-crypto'))
    expect(picked()).toEqual([
        [ANALYTICS_EVENTS.SEND_ADD_MONEY_METHOD_PICKED, { method: 'bank', funded: false }],
        [ANALYTICS_EVENTS.SEND_ADD_MONEY_METHOD_PICKED, { method: 'pix', funded: false }],
        [ANALYTICS_EVENTS.SEND_ADD_MONEY_METHOD_PICKED, { method: 'crypto', funded: false }],
    ])
})

it('a page way returns to the step as it is when the page opens, not as it was at the tap', () => {
    renderDrawer({ kind: 'rows', rows: [{ kind: 'page', corridor: 'BANK_TRANSFER_AR' }] })
    // the amount changed after the drawer opened, before the URL write landed at the tap
    placeUrl = '/send/ana?amount=80'
    fireEvent.click(screen.getByTestId('card-add-money-rail-bank_transfer_ar'))
    expect(mockPush.mock.calls[0][0]).toContain(`returnTo=${encodeURIComponent('/send/ana?amount=80')}`)
})

/**
 * R171 journey review: Verify sent everyone straight to /verify, which sends a user outside the
 * kyc-paperwork-verification rollout to /home, and Home's "Add $X" back here: a loop. It takes the one
 * ID-check start every gate uses, which opens today's check for them, and ends back on the step.
 */
it('Verify opens the one ID-check start, which ends back on the step as it is when the check opens', () => {
    const { props } = renderDrawer({ kind: 'not-verified' })
    fireEvent.click(screen.getByTestId('add-money-method-bank'))
    expect(mockIdCheck).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('card-add-money-verify'))
    expect(mockPush).not.toHaveBeenCalled()
    // the start modal or the check must not open under the drawer
    expect(props.onDismiss).toHaveBeenCalledTimes(1)
    expect(idCheckOpened()?.source).toBe('send')
    placeUrl = '/send/ana?amount=80'
    expect(idCheckOpened()?.returnTo()).toBe('/send/ana?amount=80')
})
