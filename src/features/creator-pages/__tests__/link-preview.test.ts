/** @jest-environment node */
import { existsSync } from 'fs'
import path from 'path'
import { creatorPageExperiment } from '../experiments'
import { CREATOR_LINK_PREVIEWS, creatorLinkPreview } from '../link-preview'

describe('creator link previews', () => {
    it.each(Object.entries(CREATOR_LINK_PREVIEWS))(
        '%s has a page and the files its image reads',
        (username, preview) => {
            expect(creatorPageExperiment(username)).not.toBeNull()
            for (const file of [preview.portrait, preview.name]) {
                expect(existsSync(path.join(process.cwd(), 'public', 'creator-pages', username, file))).toBe(true)
            }
            // The card has room for three lines of about 11 characters.
            expect(preview.headline.length).toBeLessThanOrEqual(3)
            for (const line of preview.headline) expect(line.length).toBeLessThanOrEqual(12)
        }
    )

    it('finds no preview for a name that is not a creator', () => {
        expect(creatorLinkPreview('constructor')).toBeNull()
        expect(creatorLinkPreview('someoneelse')).toBeNull()
    })
})
