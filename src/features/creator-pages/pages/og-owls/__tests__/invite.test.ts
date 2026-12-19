import { owlInvite } from '../invite'

const invite = '/invite?code=squirrel&badge_campaign=og-owls&utm_source=twitter&utm_medium=social&utm_campaign=og-owls'

describe('OG Owls signup handoff', () => {
    it('keeps the existing tagged invite and accepts the two optional placement values', () => {
        expect(owlInvite({})).toBe(invite)
        expect(owlInvite({ utm_content: 'thread-2', utm_term: 'owls' })).toBe(
            invite + '&utm_content=thread-2&utm_term=owls'
        )
    })

    it('drops ambiguous, unsafe and unrelated values without letting visitors change the campaign', () => {
        expect(
            owlInvite({
                code: 'other',
                badge_campaign: 'other',
                utm_campaign: 'other',
                utm_medium: 'cpc',
                utm_source: 'other',
                utm_content: ['a', 'b'],
                utm_term: 'person@example.com',
                twclid: 'click',
                redirect: 'https://example.com',
            })
        ).toBe(invite)
    })
})
