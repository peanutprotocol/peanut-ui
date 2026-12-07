// Tool arguments, replies, intent text and error messages can carry private flow titles,
// notes, screen IDs and gallery URLs. Analytics needs only bounded, non-content metadata:
// which tool ran, how long it took, and whether/how it failed.

const ALLOWED_EVENTS = new Set(['$mcp_initialize', '$mcp_tools_list', '$mcp_tool_call'])

const ALLOWED_PROPERTIES = new Set([
    '$process_person_profile',
    '$session_id',
    '$mcp_conversation_id',
    '$mcp_interface',
    '$mcp_source',
    '$mcp_server_name',
    '$mcp_server_version',
    '$mcp_server_build',
    '$mcp_client_name',
    '$mcp_client_version',
    '$mcp_vendor_client',
    '$mcp_protocol_version',
    '$mcp_llm_model',
    '$mcp_llm_model_source',
    '$mcp_tool_name',
    '$mcp_listed_tool_names',
    '$mcp_duration_ms',
    '$mcp_is_error',
    '$mcp_error_status',
])

const ALLOWED_ERROR_TYPES = new Set([
    'Error',
    'TypeError',
    'RangeError',
    'SyntaxError',
    'ZodError',
    'McpError',
    'AbortError',
    'TimeoutError',
])

export function errorCategoryOf(properties) {
    if (!properties?.$mcp_is_error) return undefined
    const status = properties.$mcp_error_status
    if (typeof status === 'number' && Number.isInteger(status)) {
        if (status >= 400 && status < 500) return 'client_error'
        if (status >= 500 && status < 600) return 'server_error'
    }
    const type = properties.$mcp_error_type
    if (typeof type === 'string' && ALLOWED_ERROR_TYPES.has(type)) return type
    return 'tool_error'
}

export function sanitizeMcpEvent(event) {
    if (!event || !ALLOWED_EVENTS.has(event.event)) return null
    const source = event.properties && typeof event.properties === 'object' ? event.properties : {}
    const properties = {}
    for (const key of ALLOWED_PROPERTIES) {
        if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
            properties[key] = source[key]
        }
    }
    const category = errorCategoryOf(source)
    if (category) properties.$mcp_error_category = category
    return { ...event, properties }
}

export const MCP_INSTRUMENT_OPTIONS = Object.freeze({
    context: false,
    enableExceptionAutocapture: false,
    beforeSend: sanitizeMcpEvent,
})
