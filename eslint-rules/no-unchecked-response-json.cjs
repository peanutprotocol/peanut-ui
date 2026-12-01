// Bans bare `response.json()` / `(await apiFetch(...)).json()` calls outside
// `src/utils/api-decode.ts`. Every API response must be decoded at the I/O boundary
// with a generated OpenAPI validator (`openApiDecoder`) or an explicit runtime parser
// (`customDecoder`), never cast with `as T` or trusted untyped.
//
// Deliberately allows `request.json()` / `req.json()` (incoming Next.js route bodies).
const REQUEST_IDENTIFIER = /^(req|request|nextRequest)$/i
const FETCH_CALLEES = new Set(['fetch', 'apiFetch', 'serverFetch', 'fetchWithAuth', 'fetchWithSentry'])

function unwrapTarget(node) {
    if (!node) return null
    if (node.type === 'AwaitExpression') return unwrapTarget(node.argument)
    if (node.type === 'ChainExpression') return unwrapTarget(node.expression)
    if (
        node.type === 'CallExpression' &&
        node.callee.type === 'MemberExpression' &&
        !node.callee.computed &&
        node.callee.property.type === 'Identifier' &&
        node.callee.property.name === 'clone'
    ) {
        return unwrapTarget(node.callee.object)
    }
    return node
}

function isRequestObject(node) {
    const target = unwrapTarget(node)
    if (!target) return false
    return target.type === 'Identifier' && REQUEST_IDENTIFIER.test(target.name)
}

function isFetchCall(node) {
    const target = unwrapTarget(node)
    if (!target || target.type !== 'CallExpression') return false
    if (target.callee.type === 'Identifier') return FETCH_CALLEES.has(target.callee.name)
    if (
        target.callee.type === 'MemberExpression' &&
        !target.callee.computed &&
        target.callee.property.type === 'Identifier'
    ) {
        return FETCH_CALLEES.has(target.callee.property.name)
    }
    return false
}

module.exports = {
    meta: {
        type: 'problem',
        docs: {
            description:
                'Disallow unchecked response.json() calls outside src/utils/api-decode.ts; decode API bodies with openApiDecoder or customDecoder.',
        },
        schema: [],
        messages: {
            uncheckedJson:
                "Do not call '.json()' directly on an HTTP response — decode it through '@/utils/api-decode' (`decodeApiResponse`, `decodeApiResponseOrThrow`, or `apiFetchJson` with `openApiDecoder(...)` or `customDecoder(...)`) so malformed bodies cannot crash render code.",
        },
    },
    create(context) {
        return {
            CallExpression(node) {
                if (node.callee.type !== 'MemberExpression' || node.callee.computed) return
                if (node.callee.property.type !== 'Identifier' || node.callee.property.name !== 'json') return
                if (node.arguments.length !== 0) return

                const receiver = node.callee.object
                if (isRequestObject(receiver)) return

                // Flag both direct fetch-call chains and response-variable `.json()` calls.
                if (isFetchCall(receiver) || receiver) {
                    context.report({ node, messageId: 'uncheckedJson' })
                }
            },
        }
    },
}
