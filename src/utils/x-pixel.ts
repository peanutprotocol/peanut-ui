/**
 * X (Twitter) website pixel for the web share of X ad traffic (TASK-25637).
 * Native apps report to X from the API instead (peanut-api-ts x-app-events).
 * Both ids come from the X Ads events manager; without them nothing loads or fires.
 */
export const X_PIXEL_ID = process.env.NEXT_PUBLIC_X_PIXEL_ID?.trim() || null
const X_PURCHASE_EVENT_ID = process.env.NEXT_PUBLIC_X_PURCHASE_EVENT_ID?.trim() || null

/** X's base code, verbatim apart from the id. */
export function xPixelBaseScript(pixelId: string): string {
    return `!function(e,t,n,s,u,a){e.twq||(s=e.twq=function(){s.exe?s.exe.apply(s,arguments):s.queue.push(arguments);
},s.version='1.1',s.queue=[],u=t.createElement(n),u.async=!0,u.src='https://static.ads-twitter.com/uwt.js',
a=t.getElementsByTagName(n)[0],a.parentNode.insertBefore(u,a))}(window,document,'script');
twq('config',${JSON.stringify(pixelId)});`
}

type Twq = (command: 'event', eventId: string, parameters: Record<string, never>) => void

const storageKey = (userId: string) => `x-pixel-purchase:${userId}`

/**
 * Sends X one Purchase per account, on the first completed own deposit.
 *
 * It fires only on a transition this browser saw: the account was seen without
 * a deposit, then with one. An account that deposited before the pixel shipped
 * must not count as a new conversion on its next visit. No amount, no email.
 */
export function reportXFirstDeposit(userId: string | null, firstDepositReceived: boolean | null | undefined): void {
    if (!userId || typeof firstDepositReceived !== 'boolean' || !X_PIXEL_ID || !X_PURCHASE_EVENT_ID) return
    try {
        const key = storageKey(userId)
        const state = localStorage.getItem(key)
        if (!firstDepositReceived) {
            // recorded even before twq loads: the facts can arrive first
            if (!state) localStorage.setItem(key, 'seen')
            return
        }
        const twq = (window as unknown as { twq?: Twq }).twq
        if (state !== 'seen' || typeof twq !== 'function') return
        localStorage.setItem(key, 'sent')
        twq('event', X_PURCHASE_EVENT_ID, {})
    } catch {
        // storage blocked: no once-only guarantee, so send nothing
    }
}
