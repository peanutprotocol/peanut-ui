import React, { StrictMode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import Modal from '@/components/Global/Modal'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/Global/Drawer'
import en from '@/i18n/app/messages/en.json'
import { loadMessages } from '@/i18n/app/messages'
import { APP_LOCALES } from '@/i18n/app/config'
import { updateUserById } from '@/app/actions/users'
import { REFERRAL_SOURCES } from '@/constants/analytics.consts'
import { state } from '@/features/attention/__tests__/legacy-manager.fixture'
import { updateUserPreferences } from '@/utils/general.utils'
import { AttentionProvider, resetAttentionSessionForTests } from '@/features/attention/AttentionProvider'
import { AttentionInterrupt } from '@/features/attention/AttentionInterrupt'
import EarlyUserDrawer from '..'

// the money switch is on here; InvitesPage.test.tsx shows it off hiding a real surface, and
// kill-switches-store.test.ts covers off, missing and failed answers
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    ...jest.requireActual('@/features/kill-switches/useKillSwitches'),
    useReferralOfferLive: () => true,
}))

let mockUser: any
let mockModals: any
let mockJourney: ReturnType<typeof state>
let mockIsIOSNative = false
const mockFetchUser = jest.fn()
const mockGenerateInviteCodeLink = jest.fn((_username: string, _source?: string, _origin?: string) => ({
    inviteLink: 'https://peanut.me/invite?code=TEST',
}))
jest.mock('@/features/attention/journeyState', () => ({ useJourneyState: () => mockJourney }))
jest.mock('@/features/attention/serverAttention', () => ({
    ...jest.requireActual('@/features/attention/serverAttention'),
    useServerAttention: () => undefined,
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: mockUser, fetchUser: mockFetchUser }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContextOptional: () => mockModals }))
jest.mock('@/app/actions/users', () => ({ updateUserById: jest.fn().mockResolvedValue({}) }))
jest.mock('@/utils/general.utils', () => ({
    ...jest.requireActual('@/utils/general.utils'),
    generateInviteCodeLink: (username: string, source?: string, origin?: string) =>
        mockGenerateInviteCodeLink(username, source, origin),
}))
jest.mock('@/utils/native-platform', () => {
    const actual = jest.requireActual('@/utils/native-platform')
    return { ...actual, useNativePlatform: () => ({ ...actual.useNativePlatform(), isIOSNative: mockIsIOSNative }) }
})
jest.mock('@/hooks/useAppOrigin', () => ({ useAppOrigin: () => 'https://peanut.me' }))
jest.mock('next/navigation', () => ({ usePathname: () => '/home' }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() }, capture: jest.fn() }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }))
jest.mock('@/components/0_Bruddle/IconBubble', () => ({ IconBubble: () => null }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
const mockShareButton = jest.fn()
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: (props: any) => {
        mockShareButton(props)
        return <button>{props.children}</button>
    },
}))
jest.mock('@/components/Global/DocsLink', () => ({
    __esModule: true,
    default: ({ children, className }: any) => <span className={className}>{children}</span>,
}))

const title = en.global.earlyUserModal.title
const completed = {
    verify: 'done',
    addMoneyDone: true,
    firstPaymentDone: true,
    firstPaymentRoute: 'card_qr',
    step: 'completed',
} as const
const clearGate = () => ({ status: 'clear', userId: mockUser.user.userId })
function Harness({
    modal = false,
    drawer = false,
    announcementFirst = false,
}: {
    modal?: boolean
    drawer?: boolean
    announcementFirst?: boolean
}) {
    const id = mockUser?.user.userId ?? null
    const gate = mockModals?.legalConsentGate
    mockJourney = state({
        userId: id,
        userLoaded: !!id,
        showEarlyUserModal: !!mockUser?.showEarlyUserModal,
        onboarding: completed,
        consent:
            gate?.status === 'clear' && gate.userId === id
                ? { status: 'clear', versions: [], documents: [] }
                : { status: 'unknown', versions: [], documents: [] },
    })
    const announcement = <AttentionInterrupt />
    return (
        <StrictMode>
            <NextIntlClientProvider locale="en" messages={en}>
                <AttentionProvider>
                    {announcementFirst && announcement}
                    <Modal visible={modal} onClose={() => {}} title="Terms notice">
                        <p>Terms body</p>
                    </Modal>
                    <Drawer open={drawer}>
                        <DrawerContent>
                            <DrawerTitle>Another drawer</DrawerTitle>
                        </DrawerContent>
                    </Drawer>
                    {!announcementFirst && announcement}
                </AttentionProvider>
            </NextIntlClientProvider>
        </StrictMode>
    )
}
function finishClosingDrawers() {
    for (const node of document.querySelectorAll('[data-state="closed"]')) {
        const event = new Event('animationend', { bubbles: true })
        Object.defineProperty(event, 'animationName', { value: getComputedStyle(node).animationName })
        fireEvent(node, event)
    }
}
beforeAll(() => {
    Element.prototype.getAnimations = () => []
})
beforeEach(() => {
    jest.clearAllMocks()
    mockIsIOSNative = false
    window.localStorage.clear()
    resetAttentionSessionForTests()
    mockUser = { user: { userId: 'alice', username: 'alice' }, showEarlyUserModal: true }
    mockModals = { legalConsentGate: clearGate() }
    updateUserPreferences('alice', { sessionCount: 2 })
})

