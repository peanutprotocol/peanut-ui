/** The account a session token belongs to, read from its `userId` claim; null when it cannot be read. */
export function tokenUserId(token: string | null): string | null {
    const payload = token?.split('.')[1]
    if (!payload) return null
    try {
        const base64 = payload
            .replace(/-/g, '+')
            .replace(/_/g, '/')
            .padEnd(Math.ceil(payload.length / 4) * 4, '=')
        const { userId } = JSON.parse(atob(base64)) as { userId?: unknown }
        return typeof userId === 'string' && userId ? userId : null
    } catch {
        return null
    }
}
