// Captures the real app screens behind <AppWalkthrough> (src/components/Marketing/AppWalkthrough).
//
//   node scripts/capture-walkthrough-screens.mjs <out-dir>
//   ONLY=qr-argentina-1 node scripts/capture-walkthrough-screens.mjs <out-dir>   # ids that start with ONLY
//
// Opens staging in fixture mode, so the screens are the shipped app and every
// name, account number and amount is sample data. No login, and no request
// other than a GET to staging leaves the browser. The exchange rates are the
// real Manteca sell rates at capture time: the component prints CAPTURED_ON
// beside them, so update that constant whenever you recapture.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const ORIGIN = 'https://staging.peanut.me'
const [outDir] = process.argv.slice(2)
if (!outDir) throw new Error('usage: capture-walkthrough-screens.mjs <out-dir>')

const LOCALES = ['en', 'es-419', 'es-AR', 'pt-BR']
const VIEWPORT = { width: 390, height: 760 }
const CONCURRENCY = 6

async function sellRate(against) {
    const res = await fetch(`https://api.peanut.me/manteca/prices?asset=USDC&against=${against}`)
    if (!res.ok) throw new Error(`${against} rate: HTTP ${res.status}`)
    const rate = Number((await res.json()).effectivePrice.sell)
    if (!(rate > 0)) throw new Error(`${against} rate missing`)
    return rate
}

const now = new Date().toISOString()
const usd = (local, rate) => (local / rate).toFixed(2)

const qrReview = (type, currency, amount, rate, merchant) => ({
    match: 'manteca/qr-payment/init',
    data: {
        type,
        paymentRecipientName: merchant,
        paymentAsset: currency,
        paymentAssetAmount: String(amount),
        paymentAgainst: 'USDC',
        paymentAgainstAmount: usd(amount, rate),
        paymentPrice: String(rate),
    },
})

const qrReceipt = (currency, amount, rate, merchant) => ({
    match: 'fixture-public-receipt-qr-pay',
    data: {
        timestamp: now,
        amount: usd(amount, rate),
        recipientAccount: { identifier: merchant, type: 'BANK_CBU', isUser: false },
        currency: { amount: String(amount), code: currency },
        extraData: {
            kind: 'QR_PAY',
            provider: 'MANTECA',
            usdAmount: usd(amount, rate),
            publicReceipt: true,
            receipt: { exchange_rate: String(rate) },
        },
    },
})

const usdDeposit = {
    match: 'fixture-eur-deposit',
    data: {
        timestamp: now,
        amount: '1500',
        senderAccount: { identifier: 'bank', type: 'BANK_ACH', isUser: true },
        currency: { amount: '1500', code: 'USD' },
        extraData: { kind: 'ONRAMP', provider: 'BRIDGE', usdAmount: '1500' },
    },
}

// the fixture holds the EUR account only; step 2 opens the USD one
const usdAccountToo = {
    match: 'depositAccounts',
    data: { id: 'fixture-deposit-usd', railId: 'bridge.ach_us', country: 'USA', currency: 'USD' },
}

const MP_QR =
    '00020101021226340015com.mercadopago0111AR123456789520458125303032540812000.005802AR5913PANADERIALIMA6004CABA6304A1B2'
const PIX_QR =
    '00020126400014br.gov.bcb.pix0118maria@silva.com.br5204000053039865802BR5918MARIA@SILVA.COM.BR6009SAO PAULO62070503***63046DEC'
const pay = (code, type) => `/qr-pay?qrCode=${encodeURIComponent(encodeURIComponent(code))}&type=${type}&t=1`

const [ars, brl] = await Promise.all([sellRate('ARS'), sellRate('BRL')])
// The review rounds dollars down and the receipt rounds them half-up, so take
// the first price where both print the same cents.
function sameCents(from, step, rate) {
    for (let amount = from; amount < from + step * 20; amount += step) {
        if (((amount / rate) * 100) % 1 < 0.45) return amount
    }
    return from
}
const AR = ['ARS', sameCents(24000, 500, ars), ars, 'Parrilla La Esquina']
const BR = ['BRL', sameCents(48, 1, brl), brl, 'Padaria da Esquina']

