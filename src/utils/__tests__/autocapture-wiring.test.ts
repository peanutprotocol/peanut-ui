/*
 * Runs the real `before_send` from instrumentation-client: the autocapture
 * sample rate from the flag payload drops only `$autocapture`, and every event
 * that is kept still goes through the send-link and QR redaction.
 */
// A module, not a global script: its mocks would clash with the other wiring tests.
export {}

const mockInit = jest.fn()
const mockSetPersonProperties = jest.fn()
let mockIsIdentified = false
let mockDistinctId = 'anon-1'
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: {
        init: mockInit,
        startSessionRecording: jest.fn(),
        sentryIntegration: () => ({ name: 'mirror' }),
        setPersonProperties: mockSetPersonProperties,
        _isIdentified: () => mockIsIdentified,
        get_distinct_id: () => mockDistinctId,
    },
}))
jest.mock('@sentry/nextjs', () => ({
    setTag: jest.fn(),
    init: jest.fn(),
    makeBrowserOfflineTransport: jest.fn(),
    makeFetchTransport: jest.fn(),
    captureConsoleIntegration: jest.fn(() => ({ name: 'console' })),
}))
jest.mock('../defer-analytics', () => ({ whenIdle: jest.fn() }))
jest.mock('../web-vitals-shim', () => ({ startWebVitalsShim: jest.fn() }))
jest.mock('../posthog-deferred-addons', () => ({
    afterLoadIdle: jest.fn(),
    DEFERRED_ADDONS_INIT: {},
    releaseDeferredAddons: jest.fn(),
    rememberRemoteConfig: jest.fn(),
}))
jest.mock('@/utils/signup-attribution', () => ({
    captureSignupAttribution: jest.fn(),
    signupAttributionPosthogProperties: jest.fn(() => ({})),
}))

const SECRET = 'fakeClaimSecret0123'
const CLAIM_PATH = '/claim?c=42161&v=v4.4&i=552'
const claimUrl = `https://peanut.me${CLAIM_PATH}#p=${SECRET}`
const savedEnv = { ...process.env }

type Event = { event: string; properties: Record<string, unknown> }
type BeforeSend = (event: Event) => Event | null

const autocaptureClick = (): Event => ({
    event: '$autocapture',
    properties: {
        $event_type: 'click',
        $current_url: claimUrl,
        $el_text: 'Claim',
        $elements_chain: `a:attr__href="${CLAIM_PATH}#p=${SECRET}"nth-child="1"nth-of-type="1"text="Claim"`,
    },
})

