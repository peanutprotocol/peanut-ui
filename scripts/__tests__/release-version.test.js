const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const REPO_ROOT = path.join(__dirname, '..', '..')
const SCRIPT_NAME = 'release-version.mjs'
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', SCRIPT_NAME)

// The script is a CI entrypoint: its contract is stdout + exit code, so run it
// the way the workflows do instead of reaching into its internals. CI checks this
// repo out shallow and the tag list is the whole input, so every case gets its
// own repo with a known history rather than asserting against the checkout.
// `tags` ending in .0 are annotated as store builds, as release-native.yml
// writes them; a store build with another last number goes in `natives`.
function makeRepo(version, { commits = 3, tags = [], natives = [] } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-version-'))
    fs.mkdirSync(path.join(dir, 'scripts'))
    fs.copyFileSync(SCRIPT_PATH, path.join(dir, 'scripts', SCRIPT_NAME))
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version }))
    const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
    git('init', '-q')
    // Hermetic against a developer's global signing config: commit.gpgsign /
    // tag.gpgsign turn these into signed objects and fail without a key.
    git('config', 'commit.gpgsign', 'false')
    git('config', 'tag.gpgsign', 'false')
    for (let i = 0; i < commits; i++) {
        git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', `c${i}`)
    }
    tags.forEach((tag) => {
        if (/^v\d+\.[1-9]\d*\.0$/.test(tag) || natives.includes(tag)) {
            git('-c', 'user.email=t@t', '-c', 'user.name=t', 'tag', '-a', tag, '-m', `Native release ${tag.slice(1)}`)
        } else git('tag', tag)
    })
    natives
        .filter((tag) => !tags.includes(tag))
        .forEach((tag) =>
            git('-c', 'user.email=t@t', '-c', 'user.name=t', 'tag', '-a', tag, '-m', `Native release ${tag.slice(1)}`)
        )
    return dir
}

// `--depth` is silently ignored on plain-path local clones, hence file://.
function makeShallowClone(sourceDir, depth) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-version-shallow-'))
    execFileSync('git', ['clone', '-q', '--depth', String(depth), `file://${sourceDir}`, dir], { stdio: 'ignore' })
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true })
    fs.copyFileSync(SCRIPT_PATH, path.join(dir, 'scripts', SCRIPT_NAME))
    fs.copyFileSync(path.join(sourceDir, 'package.json'), path.join(dir, 'package.json'))
    return dir
}

// Sprint 173 runs Monday 2026-12-14 00:00 UTC to Sunday 2026-12-20 23:59 UTC.
const SPRINT_173 = ['--now', '2026-12-16T12:00:00Z']
const SPRINT_174 = ['--now', '2026-12-23T12:00:00Z']

function run(dir, args) {
    return spawnSync(process.execPath, [path.join(dir, 'scripts', SCRIPT_NAME), ...args], {
        cwd: dir,
        encoding: 'utf-8',
    })
}

