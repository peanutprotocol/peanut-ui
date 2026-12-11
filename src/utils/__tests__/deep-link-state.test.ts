import { claimBootRedirect } from '../deep-link-state'

// Made-up id: the shape of the notice link that looped on a bundle without its page.
const TARGET = '/settings/verification/request/?request=made-up-request&msg=kyc.provider_additional_docs_required'

/** The document a failed boot redirect loads next: new module state, the same session storage. */
const nextDocument = (): typeof claimBootRedirect => {
    let claim: typeof claimBootRedirect = () => true
    jest.isolateModules(() => {
        claim = (require('../deep-link-state') as { claimBootRedirect: typeof claimBootRedirect }).claimBootRedirect
    })
    return claim
}

beforeEach(() => {
    sessionStorage.clear()
    jest.useRealTimers()
})

describe('claimBootRedirect (TASK-25775)', () => {
    it('lets a boot redirect run, then refuses the same target on the reload its failure causes', () => {
        expect(claimBootRedirect(TARGET)).toBe(true)
        const second = nextDocument()
        expect(second(TARGET)).toBe(false)
        // the root the second document opens instead routes nowhere deep, so the loop ends here
    })

    it('lets a different target through', () => {
        expect(claimBootRedirect(TARGET)).toBe(true)
        expect(nextDocument()('/profile/statements/?from=2026-11-01&to=2026-11-30')).toBe(true)
    })

    it('lets the same target through again once the earlier redirect is long past', () => {
        jest.useFakeTimers()
        jest.setSystemTime(new Date('2026-12-11T10:00:00Z'))
        expect(claimBootRedirect(TARGET)).toBe(true)
        jest.setSystemTime(new Date('2026-12-11T10:00:11Z'))
        expect(nextDocument()(TARGET)).toBe(true)
    })

    it('lets the redirect run when session storage cannot be read', () => {
        const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('blocked')
        })
        expect(claimBootRedirect(TARGET)).toBe(true)
        expect(claimBootRedirect(TARGET)).toBe(true)
        getItem.mockRestore()
    })
})