/** `ready` is a selector or text that only the finished screen shows. */
const SCREENS = [
    { id: 'qr-argentina-1', route: '/home', fixture: 'arrival-qr-ar', country: 'AR', ready: '[role="dialog"] button' },
    {
        id: 'qr-argentina-2',
        route: pay(MP_QR, 'MERCADO_PAGO'),
        fixture: 'qr-pay-pix-key-owner',
        ready: `text=/${AR[3]}/i`,
        patch: qrReview('QR3_PAYMENT', ...AR),
    },
    {
        id: 'qr-argentina-3',
        route: '/history?tx=fixture-public-receipt-qr-pay',
        fixture: 'history-qr-pay-public-link',
        ready: '[role="dialog"] button',
        patch: qrReceipt(...AR),
    },
    { id: 'pix-brazil-1', route: '/home', fixture: 'arrival-pix-br', country: 'BR', ready: '[role="dialog"] button' },
    {
        id: 'pix-brazil-2',
        route: pay(PIX_QR, 'PIX'),
        fixture: 'qr-pay-pix-key-owner',
        ready: `text=/${BR[3]}/i`,
        patch: qrReview('PIX', ...BR),
    },
    {
        id: 'pix-brazil-3',
        route: '/history?tx=fixture-public-receipt-qr-pay',
        fixture: 'history-qr-pay-public-link',
        ready: '[role="dialog"] button',
        patch: qrReceipt(...BR),
    },
    {
        id: 'bank-accounts-1',
        route: '/add-money?method=bank',
        fixture: 'get-paid',
        // without the USD account its row sits below BRL, under "Other ways"
        ready: ':text-is("USD"):above(:text-is("BRL"))',
        patch: usdAccountToo,
    },
    {
        id: 'bank-accounts-2',
        route: '/add-money?method=bank&step=details&corridor=ACH_US',
        fixture: 'get-paid-details-usd',
        ready: 'text=101019644',
    },
    {
        id: 'bank-accounts-3',
        route: '/history?tx=fixture-eur-deposit',
        fixture: 'history-bank-deposit-eur',
        ready: '[role="dialog"] button',
        patch: usdDeposit,
    },
]

/** Runs in the page: overrides the sample fields of one fixture answer. */
function patchResponses(patch) {
    const Native = window.Response
    const apply = (value) => {
        if (Array.isArray(value)) return value.map(apply)
        if (!value || typeof value !== 'object') return value
        if (patch.match === 'depositAccounts' && Array.isArray(value.depositAccounts)) {
            return {
                ...value,
                depositAccounts: [{ ...value.depositAccounts[0], ...patch.data }, ...value.depositAccounts],
            }
        }
        if (patch.match === value.uuid) return { ...value, ...patch.data }
        if (patch.match === 'manteca/qr-payment/init' && 'paymentRecipientName' in value) {
            return { ...value, paymentRecipientLegalId: '', paymentRecipientBankName: '', ...patch.data }
        }
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, apply(v)]))
    }
    window.Response = class extends Native {
        constructor(body, init) {
            let next = body
            try {
                if (typeof body === 'string') next = JSON.stringify(apply(JSON.parse(body)))
            } catch {}
            super(next, init)
        }
    }
}

async function capture(browser, screen, locale) {
    const context = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: 2,
        locale,
        timezoneId: 'America/Argentina/Buenos_Aires',
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
        // overlay scrollbars: a desktop context reserves a gutter on the right
        isMobile: true,
        hasTouch: true,
    })
    try {
        await context.addCookies([{ name: 'app-locale', value: locale, url: ORIGIN }])
        await context.addInitScript(() => {
            window.__screenCapture = true // hides the fixture banner, a dev overlay
            sessionStorage.setItem('showNoMoreJailModal', 'true')
        })
        if (screen.patch) await context.addInitScript(patchResponses, screen.patch)
        await context.route('**/*', (route) => {
            const request = route.request()
            const { origin, pathname } = new URL(request.url())
            if (screen.country && pathname === '/api/geo-country') {
                return route.fulfill({ json: { country: screen.country } })
            }
            // Home holds its drawers until the feature flags answer
            if (pathname.startsWith('/relay/flags')) {
                return route.fulfill({ json: { flags: {}, featureFlags: {}, featureFlagPayloads: {} } })
            }
            const allowed = request.method() === 'GET' && origin === ORIGIN
            return allowed ? route.continue() : route.abort()
        })
        const page = await context.newPage()
        const url = new URL(screen.route, ORIGIN)
        url.searchParams.set('__fixture', screen.fixture)
        await page.goto(url.href, { waitUntil: 'domcontentloaded' })
        await page.locator(screen.ready).first().waitFor({ timeout: 15_000 })
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(1500)
        await page.screenshot({ path: join(outDir, `${screen.id}.${locale}.png`) })
        return `ok   ${screen.id}.${locale}`
    } catch (error) {
        return `FAIL ${screen.id}.${locale}: ${String(error).split('\n')[0]}`
    } finally {
        await context.close()
    }
}

mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const jobs = LOCALES.flatMap((locale) =>
    SCREENS.filter((screen) => screen.id.startsWith(process.env.ONLY ?? '')).map((screen) => ({ screen, locale }))
)
const results = []
await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
        for (let job = jobs.shift(); job; job = jobs.shift()) {
            results.push(await capture(browser, job.screen, job.locale))
        }
    })
)
await browser.close()
console.log([`ARS ${ars}, BRL ${brl}, ${now}`, ...results.sort()].join('\n'))
if (results.some((line) => line.startsWith('FAIL'))) process.exitCode = 1
