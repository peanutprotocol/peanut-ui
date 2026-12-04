/**
 * "ID verified" (/verified, add-money proposal rules 1-3; TASK-25133): the shared Add money rows in the status
 * words of design.md, crypto always works, the name chip's check waits for a working account, and "Action needed"
 * opens the step itself. UI state only: every API answer comes from a fixture (`?__fixture=verified-*`,
 * src/dev/fixtures/registry.ts). The approval routing is unit-tested (useMultiPhaseKycFlow,
 * PaperworkVerificationFlow); backend truth belongs to Nutcracker.
 */

import { expect, test, type Page, type Route } from '@playwright/test'
import { KEEP_WEB_COOKIE, KEEP_WEB_TOKEN } from '../../src/constants/migration.consts'
import { dismissModals } from '../utils/dismiss-modals'

test.use({ viewport: { width: 375, height: 667 } })

async function open(page: Page, fixture: string) {
    await page.goto(`/verified?__fixture=${fixture}`, { waitUntil: 'domcontentloaded' })
    await page.addStyleTag({ content: '[data-fixture-banner]{display:none!important}' })
    await dismissModals(page)
    await expect(page.getByRole('heading', { name: 'ID verified' })).toBeVisible({ timeout: 60_000 })
}

const row = (page: Page, method: string) => page.getByTestId(`verified-method-${method}`)

test('right after approval the rows have no word yet; crypto works at once', async ({ page }) => {
    await open(page, 'verified-loading')
    await expect(row(page, 'crypto')).toHaveText('CryptoFrom wallets or exchanges')
    await expect(page.getByTestId('name-chip')).not.toHaveAttribute('data-verified')
})

test('a step to take reads Action needed with its action summary and opens that step; no row names a provider', async ({
    page,
}) => {
    await open(page, 'verified-not-ready')
    await expect(row(page, 'bank')).toHaveText('Bank transferReview provider termsAction needed')
    for (const method of ['ars', 'bank']) await expect(row(page, method)).not.toContainText(/Bridge|Manteca|Avenia/)
    await expect(page.getByTestId('name-chip')).not.toHaveAttribute('data-verified')

    await row(page, 'bank').click()
    // today's terms step, over the page
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page).toHaveURL(/\/verified/)
})

