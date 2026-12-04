const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Linter } = require('eslint')
const rule = require('./no-unchecked-response-json.cjs')

const verify = (code) =>
    new Linter().verify(code, [
        {
            languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
            plugins: { local: { rules: { 'no-unchecked-response-json': rule } } },
            rules: { 'local/no-unchecked-response-json': 'error' },
        },
    ])

test('rejects bare response.json(), cloned response.json(), and chained fetch().json()', () => {
    const cases = [
        'async function f(response) { return await response.json() }',
        'async function f(res) { return res.clone().json() }',
        'async function f() { return (await apiFetch("/badge/catalog")).json() }',
        'async function f() { return (await serverFetch("/fx/rates")).json() }',
        'async function f() { return (await fetch("/api/x")).json() }',
        'fetch("/x").then((r) => r.json())',
    ]
    for (const code of cases) {
        const messages = verify(code)
        assert.equal(messages.length, 1, `expected 1 error for: ${code}`)
        assert.equal(messages[0].messageId, 'uncheckedJson')
    }
})

test('allows incoming Next.js request.json() and non-zero-arg .json() helpers', () => {
    const allowed = [
        'async function POST(request) { return await request.json() }',
        'async function POST(req) { return await req.json() }',
        'async function POST(nextRequest) { return await nextRequest.json() }',
        'const out = NextResponse.json({ ok: true })',
        'async function f(response) { return decodeApiResponse(response, openApiDecoder("GET /badge/catalog"), meta) }',
    ]
    for (const code of allowed) {
        const messages = verify(code)
        assert.equal(messages.length, 0, `expected 0 errors for: ${code}`)
    }
})