/** Loads instrumentation-client and returns its PostHog config, with flags reporting `payload`. */
async function loadConfig() {
    Object.defineProperty(process.env, 'NODE_ENV', { value: 'production', writable: true, configurable: true })
    process.env.NEXT_PUBLIC_CAPACITOR_BUILD = 'false'
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test'
    delete process.env.NEXT_PUBLIC_PERF_BARE
    mockInit.mockClear()
    jest.isolateModules(() => require('../../../instrumentation-client'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    const config = mockInit.mock.calls[0][1]

    const flagListeners: Array<() => void> = []
    const getFeatureFlagResult = jest.fn()
    config.loaded({
        register: jest.fn(),
        unregister: jest.fn(),
        onFeatureFlags: (callback: () => void) => {
            flagListeners.push(callback)
            return () => {}
        },
        getFeatureFlagResult,
    })
    const setPayload = (payload: unknown) => {
        getFeatureFlagResult.mockReturnValue(payload === undefined ? undefined : { payload })
        flagListeners.forEach((listener) => listener())
    }
    return { config, beforeSend: config.before_send as BeforeSend, setPayload }
}

afterEach(() => {
    for (const key of ['NODE_ENV', 'NEXT_PUBLIC_CAPACITOR_BUILD', 'NEXT_PUBLIC_PERF_BARE', 'NEXT_PUBLIC_POSTHOG_KEY']) {
        if (savedEnv[key] === undefined) delete process.env[key]
        else Object.defineProperty(process.env, key, { value: savedEnv[key], writable: true, configurable: true })
    }
    window.localStorage.clear()
    window.sessionStorage.clear()
    window.history.replaceState({}, '', '/')
    mockSetPersonProperties.mockClear()
    mockIsIdentified = false
    mockDistinctId = 'anon-1'
    delete (navigator as Navigator & { brave?: unknown }).brave
    jest.restoreAllMocks()
})

it('captures clicks on buttons and links only, with text and attributes left to before_send', async () => {
    const { config } = await loadConfig()
    expect(config.autocapture).toEqual({ dom_event_allowlist: ['click'], element_allowlist: ['button', 'a'] })
    expect(config.mask_all_text).toBeUndefined()
    expect(config.mask_all_element_attributes).toBeUndefined()
})

it('scrubs $autocapture text and drops the text of a ph-sensitive element, leaving named events alone', async () => {
    const { beforeSend } = await loadConfig()
    const label = beforeSend({
        event: '$autocapture',
        properties: {
            $el_text: 'Send $1,250.00 to @alice',
            $elements_chain: 'button:nth-child="1"nth-of-type="1"text="Send $1,250.00 to @alice"',
        },
    })
    expect(label?.properties).toEqual({
        $el_text: 'Send $*,***.** to @alice',
        $elements_chain: 'button:nth-child="1"nth-of-type="1"text="Send $*,***.** to @alice"',
    })

    const contact = beforeSend({
        event: '$autocapture',
        properties: {
            $el_text: 'Alice Smith',
            $elements_chain:
                'button.ph-sensitive:attr__class="ph-sensitive"nth-child="1"nth-of-type="1"text="Alice Smith"',
        },
    })
    expect(contact?.properties).toEqual({
        $elements_chain: 'button.ph-sensitive:attr__class="ph-sensitive"nth-child="1"nth-of-type="1"',
    })

    const named = {
        event: 'card_gate_add_funds_tapped',
        properties: { step: 'funding', note: 'Card 4111 1111 1111 1111' },
    }
    expect(beforeSend({ ...named, properties: { ...named.properties } })).toEqual(named)
})

it('keeps every $autocapture event, redacted, when the flag has no payload', async () => {
    const { beforeSend, setPayload } = await loadConfig()
    setPayload(undefined)
    jest.spyOn(Math, 'random').mockReturnValue(0.999)
    const kept = beforeSend(autocaptureClick())
    expect(kept?.event).toBe('$autocapture')
    expect(JSON.stringify(kept)).not.toContain(SECRET)
    expect(kept?.properties.$current_url).toBe(`https://peanut.me${CLAIM_PATH}`)
    expect(kept?.properties.$el_text).toBe('Claim')
})

it('cuts link targets in $autocapture to a path or a host', async () => {
    const { beforeSend } = await loadConfig()
    const kept = beforeSend({
        event: '$autocapture',
        properties: {
            $elements_chain: 'a:attr__href="https://storage.example.com/uploads/receipt-alice.pdf?sig=s3cr3tSig"',
            $external_click_url: 'https://storage.example.com/uploads/receipt-alice.pdf?sig=s3cr3tSig',
        },
    })
    expect(kept?.properties).toEqual({
        $elements_chain: 'a:attr__href="https://storage.example.com"',
        $external_click_url: 'https://storage.example.com',
    })
})

it('keeps every $autocapture event before flags load', async () => {
    const { beforeSend } = await loadConfig()
    jest.spyOn(Math, 'random').mockReturnValue(0.999)
    expect(beforeSend(autocaptureClick())?.event).toBe('$autocapture')
})

it('drops the sampled-out share of $autocapture and redacts the share it keeps', async () => {
    const { beforeSend, setPayload } = await loadConfig()
    setPayload(0.4)
    const random = jest.spyOn(Math, 'random')

    random.mockReturnValue(0.39)
    const kept = beforeSend(autocaptureClick())
    expect(kept?.event).toBe('$autocapture')
    expect(JSON.stringify(kept)).not.toContain(SECRET)

    random.mockReturnValue(0.4)
    expect(beforeSend(autocaptureClick())).toBeNull()
})

it('never samples named events, $pageview or $exception, even at rate 0', async () => {
    const { beforeSend, setPayload } = await loadConfig()
    setPayload(0)
    jest.spyOn(Math, 'random').mockReturnValue(0)

    expect(beforeSend(autocaptureClick())).toBeNull()

    const named = { event: 'card_gate_step_viewed', properties: { step: 'funding', funded: false } }
    expect(beforeSend({ ...named, properties: { ...named.properties } })).toEqual(named)

    const pageview = beforeSend({ event: '$pageview', properties: { $current_url: claimUrl } })
    expect(pageview?.properties.$current_url).toBe(`https://peanut.me${CLAIM_PATH}`)

    const exception = beforeSend({ event: '$exception', properties: { $exception_message: `Bad link ${claimUrl}` } })
    expect(exception?.event).toBe('$exception')
    expect(JSON.stringify(exception)).not.toContain(SECRET)
})

it('samples $web_vitals at 15% in before_send, keeping redaction and stamping sample_rate', async () => {
    const { beforeSend } = await loadConfig()
    const random = jest.spyOn(Math, 'random')
    const vitals = (): Event => ({
        event: '$web_vitals',
        properties: { $current_url: claimUrl, $web_vitals_LCP_value: 1400 },
    })

    random.mockReturnValue(0.14)
    const kept = beforeSend(vitals())
    expect(kept?.event).toBe('$web_vitals')
    expect(kept?.properties.sample_rate).toBe(0.15)
    expect(JSON.stringify(kept)).not.toContain(SECRET)

    random.mockReturnValue(0.15)
    expect(beforeSend(vitals())).toBeNull()
})

it('drops control_used in before_send on both web and native', async () => {
    for (const native of ['false', 'true']) {
        Object.defineProperty(process.env, 'NODE_ENV', { value: 'production', writable: true, configurable: true })
        process.env.NEXT_PUBLIC_CAPACITOR_BUILD = native
        process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test'
        delete process.env.NEXT_PUBLIC_PERF_BARE
        mockInit.mockClear()
        jest.isolateModules(() => require('../../../instrumentation-client'))
        await new Promise((resolve) => setTimeout(resolve, 0))
        const beforeSend = mockInit.mock.calls[0][1].before_send as BeforeSend

        expect(
            beforeSend({
                event: 'control_used',
                properties: { flow: 'signup', screen_id: 'landing', control: 'continue', action: 'tap' },
            })
        ).toBeNull()
    }
})

it('feeds add_money_back_tapped to stuck-detector BEFORE dropping it in before_send (TASK-26079)', async () => {
    Object.defineProperty(process.env, 'NODE_ENV', { value: 'production', writable: true, configurable: true })
    process.env.NEXT_PUBLIC_CAPACITOR_BUILD = 'false'
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test'
    delete process.env.NEXT_PUBLIC_PERF_BARE
    mockInit.mockClear()

    const seen: Array<[string, string]> = []
    let unsub: (() => void) | undefined
    jest.isolateModules(() => {
        const { subscribeStuckSignals } =
            require('@/features/stuck-detector/signalTap') as typeof import('@/features/stuck-detector/signalTap')
        unsub = subscribeStuckSignals((kind, name) => seen.push([kind, name]))
        require('../../../instrumentation-client')
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    try {
        const beforeSend = mockInit.mock.calls[0][1].before_send as BeforeSend
        expect(beforeSend({ event: 'add_money_back_tapped', properties: {} })).toBeNull()
        expect(seen).toEqual([['addMoneyBack', 'add_money_back_tapped']])
    } finally {
        unsub?.()
    }
})

it('sends repeated views once in before_send while keeping reporting events (TASK-26079)', async () => {
    const { beforeSend, setPayload } = await loadConfig()
    const ids = { $session_id: 's1', distinct_id: 'person-1' }

    expect(beforeSend({ event: 'home_viewed', properties: { ...ids, screen_id: 'home' } })).not.toBeNull()
    expect(beforeSend({ event: 'home_viewed', properties: { ...ids, screen_id: 'home' } })).toBeNull()
    expect(beforeSend({ event: 'activation_step_viewed', properties: { ...ids, step: 'verify' } })).not.toBeNull()
    expect(beforeSend({ event: 'activation_step_viewed', properties: { ...ids, step: 'verify' } })).toBeNull()
    expect(beforeSend({ event: 'activation_step_viewed', properties: { ...ids, step: 'add_money' } })).not.toBeNull()

    // Repeats that charts read always go out
    expect(beforeSend({ event: 'kyc_sdk_launched', properties: { ...ids } })).not.toBeNull()
    expect(beforeSend({ event: 'kyc_sdk_launched', properties: { ...ids } })).not.toBeNull()

    // The wave guard reads its caps from the flag that `loaded` subscribes to
    const vitals = () => beforeSend({ event: 'api_request_completed', properties: { ...ids } })
    expect(vitals()).not.toBeNull()
    setPayload({ api_request_completed: 0 })
    expect(vitals()).toBeNull()
})

it('suppresses native root / capture_pageview and burst duplicates while preserving web / (TASK-26079)', async () => {
    // Web root `/` keeps capture_pageview: true and passes `/` through before_send
    window.history.replaceState({}, '', '/')
    const web = await loadConfig()
    expect(web.config.capture_pageview).toBe(true)
    expect(
        web.beforeSend({
            event: '$pageview',
            properties: { $session_id: 's-web', $pathname: '/', $current_url: 'https://peanut.me/?utm_source=x' },
        })
    ).not.toBeNull()

    // Native root `/` sets capture_pageview: false and drops `/` in before_send, keeping `/home/` once
    Object.defineProperty(process.env, 'NODE_ENV', { value: 'production', writable: true, configurable: true })
    process.env.NEXT_PUBLIC_CAPACITOR_BUILD = 'true'
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test'
    delete process.env.NEXT_PUBLIC_PERF_BARE
    mockInit.mockClear()
    window.history.replaceState({}, '', '/')
    jest.isolateModules(() => require('../../../instrumentation-client'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    const nativeConfig = mockInit.mock.calls[0][1]
    const nativeBeforeSend = nativeConfig.before_send as BeforeSend

    expect(nativeConfig.capture_pageview).toBe(false)
    expect(
        nativeBeforeSend({
            event: '$pageview',
            properties: { $session_id: 's-nat', $pathname: '/', $current_url: 'capacitor://localhost/' },
        })
    ).toBeNull()
    expect(
        nativeBeforeSend({
            event: '$pageview',
            properties: { $session_id: 's-nat', $pathname: '/home/', $current_url: 'capacitor://localhost/home/' },
        })
    ).not.toBeNull()
    expect(
        nativeBeforeSend({
            event: '$pageview',
            properties: { $session_id: 's-nat', $pathname: '/home', $current_url: 'capacitor://localhost/home' },
        })
    ).toBeNull()
})

it('only sets browser_override for identified Brave users and dedups across loads (TASK-26079)', async () => {
    Object.defineProperty(navigator, 'brave', {
        value: { isBrave: jest.fn(async () => true) },
        configurable: true,
    })

    // Anonymous Brave visitor -> never calls setPersonProperties
    mockIsIdentified = false
    await loadConfig()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mockSetPersonProperties).not.toHaveBeenCalled()

    // Identified Brave user -> calls setPersonProperties once across two page loads
    mockIsIdentified = true
    mockDistinctId = 'user-brave'
    await loadConfig()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await loadConfig()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mockSetPersonProperties).toHaveBeenCalledTimes(1)
    expect(mockSetPersonProperties).toHaveBeenCalledWith({ browser_override: 'Brave' })
})
