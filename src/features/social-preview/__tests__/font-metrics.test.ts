/** @jest-environment node */
import { execFileSync } from 'node:child_process'
import path from 'node:path'

// The widths the cards fit text with must come from the fonts the renderer draws with.
it('font-metrics.generated.json matches the TTFs', () => {
    const root = path.join(__dirname, '..', '..', '..', '..')
    const output = execFileSync(process.execPath, ['scripts/social-preview-font-metrics.mjs', '--check'], {
        cwd: root,
        encoding: 'utf8',
    })
    expect(output).toContain('matches the fonts')
})