describe('release version resolver', () => {
    const repos = []
    afterAll(() => repos.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })))

    function repo(version, options) {
        const dir = makeRepo(version, options)
        repos.push(dir)
        return dir
    }

    describe('native', () => {
        // Release 173 on Monday 15 Dec 2026 is the first store build under the
        // sprint scheme; the store held 1.58.0 the week before.
        it('opens the sprint line at .0 for the first store build of a sprint', () => {
            const dir = repo('1.0.53', { tags: ['v1.57.0', 'ota-1.57.1', 'v1.58.0'] })
            const result = run(dir, ['native', ...SPRINT_173])

            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.73.0')
        })

        it('changes sprint at Monday 00:00 UTC, not a second earlier', () => {
            const dir = repo('1.0.53', { tags: ['v1.58.0'] })
            expect(run(dir, ['native', '--now', '2026-12-13T23:59:59Z']).stdout.trim()).toBe('1.72.0')
            expect(run(dir, ['native', '--now', '2026-12-14T00:00:00Z']).stdout.trim()).toBe('1.73.0')
        })

        it('numbers a second store build in the sprint past every OTA of its line', () => {
            const tags = ['v1.73.0', 'ota-1.73.1', 'ota-1.73.2', 'ota-1.73.3', 'ota-1.73.4']
            expect(run(repo('1.0.53', { tags }), ['native', ...SPRINT_173]).stdout.trim()).toBe('1.73.5')
        })

        it('resets to .0 in the next sprint, after a second store build', () => {
            const dir = repo('1.0.53', { tags: ['v1.73.0', 'ota-1.73.1', 'ota-1.73.3'], natives: ['v1.73.2'] })
            expect(run(dir, ['native', ...SPRINT_173]).stdout.trim()).toBe('1.73.4')
            expect(run(dir, ['native', ...SPRINT_174]).stdout.trim()).toBe('1.74.0')
        })

        it('counts only tags of the major package.json declares', () => {
            const dir = repo('2.0.0', { tags: ['v1.73.0', 'ota-1.73.1', 'v2.72.0'] })
            expect(run(dir, ['native', ...SPRINT_173]).stdout.trim()).toBe('2.73.0')
        })

        // Oct 9 2026: iOS published the 1.10.0 bundle, Android failed, and no
        // v1.10.0 tag was written. Reusing that number collides with the Capgo
        // record after both store uploads, so the next store build counts past it.
        it('counts past an untagged store build that a half-release left in Capgo this sprint', () => {
            const dir = repo('1.0.53', { tags: ['v1.72.0', 'ota-1.72.1'] })
            for (const [reserved, expected] of [
                ['1.73.0', '1.73.1'],
                ['1.73.1-ios', '1.73.2'],
                ['1.73.1', '1.73.2'],
            ]) {
                const result = run(dir, ['native', '--reserved', reserved, ...SPRINT_173])
                expect(result.status).toBe(0)
                expect(result.stdout.trim()).toBe(expected)
            }
        })

        it('opens the new sprint at .0 above a half-release left in an earlier sprint', () => {
            const dir = repo('1.0.53', { tags: ['v1.71.0', 'ota-1.71.1'] })
            expect(run(dir, ['native', '--reserved', '1.72.0', ...SPRINT_173]).stdout.trim()).toBe('1.73.0')
        })

        it('ignores reserved versions at or below the newest store build', () => {
            const dir = repo('1.0.53', { tags: ['v1.73.0'] })
            for (const reserved of ['builtin', '1.72.4-ios', '1.73.0', '1.5.1003-ios', '0.9.0']) {
                expect(run(dir, ['native', '--reserved', reserved, ...SPRINT_173]).stdout.trim()).toBe('1.73.1')
            }
        })

        // Failed OTA runs leave untagged uploads in the line; the OTA counter
        // was never bounded, so neither is this.
        it('counts past any number of untagged uploads in the newest store line', () => {
            const dir = repo('1.0.53', { tags: ['v1.73.0', 'ota-1.73.1'] })
            expect(run(dir, ['native', '--reserved', '1.73.7-ios', ...SPRINT_173]).stdout.trim()).toBe('1.73.8')
        })

        it('refuses a reserved version too far ahead to be a half-release', () => {
            const dir = repo('1.0.53', { tags: ['v1.72.0', 'ota-1.72.1'] })
            expect(run(dir, ['native', '--reserved', '1.73.2', ...SPRINT_173]).stdout.trim()).toBe('1.73.3')
            for (const reserved of ['1.73.3', '1.74.0', '2.1.0', 'garbage']) {
                const result = run(dir, ['native', '--reserved', reserved, ...SPRINT_173])
                expect(result.status).toBe(1)
            }
        })

        // A store build already in a later sprint means the clock is wrong, and a
        // number from it would sort below what the store already holds.
        it('refuses when the newest store build is in a later sprint than the clock', () => {
            const result = run(repo('1.0.53', { tags: ['v1.74.0'] }), ['native', ...SPRINT_173])

            expect(result.status).toBe(1)
            expect(result.stderr).toMatch(/later sprint/)
        })

        // A tagless checkout would silently restart the count, re-shipping one
        // version — the tag list is the registry, so its absence is an error.
        it('fails on a checkout with no tags rather than restarting the count', () => {
            const result = run(repo('1.0.53', { tags: [] }), ['native', ...SPRINT_173])

            expect(result.status).toBe(1)
            expect(result.stderr).toMatch(/fetch-depth/)
        })
    })

    describe('ota', () => {
        it('resolves from an explicitly selected app checkout, not the tooling checkout', () => {
            const tooling = repo('9.0.0', { tags: ['v9.1.0'] })
            const app = repo('1.0.53', { tags: ['v1.6.0', 'ota-1.6.2'] })
            const result = run(tooling, ['ota', '--current', '1.6.2', '--root', app])
            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.6.3')
            expect(run(tooling, ['ota', '--current', '1.6.2', '--root']).status).toBe(1)
        })

        it('advances beyond shipped tags after channels are reset to builtin', () => {
            const result = run(repo('1.0.53', { tags: ['v1.6.0', 'ota-1.6.2'] }), ['ota', '--current', 'builtin'])
            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.6.3')
        })
        it('advances after a partial platform upload', () => {
            const result = run(repo('1.0.53', { tags: ['v1.6.0', 'ota-1.6.2'] }), ['ota', '--current', '1.6.3-ios'])
            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.6.4')
        })

        it('advances one public release after the compatibility bridge was tagged', () => {
            const result = run(repo('1.0.53', { tags: ['v1.6.0', 'ota-1.6.8'] }), ['ota', '--current', '1.6.7'])
            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.6.9')
        })

        it('increments the OTA component within the current build', () => {
            const result = run(repo('1.0.53', { tags: ['v1.5.0'] }), ['ota', '--current', '1.5.3'])

            expect(result.stdout.trim()).toBe('1.5.4')
        })

        // Capgo drops any bundle sorting below the installed binary, so an OTA lane
        // left behind by a fresh native build has to jump to that build, not keep
        // counting under the old one (TASK-21793).
        it('jumps to the newest build when the channel is behind it', () => {
            const result = run(repo('1.0.53', { tags: ['v1.5.0', 'v1.6.0'] }), ['ota', '--current', '1.5.3'])

            expect(result.stdout.trim()).toBe('1.6.1')
        })

        it('clears a prerelease left over from the old hotfix-tag scheme', () => {
            const result = run(repo('1.0.53', { tags: ['v1.5.0'] }), ['ota', '--current', '1.5.2-hotfix1'])

            expect(result.stdout.trim()).toBe('1.5.3')
        })

        // The Oct 9 2026 wedge: the iOS channel served the untagged 1.10.0 and
        // every OTA failed here. The bundle 1.10.1 still sorts above every shipped
        // binary, and its floor comes from the tags, not from this number.
        it('keeps counting in the band of an untagged half-release', () => {
            const dir = repo('1.0.53', { tags: ['v1.9.0', 'ota-1.9.1'] })
            expect(run(dir, ['ota', '--current', '1.10.0']).stdout.trim()).toBe('1.10.1')
            expect(run(dir, ['ota', '--current', '1.10.1-ios']).stdout.trim()).toBe('1.10.2')
        })

        it('counts past OTA tags already shipped in the untagged band', () => {
            const dir = repo('1.0.53', { tags: ['v1.9.0', 'ota-1.10.1', 'ota-1.10.2'] })
            expect(run(dir, ['ota', '--current', '1.10.0']).stdout.trim()).toBe('1.10.3')
        })

        it('keeps counting past failed uploads in the newest store line', () => {
            const dir = repo('1.0.53', { tags: ['v1.73.0', 'ota-1.73.1'] })
            expect(run(dir, ['ota', '--current', '1.73.6-ios', ...SPRINT_173]).stdout.trim()).toBe('1.73.7')
        })

        it('refuses a channel too far ahead of every tag, or in a later sprint', () => {
            const dir = repo('1.0.53', { tags: ['v1.72.0', 'ota-1.72.1'] })
            expect(run(dir, ['ota', '--current', '1.73.2', ...SPRINT_173]).stdout.trim()).toBe('1.73.3')
            for (const current of ['1.73.3', '1.74.0']) {
                const result = run(dir, ['ota', '--current', current, ...SPRINT_173])
                expect(result.status).toBe(1)
                expect(result.stderr).toMatch(/ahead of the newest native build/)
            }
        })

        // The OTA after a second store build sorts above that binary, and the
        // number did not restart at the store build.
        it('counts on past a second store build in the same line', () => {
            const dir = repo('1.0.53', {
                tags: ['v1.73.0', 'ota-1.73.1', 'ota-1.73.2', 'ota-1.73.3', 'ota-1.73.4'],
                natives: ['v1.73.5'],
            })
            for (const current of ['1.73.5', '1.73.4-ios', 'builtin']) {
                expect(run(dir, ['ota', '--current', current, ...SPRINT_173]).stdout.trim()).toBe('1.73.6')
            }
        })

        it('keeps the line of the newest store build after the sprint changes', () => {
            const dir = repo('1.0.53', { tags: ['v1.73.0', 'ota-1.73.1'] })
            expect(run(dir, ['ota', '--current', '1.73.1', ...SPRINT_174]).stdout.trim()).toBe('1.73.2')
        })

        it('refuses a channel in another major', () => {
            const dir = repo('1.0.53', { tags: ['v1.5.0'] })
            expect(run(dir, ['ota', '--current', '2.1.0']).status).toBe(1)
            expect(run(dir, ['ota', '--current', '0.5.3']).status).toBe(1)
        })

        it('refuses before any native release exists', () => {
            const result = run(repo('1.0.53', { tags: ['v1.0.0'] }), ['ota', '--current', '1.0.54'])

            expect(result.status).toBe(1)
            expect(result.stderr).toMatch(/cut a native release/)
        })
    })

    describe('staging', () => {
        // The commit count is what keeps staging and production out of each other's
        // bundle namespace; the build component is what keeps staging above the
        // binary once a native release ships.
        it('rides the current build with the commit count as its OTA component', () => {
            const result = run(repo('1.0.53', { commits: 12, tags: ['v1.5.0'] }), ['staging'])

            expect(result.stdout.trim()).toBe('1.5.12')
        })

        it('rides a second store build of the line too', () => {
            const dir = repo('1.0.53', { commits: 7, tags: ['v1.73.0', 'ota-1.73.1'], natives: ['v1.73.2'] })
            expect(run(dir, ['staging']).stdout.trim()).toBe('1.73.7')
        })

        it('fails on a shallow clone instead of shipping a version under the binary', () => {
            const dir = makeShallowClone(repo('1.0.53', { commits: 5, tags: ['v1.5.0'] }), 2)
            repos.push(dir)
            const result = run(dir, ['staging'])

            expect(result.status).toBe(1)
            expect(result.stderr).toMatch(/shallow clone/)
        })
    })

    describe('native-floor', () => {
        // Only attested native release tags are floors: OTA tags, another major
        // and the off-scheme v2026.02.26 on main must not become a floor.
        it('picks the newest native release tag', () => {
            const result = run(repo('1.0.53', { tags: ['v1.4.0', 'v1.4.2', 'v1.3.0', 'v2.1.0', 'v2026.02.26'] }), [
                'native-floor',
            ])

            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.4.0')
        })

        it('picks a second store build of the line over the first', () => {
            const dir = repo('1.0.53', { tags: ['v1.73.0', 'ota-1.73.1'], natives: ['v1.73.2'] })
            expect(run(dir, ['native-floor']).stdout.trim()).toBe('1.73.2')
        })

        // A missing floor would upload a bundle every shell accepts, including the
        // ones it was not built for — fail the lane instead.
        it('fails when no native release tag exists', () => {
            const result = run(repo('1.0.53', { tags: ['v1.0.0', 'v2026.02.26'] }), ['native-floor'])

            expect(result.status).toBe(1)
            expect(result.stderr).toMatch(/cut a native release/)
        })
    })

    /*
     * newest-native is the provenance input for both production release
     * workflows: it answers "the release this commit must contain". Unlike
     * native-floor it deliberately ignores package.json's major, because the
     * first release of a new major has no floor and skipping the check there is
     * what would let a lagging ref build 2.1.0 without containing v1.6.0.
     */
    describe('newest-native', () => {
        it('does not hide a newer major from a stale release ref', () => {
            const dir = repo('1.0.53', { tags: ['v1.6.0'] })
            const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
            git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'new major')
            git('-c', 'user.email=t@t', '-c', 'user.name=t', 'tag', '-a', 'v2.1.0', '-m', 'Native release 2.1.0')
            git('checkout', '--detach', 'HEAD~1')
            const result = run(dir, ['newest-native'])
            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('2.1.0')
            expect(
                spawnSync('git', ['merge-base', '--is-ancestor', `v${result.stdout.trim()}`, 'HEAD'], { cwd: dir })
                    .status
            ).toBe(1)
        })

        it('picks the newest attested native release across majors', () => {
            const result = run(repo('2.0.0', { tags: ['v1.4.0', 'v1.6.0', 'v1.5.0', 'v2.1.0'] }), ['newest-native'])

            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('2.1.0')
        })

        // The load-bearing case: package.json has moved to a major with no tag
        // yet. native-floor has no answer here and the guard would skip; this
        // must still name v1.6.0 as the release the commit has to contain.
        it('answers for a major that has no release of its own yet', () => {
            const result = run(repo('2.0.0', { tags: ['v1.5.0', 'v1.6.0'] }), ['newest-native'])

            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.6.0')
        })

        it('orders builds numerically, not lexically', () => {
            const result = run(repo('1.0.53', { tags: ['v1.9.0', 'v1.10.0'] }), ['newest-native'])

            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.10.0')
            const sameLine = repo('1.0.53', { tags: ['v1.73.0'], natives: ['v1.73.9', 'v1.73.10'] })
            expect(run(sameLine, ['newest-native']).stdout.trim()).toBe('1.73.10')
        })

        // Same exclusions as native-floor: an OTA tag and the date-shaped
        // v2026.02.26 that really is on main are not native releases.
        it('ignores tags that are not native releases', () => {
            const result = run(repo('1.0.53', { tags: ['v1.6.0', 'v1.6.3', 'v2026.02.26'] }), ['newest-native'])

            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.6.0')
        })

        // `v*` is loose enough that a date-shaped tag can match the release
        // pattern exactly. Unbounded, v2026.02.0 would become the newest release
        // and demand every ref contain a tag that never shipped a binary.
        it('ignores a date-shaped tag that does match the release pattern', () => {
            const result = run(repo('1.0.53', { tags: ['v1.6.0', 'v2026.02.0'] }), ['newest-native'])

            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.6.0')
        })

        it('ignores an unrelated canonical-looking tag without release metadata', () => {
            const dir = repo('1.0.53', { tags: ['v1.6.0'] })
            execFileSync(
                'git',
                ['-c', 'user.email=t@t', '-c', 'user.name=t', 'tag', '-a', 'v2026.2.0', '-m', 'Website snapshot'],
                { cwd: dir }
            )
            expect(run(dir, ['newest-native']).stdout.trim()).toBe('1.6.0')
        })

        it('returns an empty success only for an explicitly allowed empty registry', () => {
            const result = run(repo('1.0.53'), ['newest-native', '--allow-none'])
            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('')
        })

        it('does not mistake an unreadable registry for the first release', () => {
            const dir = repo('1.0.53', { tags: ['v1.6.0'] })
            fs.renameSync(path.join(dir, '.git'), path.join(dir, 'hidden-git'))
            expect(run(dir, ['newest-native', '--allow-none']).status).toBe(1)
        })

        it('rejects shallow history even when no prior release is allowed', () => {
            const dir = makeShallowClone(repo('1.0.53', { tags: ['v1.6.0'] }), 1)
            repos.push(dir)
            const result = run(dir, ['newest-native', '--allow-none'])
            expect(result.status).toBe(1)
            expect(result.stderr).toMatch(/fetch-depth/)
        })

        it('fails when the repository has no native release at all', () => {
            const result = run(repo('1.0.53', { tags: ['v1.0.1', 'v1.0.2'] }), ['newest-native'])

            expect(result.status).toBe(1)
            expect(result.stderr).toMatch(/no attested v<major>\.<line>\.<n> native release/)
        })
    })

    describe('native workflow provenance guard', () => {
        const workflow = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/release-native.yml'), 'utf8')
        const guard = workflow
            .split('- name: Guard release provenance')[1]
            .split('\n            - name: ')[0]
            .split('run: |')[1]
            .split('\n')
            .map((line) => line.replace(/^ {18}/, ''))
            .join('\n')
        const execute = (dir) =>
            spawnSync('bash', ['-euo', 'pipefail', '-c', guard], {
                cwd: dir,
                env: {
                    ...process.env,
                    GITHUB_REF_NAME: 'main',
                    GITHUB_SHA: 'a'.repeat(40),
                    SOURCE_SHA: 'a'.repeat(40),
                },
                encoding: 'utf8',
            })
        it('accepts a verified empty release registry for the first native release', () => {
            expect(execute(repo('1.0.53')).status).toBe(0)
        })
        it('accepts a main commit that contains the newest native release', () => {
            const result = execute(repo('1.0.53', { tags: ['v1.6.0'] }))
            expect(result.status).toBe(0)
            expect(result.stdout).toContain('contains v1.6.0')
        })
        it('does not turn a broken resolver into permission to publish', () => {
            const dir = repo('1.0.53', { tags: ['v1.6.0'] })
            fs.writeFileSync(path.join(dir, 'package.json'), 'invalid JSON')
            expect(execute(dir).status).not.toBe(0)
        })
    })

    describe('validate', () => {
        // `v*` is too loose a glob to reject this, and v2026.02.26 is a real tag on
        // main — it is X.Y.Z shaped, so only the major check catches it.
        it('rejects an off-scheme tag that happens to be X.Y.Z shaped', () => {
            const result = run(repo('1.0.53', { tags: ['v1.5.0'] }), ['validate', '2026.02.26', '--kind', 'native'])

            expect(result.status).toBe(1)
            expect(result.stderr).toMatch(/major 2026/)
        })

        it('passes a second store build of a sprint, which does not end in .0', () => {
            const result = run(repo('1.0.53', { tags: ['v1.73.0'] }), ['validate', '1.73.5', '--kind', 'native'])

            expect(result.status).toBe(0)
        })

        it('rejects an OTA that collides with the JS baked into a binary', () => {
            const result = run(repo('1.0.53', { tags: ['v1.5.0'] }), ['validate', '1.5.0', '--kind', 'ota'])

            expect(result.status).toBe(1)
            expect(result.stderr).toMatch(/baked into a binary/)
        })

        it('passes a well-formed version through', () => {
            const result = run(repo('1.0.53', { tags: ['v1.5.0'] }), ['validate', '1.6.0', '--kind', 'native'])

            expect(result.status).toBe(0)
            expect(result.stdout.trim()).toBe('1.6.0')
        })
    })
})
