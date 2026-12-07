/**
 * @jest-environment node
 *
 * the invites list decodes GET /points/invites against the openapi schema; an answer the schema
 * rejects is a failed read, so the page showed "Error loading invites!" instead of the list.
 */
import { answer } from '../../../../scripts/screens/adapter'
import { FIXTURES } from '../registry'
import { openApiDecoder } from '@/utils/api-decode'

const decoder = openApiDecoder('GET /points/invites')

describe.each(['rewards-invites', 'rewards-invites-unnamed', 'empty-invites'])('%s fixture', (name) => {
    it('opens the invites page with an answer the page decodes', async () => {
        expect(FIXTURES[name].route).toBe('/rewards/invites')
        // the exact request invitesApi.getInvites makes
        const response = await answer(name, '/points/invites?includePending=false', 'GET')
        expect(response.status).toBe(200)
        expect(decoder.decode(await response.json())).toMatchObject({ ok: true })
    })
})