test('after terms, tapping Bank transfer always opens the waiting Accounts drawer with status copy and leaves visit untouched', async ({
    page,
}) => {
    await open(page, 'verified-after-terms')
    await expect(row(page, 'bank')).toHaveText('Bank transferFrom your bank accountGetting ready')

    await row(page, 'bank').click()
    const drawer = page.getByTestId('verification-accounts-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer).toContainText('USD account')
    await expect(drawer).toContainText('Getting ready')
    await expect(page.getByTestId('verification-accounts-wait')).toHaveText(
        'Our provider is setting this up. Nothing to do for now.'
    )
    // opening a drawer does not leave /verified, so it must not mutate the visit param
    expect(page.url()).not.toContain('visit=')

    await drawer.getByRole('button', { name: 'Got it' }).click()
    await expect(drawer).toHaveCount(0)

    // tapping Bank transfer again still opens the drawer immediately (no dead taps)
    await row(page, 'bank').click()
    await expect(drawer).toBeVisible()
})

test('an account the API did not open on approval is a row that sets it up, with no wait', async ({ page }) => {
    await open(page, 'verified-not-opened')
    await expect(row(page, 'bank')).toHaveAttribute('role', 'button')
    // Kushagra's title and subtitle, and no pill: nothing is asked for yet (Aleks, 29 Nov)
    await expect(row(page, 'bank')).toHaveText('Bank transferFrom your bank account')
    await expect(row(page, 'ars')).toHaveText('ARSMercado Pago or your bank')
    await expect(page.getByTestId('name-chip')).not.toHaveAttribute('data-verified')
})

test('once an account works the chip shows its check and every row opens', async ({ page }) => {
    await open(page, 'verified-ready')
    await expect(page.getByTestId('name-chip')).toHaveAttribute('data-verified', 'true')
    await expect(row(page, 'bank')).toContainText('Bank transfer')
    await row(page, 'crypto').click()
    await expect(page).toHaveURL(/\/add-money\/crypto\?returnTo=%2Fverified%3Fvisit%3D\d+/)
    // Back lands on the page's own history entry, which carries the same token: the same visit, no new view
    await page.goBack()
    await expect(page).toHaveURL(/\/verified\?.*visit=\d+/)
})

test('in Brazil Pix leads on the Avenia route', async ({ page }) => {
    await open(page, 'verified-brazil')
    const rows = page.getByTestId(/^verified-method-/)
    await expect(rows.first()).toHaveAttribute('data-testid', 'verified-method-pix')
    await expect(row(page, 'bank')).toContainText('Getting ready')
})

test('Not now goes Home', async ({ page }) => {
    await open(page, 'verified-ready')
    await page.getByRole('button', { name: 'Not now' }).click()
    await expect(page).toHaveURL(/\/home/)
})

test('accepting Bridge terms on /verified stays visibly confirming, prevents double-accept, shows loading/wait drawer, and opens details once ready', async ({
    page,
    context,
    baseURL,
}) => {
    const origin = baseURL!
    const corsHeaders = (reqHeaders: Record<string, string>) => ({
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': reqHeaders['access-control-request-headers'] || '*',
        'access-control-allow-methods': 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS',
    })
    const TOS_ACTION = { key: 'bridge-tos', kind: 'accept-tos', purpose: 'unlock-bridge' }
    const WAIT_ACTION = { key: 'provider-wait', kind: 'wait', purpose: 'unlock-bridge' }
    let phase: 'tos' | 'ready' = 'tos'
    let releaseConfirm!: () => void
    const confirmGate = new Promise<void>((resolve) => {
        releaseConfirm = resolve
    })
    let tosLinkRequests = 0

    const userMePayload = () => ({
        user: {
            userId: 'e2e-verified-u1',
            username: 'lena',
            email: 'lena@example.com',
            hasAppAccess: true,
            activationMilestone: 'verified',
            isActivated: false,
            accounts: [],
            badges: [],
        },
        accounts: [
            {
                id: 'e2e-wallet',
                userId: 'e2e-verified-u1',
                type: 'peanut-wallet',
                identifier: '0x00000000000000000000000000000000000e2e01',
                chainId: '42161',
                details: {},
                createdAt: '2026-11-16T00:00:00.000Z',
                updatedAt: '2026-11-16T00:00:00.000Z',
            },
        ],
        rails: [],
        contacts: [],
        invitesSent: [],
        streak: 0,
        totalPoints: 0,
        showEarlyUserModal: false,
        invitedBy: null,
        depositAccounts: { enabled: true },
        identityVerification: { status: 'verified' },
        residence: {
            verified: { country: 'US', status: 'VERIFIED', updatedAt: null },
            declared: null,
            secondaryDeclaredCountry: null,
        },
        capabilities: {
            rails: [
                {
                    id: 'bridge.ach_us',
                    provider: 'bridge',
                    method: 'ach_us',
                    channel: 'bank',
                    country: 'US',
                    currency: 'USD',
                    status: phase === 'ready' ? 'enabled' : 'requires-info',
                    operations: {
                        deposit: { allowed: phase === 'ready' },
                        withdraw: { allowed: phase === 'ready' },
                    },
                    blockingActions: phase === 'tos' ? [TOS_ACTION.key] : [],
                },
            ],
            nextActions: phase === 'tos' ? [TOS_ACTION, WAIT_ACTION] : [WAIT_ACTION],
            routes: [],
            restrictions: [],
            features: {
                qr: { state: 'on' },
                card: { state: 'ready' },
                local: { state: 'refused', accounts: {} },
                bank:
                    phase === 'ready'
                        ? { state: 'on', accounts: { USD: { state: 'on' } } }
                        : {
                              state: 'action_required',
                              action: TOS_ACTION.key,
                              accounts: { USD: { state: 'action_required', action: TOS_ACTION.key } },
                          },
            },
        },
    })

    const depositAccountsPayload = () =>
        phase === 'ready'
            ? {
                  depositAccounts: [
                      {
                          id: 'e2e-usd-1',
                          railId: 'bridge.ach_us',
                          country: 'USA',
                          currency: 'USD',
                          status: 'active',
                          isPrimary: true,
                          matching: { nameOnAccount: 'user', sender: 'any' },
                          rules: {
                              ownAccount: { allowed: true },
                              thirdPartyBusiness: 'allowed',
                              thirdPartyIndividual: { policy: 'allowed' },
                          },
                          instructions: {
                              accountHolderName: 'Lena Example',
                              bankName: 'Lead Bank',
                              bankAddress: '1801 Main St, Kansas City, MO 64108',
                              accountNumber: '9600000000000001',
                              routingNumber: '101019644',
                              beneficiaryName: 'Lena Example',
                              beneficiaryAddress: '1000 Brannan St, San Francisco, CA 94103',
                              paymentRails: ['ach_push', 'wire'],
                          },
                      },
                  ],
                  claimable: [],
                  unavailable: [],
                  accountLimit: 2,
                  accountsHeld: 1,
              }
            : { depositAccounts: [], claimable: [], unavailable: [], accountLimit: 2, accountsHeld: 0 }

    await context.addCookies([
        { name: KEEP_WEB_COOKIE, value: encodeURIComponent(JSON.stringify(KEEP_WEB_TOKEN)), url: origin },
        { name: 'jwt-token', value: 'e2e-jwt', url: origin },
        { name: 'app-locale', value: 'en', url: origin },
    ])
    // Provide a stub stored WebAuthn key so KernelClientContext does not force-bounce to /setup outside a fixture
    await page.addInitScript(() => {
        window.localStorage.setItem(
            'e2e-verified-u1:user-preferences',
            JSON.stringify({
                webAuthnKey: {
                    pubX: '1',
                    pubY: '1',
                    authenticatorId: 'e2e-auth',
                    authenticatorIdHash: `0x${'0'.repeat(63)}1`,
                    rpID: window.location.hostname,
                },
            })
        )
    })

    await page.route('**/*', async (route: Route) => {
        const req = route.request()
        const url = new URL(req.url())
        const headers = corsHeaders(req.headers())
        if (url.pathname === '/e2e-bridge-tos') {
            return route.fulfill({
                status: 200,
                contentType: 'text/html',
                body: `<!doctype html><html><body><button id="accept-tos" onclick="window.parent.postMessage({ signedAgreementId: 'sig_e2e_1' }, '*')">Accept Bridge Terms</button></body></html>`,
            })
        }
        if (url.host === new URL(origin).host) {
            if (url.pathname === '/api/geo-country') return route.fulfill({ json: { country: 'US' }, headers })
            return route.continue()
        }
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        const path = url.pathname.replace(/\/+$/, '') || '/'
        if (path === '/users/me' || path === '/get-user') {
            return route.fulfill({ status: 200, headers, json: userMePayload() })
        }
        if (path === '/users/deposit-accounts') {
            return route.fulfill({ status: 200, headers, json: depositAccountsPayload() })
        }
        if (path === '/users/bridge-tos-link') {
            tosLinkRequests += 1
            return route.fulfill({ status: 200, headers, json: { tosLink: `${origin}/e2e-bridge-tos` } })
        }
        if (path === '/users/bridge-tos-confirm') {
            await confirmGate
            return route.fulfill({ status: 200, headers, json: { accepted: true } })
        }
        if (path === '/config/kill-switches') return route.fulfill({ status: 200, headers, json: {} })
        if (
            /^\/(users|invites|passkeys|config|update-user|get-user|notifications|history|version|badges|points|rewards|kyc|attention|onboarding|referrals|campaigns|add-account|rain|user|avatars)(\/|$)/.test(
                path
            )
        ) {
            return route.fulfill({ status: 200, headers, json: {} })
        }
        return route.abort()
    })

    await page.goto('/verified', { waitUntil: 'domcontentloaded' })
    await dismissModals(page)
    await expect(page.getByRole('heading', { name: 'ID verified' })).toBeVisible({ timeout: 30_000 })
    await expect(row(page, 'bank')).toHaveText('Bank transferReview provider termsAction needed')

    // 1. Tap Bank transfer -> Accept terms modal opens -> Continue opens Bridge iframe
    await row(page, 'bank').click()
    await expect(page.getByRole('heading', { name: 'Accept terms' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue' }).click()
    const tosFrame = page.frameLocator('iframe')
    await expect(tosFrame.locator('#accept-tos')).toBeVisible()

    // 2. Accept in iframe -> iframe closes, Accept terms modal stays visibly open in loading state (never invisible)
    await tosFrame.locator('#accept-tos').click()
    await expect(page.getByRole('heading', { name: 'Accept terms' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Continue/i })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Not now' })).toBeDisabled()

    // 3. Bridge confirms signature while /users/me still lags on accept-tos -> "Terms sent" modal -> Got it
    releaseConfirm()
    await expect(page.getByRole('heading', { name: 'Terms sent' })).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Got it' }).click()

    // 4. Back on /verified: Bank transfer immediately reads Getting ready (never loops back to Accept terms)
    await expect(row(page, 'bank')).toHaveText('Bank transferFrom your bank accountGetting ready')

    // 5. Tapping Bank transfer opens AccountsDrawer immediately with wait copy (never re-opens Accept terms)
    await row(page, 'bank').click()
    const accountsDrawer = page.getByTestId('verification-accounts-drawer')
    await expect(accountsDrawer).toBeVisible()
    await expect(accountsDrawer).toContainText('USD account')
    await expect(page.getByTestId('verification-accounts-wait')).toHaveText(
        'Our provider is setting this up. Nothing to do for now.'
    )
    expect(tosLinkRequests).toBe(1)

    // 6. Once Bridge finishes opening the USD account, the screen updates live and USD account opens its bank details
    phase = 'ready'
    await expect(accountsDrawer.getByRole('button', { name: /USD account/ })).toBeVisible({ timeout: 20_000 })
    await accountsDrawer.getByRole('button', { name: /USD account/ }).click()
    await expect(page).toHaveURL(/\/add-money\?method=bank&step=details&corridor=ACH_US/)
})
