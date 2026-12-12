import { deepLinkTargetFailed, markDeepLinkNavigated } from '../deep-link-state'

// Made-up id. A push opens the link as the API sends it; after the route fetch fails, Next loads it with the
// native export's trailing slash (iOS) or without it (Android), and RootRedirect reads it from there.
const LINK = '/settings/verification/request?request=made-up-request&msg=kyc.provider_additional_docs_required'
const RELOADED = '/settings/verification/request/?request=made-up-request&msg=kyc.provider_additional_docs_required'

/** The document a failed navigation loads next: new module state, the same session storage. */
const nextDocument = (): typeof deepLinkTargetFailed => {
    let failed: typeof deepLinkTargetFailed = () => false
    jest.isolateModules(() => {
        failed = (require('../deep-link-state') as { deepLinkTargetFailed: typeof deepLinkTargetFailed })
            .deepLinkTargetFailed
    })
    return failed
}

beforeEach(() => {
    sessionStorage.clear()
    jest.useRealTimers()
})

describe('deepLinkTargetFailed (TASK-25775)', () => {
    it('says the navigation failed when the next document loads the link it navigated to', () => {
        markDeepLinkNavigated(LINK)
        expect(nextDocument()(RELOADED)).toBe(true)
        expect(nextDocument()(LINK)).toBe(true)
    })

    it('says nothing failed for a document at another link, or with no navigation before it', () => {
        expect(nextDocument()(RELOADED)).toBe(false)
        markDeepLinkNavigated(LINK)
        expect(nextDocument()('/profile/statements/?from=2026-11-01&to=2026-11-30')).toBe(false)
    })

    it('says nothing failed once the navigation is long past', () => {
        jest.useFakeTimers()
        jest.setSystemTime(new Date('2026-12-11T10:00:00Z'))
        markDeepLinkNavigated(LINK)
        jest.setSystemTime(new Date('2026-12-11T10:00:11Z'))
        expect(nextDocument()(RELOADED)).toBe(false)
    })

    it('keeps a claim link password out of session storage', () => {
        markDeepLinkNavigated('/claim?c=42161&v=v4.3&i=7#p=made-up-password')
        expect(JSON.stringify({ ...sessionStorage })).not.toContain('made-up-password')
        expect(nextDocument()('/claim/?c=42161&v=v4.3&i=7#p=made-up-password')).toBe(true)
    })
})
