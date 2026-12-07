import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { MCP_INSTRUMENT_OPTIONS, sanitizeMcpEvent } from './mcp/analytics.mjs'
import { prepareMcpWorker } from './mcp/prepare.mjs'

test('MCP instrumentation disables context capture and exception autocapture', () => {
    assert.equal(MCP_INSTRUMENT_OPTIONS.context, false)
    assert.equal(MCP_INSTRUMENT_OPTIONS.enableExceptionAutocapture, false)
    assert.equal(MCP_INSTRUMENT_OPTIONS.beforeSend, sanitizeMcpEvent)
})

test('sanitizeMcpEvent drops exception, feedback and unknown-tool events', () => {
    for (const eventName of ['$exception', '$mcp_feedback', '$mcp_unknown_tool', '$mcp_custom']) {
        const result = sanitizeMcpEvent({
            event: eventName,
            distinct_id: 'session-1',
            properties: {
                $mcp_tool_name: 'private-secret-name',
                $exception_list: [{ type: 'Error', value: 'screen-504 not published in en' }],
            },
        })
        assert.equal(result, null, `${eventName} must be dropped`)
    }
})

test('sanitizeMcpEvent allowlists bounded metadata and strips parameters, replies, intent and error text', () => {
    const sanitized = sanitizeMcpEvent({
        event: '$mcp_tool_call',
        distinct_id: 'session-1',
        properties: {
            $process_person_profile: false,
            $session_id: 'session-1',
            $mcp_interface: 'mcp',
            $mcp_source: 'posthog_mcp_analytics',
            $mcp_tool_name: 'create_flow_page',
            $mcp_duration_ms: 42,
            $mcp_is_error: true,
            $mcp_error_status: 400,
            $mcp_error_type: 'Error',
            $mcp_error_message: 'screen-secret-flow not published in en',
            $mcp_parameters: { title: 'Private launch flow', items: [{ id: 'secret', note: 'CEO note' }] },
            $mcp_response: { url: 'https://screens.example/private/abc' },
            $mcp_intent: 'Building a deck for Private launch flow with customer notes',
            $mcp_intent_source: 'context_parameter',
            $mcp_client_name: 'Private flow title in handshake',
            $mcp_client_version: '1.0 (secret note)',
            $mcp_vendor_client: 'secret-client',
            $mcp_llm_model: 'Private flow title in model',
            $mcp_llm_model_source: 'client_reported',
            $mcp_client_user_agent: 'custom-agent/1.0 (private host)',
            $mcp_resource_name: 'create_flow_page',
            unexpected_future_field: 'must not leave the worker',
        },
    })

    assert.ok(sanitized)
    assert.deepEqual(sanitized.properties, {
        $process_person_profile: false,
        $session_id: 'session-1',
        $mcp_interface: 'mcp',
        $mcp_source: 'posthog_mcp_analytics',
        $mcp_tool_name: 'create_flow_page',
        $mcp_duration_ms: 42,
        $mcp_is_error: true,
        $mcp_error_status: 400,
        $mcp_error_category: 'client_error',
    })
})

test('sanitizeMcpEvent buckets unknown error types without echoing custom names', () => {
    const serverErr = sanitizeMcpEvent({
        event: '$mcp_tool_call',
        distinct_id: 'session-1',
        properties: {
            $mcp_tool_name: 'search_screens',
            $mcp_is_error: true,
            $mcp_error_status: 503,
            $mcp_error_type: 'LeakedInternalError',
            $mcp_error_message: 'storage request budget exceeded for secret-flow',
        },
    })
    assert.equal(serverErr.properties.$mcp_error_category, 'server_error')
    assert.equal(serverErr.properties.$mcp_error_message, undefined)
    assert.equal(serverErr.properties.$mcp_error_type, undefined)

    const unknownErr = sanitizeMcpEvent({
        event: '$mcp_tool_call',
        distinct_id: 'session-1',
        properties: {
            $mcp_tool_name: 'search_screens',
            $mcp_is_error: true,
            $mcp_error_type: 'CustomPrivateError',
            $mcp_error_message: 'anything',
        },
    })
    assert.equal(unknownErr.properties.$mcp_error_category, 'tool_error')
})

test('prepareMcpWorker bundles analytics.mjs alongside index.mjs and client.mjs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcp-worker-bundle-'))
    try {
        prepareMcpWorker(dir, {
            SCREEN_LIBRARY_MCP_URL: 'https://mcp.screens.example',
            SCREEN_LIBRARY_ACCESS_AUD: 'aud-test',
        })
        assert.ok(existsSync(join(dir, 'mcp', 'index.mjs')))
        assert.ok(existsSync(join(dir, 'mcp', 'client.mjs')))
        assert.ok(existsSync(join(dir, 'mcp', 'analytics.mjs')))
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})
