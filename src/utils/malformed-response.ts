import * as Sentry from '@/utils/sentry-lazy'

/**
 * Report a 200 body that does not have the shape its route promises. A warning, not an exception:
 * the caller turns it into its own failed read. Only the route goes along, never the body, so no user
 * data leaves.
 */
export function reportMalformedResponse(what: string, route: string, method: 'GET' | 'POST'): void {
    Sentry.captureMessage(`${what} has the wrong shape`, { level: 'warning', extra: { route, method } })
}
