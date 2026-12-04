import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'

test('the current catalogue accounts for every app route', () => {
    const output = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/screens/inventory.ts'], {
        encoding: 'utf8',
    })
    const result = JSON.parse(output)
    const missing = result.filter((entry) => entry.status === 'missing')
    assert.deepEqual(missing, [])

    const routingAliases = new Set([
        '/qr',
        '/points',
        '/points/invites',
        '/card-payment',
        '/request/pay',
        '/pay/[...recipient]',
        '/profile',
        '/profile/details',
        '/profile/edit',
        '/settings/details',
        '/profile/payments',
        '/profile/accounts',
        '/profile/identity-verification',
        '/profile/identity-verification/additional',
        '/profile/accounts-and-payments',
        '/profile/accounts-and-payments/additional',
        '/add-money/us/bank',
        '/withdraw/new-pix-key',
    ])
    const aliases = result.filter((entry) => routingAliases.has(entry.route))
    assert.equal(aliases.length, routingAliases.size)
    assert.ok(aliases.every((entry) => entry.status === 'excluded' && entry.reason.includes('Routing alias')))

    for (const route of ['/settings', '/settings/verification']) {
        const destination = result.find((entry) => entry.route === route)
        assert.equal(destination?.status, 'catalogued')
        assert.ok(destination.screens.length > 0)
    }

    const setup = result.find((entry) => entry.route === '/setup')
    assert.equal(setup?.status, 'excluded')
    assert.match(setup?.reason ?? '', /setup view/i)

    const setupFinish = result.find((entry) => entry.route === '/setup/finish')
    assert.equal(setupFinish?.status, 'excluded')
    assert.match(setupFinish?.reason ?? '', /05-a-signtesttransaction/)

    const goLink = result.find((entry) => entry.route === '/go/[...key]')
    assert.equal(goLink?.status, 'excluded')
    assert.match(goLink?.reason ?? '', /short link/i)
})