// PR #3667's accepted quiet-session policy replaces the former self-opening
// drawer: the same scenarios now exercise the real manager and interrupt host.
it('opens in the first eligible quiet session and does not count itself as another drawer', async () => {
    render(<Harness />)
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
    expect(screen.getByText(en.global.earlyUserModal.description)).toBeInTheDocument()
    expect(screen.queryByText(/cut of their/)).not.toBeInTheDocument()
    expect(updateUserById).not.toHaveBeenCalled()
    expect(mockGenerateInviteCodeLink).toHaveBeenCalledWith(
        'alice',
        REFERRAL_SOURCES.EARLY_USER_DRAWER,
        'https://peanut.me'
    )
})
it('does not open in the first session', async () => {
    updateUserPreferences('alice', { sessionCount: 0 })
    render(<Harness />)
    await act(async () => {})
    expect(screen.queryByText(title)).not.toBeInTheDocument()
})
it.each([false, true])('waits for another modal regardless of mount order (first=%s)', async (announcementFirst) => {
    const view = render(<Harness modal announcementFirst={announcementFirst} />)
    expect(screen.queryByText(title)).not.toBeInTheDocument()
    view.rerender(<Harness announcementFirst={announcementFirst} />)
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
})
it('waits until modal and drawer close, then yields and resumes without acknowledging', async () => {
    const view = render(<Harness modal drawer />)
    expect(screen.queryByText(title)).not.toBeInTheDocument()
    view.rerender(<Harness drawer />)
    expect(screen.queryByText(title)).not.toBeInTheDocument()
    view.rerender(<Harness />)
    finishClosingDrawers()
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
    view.rerender(<Harness drawer />)
    await waitFor(() => expect(screen.queryByText(title)).not.toBeInTheDocument())
    expect(updateUserById).not.toHaveBeenCalled()
    view.rerender(<Harness />)
    finishClosingDrawers()
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
})
it('waits for the legal status request and the current account to resolve', async () => {
    mockModals.legalConsentGate = { status: 'checking', userId: 'alice' }
    const view = render(<Harness />)
    expect(screen.queryByText(title)).not.toBeInTheDocument()
    mockModals.legalConsentGate = { status: 'prompting', userId: 'alice' }
    view.rerender(<Harness />)
    expect(screen.queryByText(title)).not.toBeInTheDocument()
    mockModals.legalConsentGate = { status: 'clear', userId: 'previous-account' }
    view.rerender(<Harness />)
    expect(screen.queryByText(title)).not.toBeInTheDocument()
    mockModals.legalConsentGate = clearGate()
    view.rerender(<Harness />)
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
})
it.each([
    'isSupportModalOpen',
    'isGetAppModalOpen',
    'isSignInModalOpen',
    'isQRScannerOpen',
    'isSecurityVerificationOpen',
])('waits for requested overlays before lazy content mounts (%s)', async (flag) => {
    mockModals[flag] = true
    const view = render(<Harness />)
    expect(screen.queryByText(title)).not.toBeInTheDocument()
    mockModals[flag] = false
    view.rerender(<Harness />)
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
})
it('only saves seen on dismissal and does not leak the closed state to another account', async () => {
    const view = render(<Harness />)
    await screen.findByRole('dialog', { name: title })
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    await waitFor(() => expect(updateUserById).toHaveBeenCalledWith({ userId: 'alice', hasSeenEarlyUserModal: true }))
    expect(mockFetchUser).toHaveBeenCalledTimes(1)
    mockUser = { ...mockUser }
    view.rerender(<Harness />)
    expect(screen.queryByRole('dialog', { name: title })).not.toBeInTheDocument()
    mockUser = { user: { userId: 'bob', username: 'bob' }, showEarlyUserModal: true }
    updateUserPreferences('bob', { sessionCount: 2 })
    mockModals.legalConsentGate = clearGate()
    view.rerender(<Harness />)
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
})
it('does not open for ineligible or logged-out users', () => {
    mockUser.showEarlyUserModal = false
    const view = render(<Harness />)
    expect(screen.queryByText(title)).not.toBeInTheDocument()
    mockUser = null
    view.rerender(<Harness />)
    expect(screen.queryByText(title)).not.toBeInTheDocument()
})
it.each(APP_LOCALES)('renders the translated body in %s through the real locale loader', async (locale) => {
    const messages = await loadMessages(locale)
    render(
        <NextIntlClientProvider locale={locale} messages={messages}>
            <EarlyUserDrawer
                askId="early-user"
                presentation="drawer"
                onActed={jest.fn()}
                onDismissed={jest.fn()}
                onSnoozed={jest.fn()}
            />
        </NextIntlClientProvider>
    )
    expect(screen.getByText(messages.global.earlyUserModal.description)).toBeInTheDocument()
    expect(messages.global.earlyUserModal.description).not.toContain('referral rewards.')
    if (locale !== 'en')
        expect(messages.global.earlyUserModal.description).not.toBe(en.global.earlyUserModal.description)
})

