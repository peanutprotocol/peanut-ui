import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { materializeCatalogue, validateCapture } from './core.mjs'

const screens = JSON.parse(
    execFileSync(
        process.execPath,
        [
            '--import',
            'tsx',
            '-e',
            "const { SCREENS } = require('./src/dev/screens/catalogue.ts'); console.log(JSON.stringify(SCREENS))",
        ],
        { encoding: 'utf8' }
    )
)

test('open selectors are separate checkpoints and require a visible selected option', () => {
    for (const id of [
        'p73-token-selector-drawer',
        'p74-network-selector-drawer',
        'p75-residence-country-dropdown',
        'p76-exchange-currency-dropdown',
        'p77-base-select-dropdown',
    ]) {
        const screen = screens.find((screen) => screen.id === id)
        assert.ok(screen?.actions.length)
        assert.match(screen.expectSelector, /\[aria-(selected|current)="true"\]/)
    }
    for (const id of ['fixture-home-send-drawer', 'fixture-home-request-drawer', 'p42-home-send-drawer']) {
        const screen = screens.find((entry) => entry.id === id)
        assert.match(screen.expectSelector, /\[role="dialog"\]/)
    }
    for (const id of ['fixture-home-add-drawer', 'p41-home-add-drawer', '51-d-homeactiondrawers'])
        assert.equal(
            screens.find((screen) => screen.id === id)?.expectSelector,
            '[role="dialog"][data-state="open"] [data-testid="home-drawer-add-crypto"]',
            id
        )
})

test('the actual screen catalogue produces valid capture manifests in every locale', () => {
    for (const locale of ['en', 'es-419', 'es-AR', 'pt-BR']) {
        const manifest = validateCapture({
            schema: 1,
            type: 'capture',
            commit: 'a'.repeat(40),
            contentCommit: 'b'.repeat(40),
            harness: 'c'.repeat(64),
            fixtures: 'd'.repeat(64),
            environment: 'catalogue-test',
            adapter: 'v1',
            capturedAt: '2026-10-06T00:00:00Z',
            locale,
            profile: `${locale}-393x852`,
            width: 393,
            height: 852,
            screens: materializeCatalogue(screens, []),
            inventory: [],
        })
        assert.equal(manifest.screens.length, screens.length)
        assert.ok(manifest.screens.every(({ order }) => Number.isInteger(order)))
    }
})

test('canonical pages and interactive variants retain distinct gallery classification', () => {
    const byId = new Map(screens.map((screen) => [screen.id, screen]))
    for (const id of ['p01-backup', 'p05-home', 'p64-withdraw-europe', 'p78-statements'])
        assert.equal(byId.get(id)?.defaultScreen, true, id)
    for (const id of [
        'p02-backup-lose-phone',
        'p38-kyc-action-required',
        'p41-home-add-drawer',
        'p87-verification-all-working',
        'p73-token-selector-drawer',
        'fixture-home',
        '90-f-withdraw-review-processing',
    ])
        assert.equal(byId.get(id)?.defaultScreen, false, id)
    const manifest = validateCapture({
        schema: 1,
        type: 'capture',
        commit: 'a'.repeat(40),
        contentCommit: 'b'.repeat(40),
        harness: 'c'.repeat(64),
        fixtures: 'd'.repeat(64),
        environment: 'catalogue-test',
        adapter: 'v1',
        capturedAt: '2026-10-13T00:00:00Z',
        locale: 'en',
        profile: 'en-393x852',
        width: 393,
        height: 852,
        screens: materializeCatalogue(screens, []),
        inventory: [],
    })
    assert.equal(manifest.screens.find((screen) => screen.id === 'p05-home').defaultScreen, true)
    assert.equal(manifest.screens.find((screen) => screen.id === 'p41-home-add-drawer').defaultScreen, false)
})

test('account setup keeps distinct integer steps in the intended journey order', () => {
    const setup = screens.filter(({ journey, flags }) => journey === 'Account setup' && !flags)
    assert.equal(new Set(setup.map(({ order }) => order)).size, setup.length)
    assert.ok(setup.every(({ order }) => Number.isInteger(order)))
    const establishedSteps = [
        '01-a-landing',
        '04-b-advantage-fees',
        '02-b-advantage-card',
        '03-a-residence-select',
        '03-b-residence-compare',
        '03-c-residence-congrats',
        '03-h-funding-methods',
        '03-i-payment-methods',
        '06-a-signup',
        '06-b-invite',
        '06-c-passkey',
        '08-a-passkeysetuphelpmodal',
        '07-c-notification-email',
        '07-d-notification-settings',
        '07-b-advantage-control',
        '05-a-signtesttransaction',
        '05-b-signtesttransaction-network-busy',
        '07-e-setup-celebration',
        '20-a-setupnotificationsmodal',
    ]
    assert.deepEqual(
        setup.map(({ id }) => id).filter((id) => establishedSteps.includes(id)),
        establishedSteps
    )
})

test('passkey capture uses the real view and an anonymous reservation fixture', () => {
    const screen = screens.find(({ id }) => id === '06-c-passkey')
    assert.equal(screen?.source, 'Setup/redesign/Passkey/PasskeyScreen.tsx')
    assert.equal(screen?.route, '/dev/surfaces?s=06-c-passkey')
    assert.equal(screen?.fixture, 'setup-passkey')
    assert.ok(screen?.captureState.includes('username=kimchi'))
    const fixture = screens.find(({ id }) => id === 'fixture-setup-passkey')
    assert.equal(fixture?.route, screen?.route)
    assert.equal(fixture?.fixture, 'setup-passkey')
})