describe('offer share text (TASK-25478)', () => {
    const renderDrawer = () =>
        render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
                <EarlyUserDrawer
                    askId="early-user"
                    presentation="drawer"
                    onActed={jest.fn()}
                    onDismissed={jest.fn()}
                    onSnoozed={jest.fn()}
                />
            </NextIntlClientProvider>
        )
    const sharedText = () => mockShareButton.mock.calls.at(-1)?.[0].text

    beforeEach(() => {
        jest.useFakeTimers({ now: new Date('2026-12-15T12:00:00Z'), doNotFake: ['nextTick', 'queueMicrotask'] })
    })
    afterEach(() => jest.useRealTimers())

    it('names the offer for any non-uk sharer', () => {
        for (const country of ['AR', 'IN']) {
            mockUser.residence = { verified: null, declared: { country } }
            const { unmount } = renderDrawer()
            expect(sharedText()).toBe(
                'Join me on Peanut. In eligible countries, get $10 back on your first $100 spent with the Peanut Card or QR.'
            )
            unmount()
        }
    })

    it('shares the plain link in excluded countries (uk)', () => {
        mockUser.residence = { verified: null, declared: { country: 'GB' } }
        renderDrawer()
        expect(sharedText()).toBeUndefined()
    })
})

it('renders the ios twin on ios, which ties no reward to invites', () => {
    mockIsIOSNative = true
    render(
        <NextIntlClientProvider locale="en" messages={en}>
            <EarlyUserDrawer
                askId="early-user"
                presentation="drawer"
                onActed={jest.fn()}
                onDismissed={jest.fn()}
                onSnoozed={jest.fn()}
            />
        </NextIntlClientProvider>
    )
    expect(screen.getByText(en.global.iosCopy.earlyUserModal.title)).toBeInTheDocument()
    expect(screen.getByText(en.global.iosCopy.earlyUserModal.description)).toBeInTheDocument()
    expect(screen.queryByText(en.global.earlyUserModal.description)).not.toBeInTheDocument()
})

describe('referral v3 copy (B-11, B-12)', () => {
    const renderDrawer = () =>
        render(
            <NextIntlClientProvider locale="en" messages={en}>
                <EarlyUserDrawer
                    askId="early-user"
                    presentation="drawer"
                    onActed={jest.fn()}
                    onDismissed={jest.fn()}
                    onSnoozed={jest.fn()}
                />
            </NextIntlClientProvider>
        )

    // under v3 the inviter earns when the friend pays with the card or qr, never at sign-up
    it.each(APP_LOCALES)('ties the reward to a card or QR payment, not to sign-up, in %s', async (locale) => {
        const { description } = (await loadMessages(locale)).global.earlyUserModal
        expect(description).toMatch(/Peanut Card/)
        expect(description).toMatch(locale === 'zh-Hans' ? /二维码付款/ : /QR/)
        expect(description).not.toMatch(/sign up|se registran|se cadastrarem/)
    })

    it('names the link "See details" and keeps it 24px under the share button', () => {
        renderDrawer()
        const link = screen.getByText('See details')
        expect(link).toHaveClass('mt-2')
        expect(screen.queryByText('Learn more')).not.toBeInTheDocument()
    })
})
