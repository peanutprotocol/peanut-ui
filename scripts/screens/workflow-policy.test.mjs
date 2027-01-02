import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { runInNewContext } from 'node:vm'
import { currentCaptureReview } from './check-review-current.mjs'

const screenLibrary = readFileSync('.github/workflows/screen-library.yml', 'utf8')
const testsWorkflow = readFileSync('.github/workflows/tests.yml', 'utf8')
const baseline = readFileSync('.github/workflows/screen-library-baseline.yml', 'utf8')
const publisher = readFileSync('.github/workflows/screen-library-publish.yml', 'utf8')
const gallery = readFileSync('.github/workflows/screen-library-gallery.yml', 'utf8')
const collections = readFileSync('.github/workflows/screen-library-collection.yml', 'utf8')
const supplyChain = readFileSync('.github/workflows/supply-chain-check.yml', 'utf8')
const publishRun = readFileSync('scripts/screens/publish-run.mjs', 'utf8')
const baselinePublisher = readFileSync('scripts/screens/publish-baseline-viewports.mjs', 'utf8')
const captureDecision = readFileSync('scripts/screens/decide-capture.mjs', 'utf8')

test('main reviews route to an exact full preview without changing integration capture rules', () => {
    assert.match(screenLibrary, /pull_request:\n\s+branches: \[dev, main\]/)
    assert.doesNotMatch(screenLibrary, /github.base_ref == 'main' && github.head_ref == 'dev'/)
    assert.match(screenLibrary, /if \[ "\$GITHUB_BASE_REF" = main \]; then\s+before="\$PR_BASE"/)
    assert.match(screenLibrary, /github.event.action != 'edited' \|\| github.event.changes.base.ref/)
    assert.match(captureDecision, /!releasePreview && event !== 'workflow_dispatch'/)
    assert.match(
        publishRun,
        /if \(releasePreview\) throw new Error\('Release previews require full capture catalogues'\)/
    )
    assert.match(publishRun, /releasePreview \? '\?view=all&layout=paired'/)
})

test('publisher freshness checks bind every main review to its verified head branch', () => {
    const repository = 'peanutprotocol/peanut-ui'
    const head = 'a'.repeat(40)
    const base = 'b'.repeat(40)
    const declaration = publishRun.slice(
        publishRun.indexOf('const currentReleaseReview ='),
        publishRun.indexOf('// Include both sides of a rename')
    )
    assert.ok(declaration, 'publisher must check freshness before upload and comment')
    assert.equal((publishRun.match(/releasePreview && !currentReleaseReview\(\)/g) ?? []).length, 2)
    for (const headRef of ['hotfix/card', 'cherry-pick/123', 'dev']) {
        const pr = {
            number: 42,
            state: 'open',
            draft: false,
            head: { ref: headRef, sha: head, repo: { full_name: repository } },
            base: { ref: 'main', sha: base },
        }
        let live = pr
        const current = runInNewContext(`${declaration}; currentReleaseReview`, {
            api: (path) => {
                assert.equal(path, 'pulls/42')
                return live
            },
            currentCaptureReview,
            pr,
            repo: repository,
            expectedHead: head,
            expectedBase: base,
        })
        assert.equal(current(), true, headRef)
        for (const changed of [
            { ...pr, draft: true },
            { ...pr, state: 'closed' },
            { ...pr, head: { ...pr.head, sha: 'c'.repeat(40) } },
            { ...pr, head: { ...pr.head, ref: 'other' } },
            { ...pr, base: { ...pr.base, sha: 'd'.repeat(40) } },
            { ...pr, base: { ...pr.base, ref: 'dev' } },
            { ...pr, head: { ...pr.head, repo: { full_name: 'fork/peanut-ui' } } },
        ]) {
            live = changed
            assert.equal(current(), false)
        }
    }
})

test('main updates attempt both catalogues and retain the original push boundary in trusted publishing', () => {
    assert.match(screenLibrary, /push:\n\s+branches: \[dev, main\]/)
    assert.match(screenLibrary, /PUSH_BEFORE: \$\{\{ github\.event\.before \}\}/)
    assert.match(screenLibrary, /node scripts\/screens\/capture-revisions\.mjs >> "\$GITHUB_OUTPUT"/)
    const fullCatalogue = /'refs\/heads\/main' && '--full-catalogue'/g
    const after = screenLibrary.slice(
        screenLibrary.indexOf('    capture_after:'),
        screenLibrary.indexOf('    capture_before:')
    )
    const before = screenLibrary.slice(
        screenLibrary.indexOf('    capture_before:'),
        screenLibrary.indexOf('\n    gallery:')
    )
    assert.equal((after.match(fullCatalogue) ?? []).length, 0)
    // The previous main lacks the states a release adds, so its gaps must not fail the run.
    assert.equal((before.match(fullCatalogue) ?? []).length, 0)
    assert.doesNotMatch(readFileSync('.github/workflows/screen-library-baseline.yml', 'utf8'), /--full-catalogue/)
    assert.match(publisher, /PUSH_BEFORE: \$\{\{ github\.event\.before \}\}/)
    for (const field of ['before', 'after'])
        assert.match(
            publisher,
            new RegExp(`MAIN_${field.toUpperCase()}: \\$\\{\\{ github\\.event\\.inputs\\.${field}_sha \\}\\}`)
        )
    assert.match(publishRun, /before: run\.event === 'push' \? process\.env\.PUSH_BEFORE : process\.env\.MAIN_BEFORE/)
})

test('before harness is decided before reuse and base capture runs entirely from target', () => {
    const refs = screenLibrary.slice(screenLibrary.indexOf('    refs:'), screenLibrary.indexOf('    capture_after:'))
    assert.match(refs, /before_harness: \$\{\{ steps\.before_harness\.outputs\.before_harness \|\| 'head' \}\}/)
    assert.match(refs, /node scripts\/screens\/decide-before-harness\.mjs/)
    const before = screenLibrary.slice(
        screenLibrary.indexOf('    capture_before:'),
        screenLibrary.indexOf('\n    gallery:')
    )
    assert.ok(
        before.indexOf('Resolve supported before harness') < before.indexOf('Select verified exact-before capture')
    )
    assert.match(before, /BEFORE_HARNESS: \$\{\{ steps\.harness\.outputs\.mode \}\}/)
    for (const name of [
        'Install base capture tools',
        'Install base pinned browser',
        'Build and capture with base harness',
    ]) {
        const step = before.split(/^ {12}- /m).find((entry) => entry.startsWith(`name: ${name}\n`))
        assert.ok(step, name)
        assert.match(step, /steps\.harness\.outputs\.mode == 'base'/)
        assert.match(step, /steps.current.outputs.current != 'false' && steps.reuse.outputs.reused != 'true'/)
        assert.match(step, /working-directory: target/)
    }
    assert.match(before, /node scripts\/screens\/run-capture\.mjs \. "\$TARGET_SHA" \.\.\/capture/)
    assert.match(before, /node scripts\/screens\/write-before-harness\.mjs \.\.\/capture/)
    assert.equal(
        (
            screenLibrary.match(
                /uses: peanutprotocol\/peanut-ui\/\.github\/workflows\/screen-library-publish.yml@dev/g
            ) ?? []
        ).length,
        2
    )
})

test('fresh base capture retains provenance on a partial failure without suppressing that failure', () => {
    const steps = screenLibrary.split(/^ {12}- /m)
    const capture = steps.find((entry) => entry.startsWith('name: Build and capture with base harness\n'))
    const receipt = steps.find((entry) => entry.startsWith('name: Record base harness provenance\n'))
    assert.ok(capture)
    assert.ok(receipt)
    assert.match(capture, /id: capture_base/)
    assert.match(capture, /write-before-harness\.mjs --prepare-exit-policy \./)
    assert.doesNotMatch(capture, /continue-on-error|\|\|/)
    assert.match(
        receipt,
        /if: \$\{\{ !cancelled\(\) && \(steps\.capture_base\.outcome == 'success' \|\| steps\.capture_base\.outcome == 'failure'\)/
    )
    assert.match(receipt, /BEFORE: \$\{\{ needs\.refs\.outputs\.before \}\}/)
    assert.match(
        receipt,
        /if \[ -f \.\.\/capture\/capture\.json \]; then\s+node scripts\/screens\/write-before-harness\.mjs \.\.\/capture/
    )
})

test('capture workflows run on the standard Ubuntu pool', () => {
    assert.equal((screenLibrary.match(/runs-on: ubuntu-24\.04/g) ?? []).length, 3)
    assert.doesNotMatch(screenLibrary, /runs-on: macos-/)
    assert.match(baseline, /runs-on: ubuntu-24\.04/)
    assert.doesNotMatch(baseline, /runs-on: macos-/)
    assert.equal((collections.match(/runs-on: ubuntu-24\.04/g) ?? []).length, 3)
    assert.doesNotMatch(collections, /runs-on: macos-/)
})

test('main-triggered baseline captures three extra viewports without renaming default artifacts', () => {
    assert.match(baseline, /branches: \[main\]/)
    assert.match(baseline, /git\/ref\/heads\/dev/)
    for (const profile of ['393x852', '440x956', '360x800', '320x712'])
        assert.match(baseline, new RegExp(`name: '${profile}'`))
    assert.match(baseline, /--profile=\$\{\{ matrix\.profile\.name \}\}/)
    assert.match(
        baseline,
        /screen-library-baseline-\$\{\{ needs\.revision\.outputs\.sha \}\}-\$\{\{ matrix\.locale \}\}\$\{\{ matrix\.profile\.artifact_suffix \}\}-\$\{\{ github\.run_attempt \}\}/
    )
    assert.match(baseline, /needs: \[revision, capture\]/)
    assert.match(baseline, /environment: screen-library-deploy/)
    assert.match(baseline, /node scripts\/screens\/publish-baseline-viewports\.mjs/)
})

test('only superseded pull-request captures are cancelled', () => {
    assert.match(screenLibrary, /github\.event_name == 'pull_request'/)
    assert.match(screenLibrary, /format\('pr-\{0\}', github\.event\.pull_request\.number\)/)
    assert.match(screenLibrary, /format\('run-\{0\}', github\.run_id\)/)
    assert.match(screenLibrary, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/)
})

test('collection captures always finalize partial artifacts so missing states can be retried', () => {
    assert.match(collections, /if: \$\{\{ always\(\) && needs\.request\.result == 'success' \}\}/)
    assert.match(collections, /continue-on-error: true/)
    assert.match(collections, /mkdir -p incoming/)
})

test('publisher and deploy reuse one Cloudflare API token during the secret-name transition', () => {
    const declaredInputs = publisher.slice(0, publisher.indexOf('permissions:'))
    assert.match(screenLibrary, /CLOUDFLARE_PUBLISH_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/)
    assert.doesNotMatch(screenLibrary, /^\s+CLOUDFLARE_API_TOKEN:/m)
    assert.match(declaredInputs, /CLOUDFLARE_PUBLISH_TOKEN:\n\s+required: false/)
    assert.match(declaredInputs, /CLOUDFLARE_API_TOKEN:\n\s+required: false/)
    assert.match(gallery, /environment: screen-library-deploy/)
    assert.match(publisher, /uses: peanutprotocol\/peanut-ui\/\.github\/workflows\/screen-library-gallery.yml@dev/)
    assert.match(
        publisher,
        /CLOUDFLARE_PUBLISH_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \|\| secrets\.CLOUDFLARE_PUBLISH_TOKEN \}\}/
    )
    // Scope credentials to each operation, so adding a migration/deployment
    // cannot pass because an unrelated step happens to contain the fallback.
    const token =
        /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \|\| secrets\.CLOUDFLARE_PUBLISH_TOKEN \}\}/
    const stepsOf = (workflow) => workflow.split(/^ {12}- /m).slice(1)
    const operations = [
        [publisher, 'node scripts/screens/publish-run.mjs'],
        [publisher, 'node scripts/screens/rebuild-index.mjs'],
        [gallery, 'node scripts/screens/rebuild-index.mjs'],
        [gallery, 'wrangler d1 migrations apply COMMENTS --remote'],
        [gallery, 'wrangler deploy --config /tmp/screen-gallery/wrangler.json'],
        [gallery, 'wrangler deploy --config /tmp/screen-collections/wrangler.json'],
        [gallery, 'wrangler deploy --config /tmp/screen-library-mcp/wrangler.json'],
    ]
    for (const [workflow, operation] of operations) {
        const matching = stepsOf(workflow).filter((step) => step.includes(operation))
        assert.equal(matching.length, 1, `${operation} must have one explicit workflow step`)
        assert.match(matching[0], token, `${operation} must receive the token fallback`)
    }
    const steps = [...stepsOf(publisher), ...stepsOf(gallery)]
    for (const step of steps.filter((value) => /\bwrangler (?:deploy|d1 migrations apply)\b/.test(value)))
        assert.match(step, token, 'every remote deployment or migration must receive the token fallback')
    for (const declaration of steps.flatMap((value) => value.match(/^\s+CLOUDFLARE_API_TOKEN:[^\n]*/gm) ?? []))
        assert.match(declaration, token, 'every declared Cloudflare token must use the same fallback')
    assert.equal((publisher.match(new RegExp(token.source, 'g')) ?? []).length, 2)
    assert.match(gallery, /CLOUDFLARE_API_TOKEN is missing from the reusable screen-library publisher/)
})

test('immutable uploads run outside the short serialized index refresh', () => {
    assert.doesNotMatch(publisher, /group: screen-library-publisher/)
    assert.match(publisher, /group: screen-library-index/)
    assert.match(publisher, /node scripts\/screens\/rebuild-index\.mjs/)
    assert.match(baseline, /group: screen-library-index/)
    assert.match(baseline, /node scripts\/screens\/rebuild-index\.mjs/)
    assert.match(publishRun, /updateSharedIndexes: false/)
    assert.match(baselinePublisher, /updateSharedIndexes: false/)
})

test('screen tests use supported Node and install the isolated worker dependency before running', () => {
    const job = testsWorkflow.match(/^    screen-tests:\n[\s\S]*?(?=^    [A-Za-z0-9_-]+:\s*$|$(?![\s\S]))/m)?.[0]
    assert.ok(job, 'tests workflow must retain its screen-tests job')

    const nodeVersion = job.match(
        /actions\/setup-node@[^\n]*\n[ \t]+with:\n[ \t]+node-version:\s*["']?([^"'\s]+)["']?/m
    )?.[1]
    assert.ok(nodeVersion, 'screen-tests must declare its Node version')
    assert.match(
        nodeVersion,
        /^(?:22(?:\.x)?|22\.(?:1[3-9]|[2-9]\d)(?:\.\d+)?|(?:2[3-9]|[3-9]\d)(?:\.\d+)?|\d{3,}(?:\.\d+)?|>=22\.13(?:\.\d+)?)$/,
        'screen-tests must resolve to Node 22 latest or Node >=22.13'
    )

    const install = job.indexOf('npm ci --ignore-scripts')
    assert.notEqual(install, -1, 'screen-tests must install the locked deploy package without lifecycle scripts')
    const installStep = job.split(/(?=^[ \t]{12}- )/m).find((step) => step.includes('npm ci --ignore-scripts'))
    assert.ok(installStep, 'deploy dependency installation must be a workflow step')
    assert.match(
        installStep,
        /working-directory:\s*scripts\/screens\/deploy/,
        'npm ci must run in the isolated scripts/screens/deploy package'
    )

    const link = job.search(/^\s+run:\s+ln -s \.\.\/deploy\/node_modules scripts\/screens\/worker\/node_modules\s*$/m)
    assert.notEqual(
        link,
        -1,
        'the ESM worker must resolve the locked deploy dependencies through its node_modules link'
    )
    const testCommand = job.search(/^\s+run:\s+pnpm screens:test\s*$/m)
    assert.notEqual(testCommand, -1, 'the existing screens test command must remain unchanged')
    assert.ok(install < link && link < testCommand, 'install and worker link must precede pnpm screens:test')

    const appWorkflow = testsWorkflow.replace(job, '')
    const unchangedAppNodeVersions = [...appWorkflow.matchAll(/^\s+node-version:\s*["']?([^"'\s]+)["']?\s*$/gm)].map(
        (match) => match[1]
    )
    assert.ok(
        unchangedAppNodeVersions.length > 0 && unchangedAppNodeVersions.every((version) => version === '20'),
        'other application jobs must remain on their existing Node 20 runtime'
    )
})

test('closed review skip propagates through baseline resolution, publication and dependent jobs', () => {
    const publishJob = publisher.slice(publisher.indexOf('\n    publish:'), publisher.indexOf('\n    gallery:'))
    assert.match(publishJob, /mode: \$\{\{ steps\.baseline\.outputs\.mode \}\}/)
    const resolution = publishJob.split(/^ {12}- /m).find((step) => step.startsWith('name: Resolve verified baseline'))
    assert.match(resolution, /node scripts\/screens\/resolve-baseline\.mjs --current >> "\$GITHUB_OUTPUT"/)
    assert.doesNotMatch(resolution, /echo 'mode=(?:external|current)'/)
    const laterSteps = publishJob.slice(publishJob.indexOf('            - name: Download verified baseline'))
    for (const step of laterSteps.split(/^ {12}- /m).filter((step) => step.trim()))
        assert.match(step, /if: steps\.baseline\.outputs\.mode (?:== 'external'|!= 'skip')/)
    const indexJob = publisher.slice(publisher.indexOf('\n    index:'), publisher.indexOf('\n    deploy:'))
    assert.match(indexJob, /if: always\(\) && needs\.publish\.outputs\.mode != 'skip'/)
    const deployJob = publisher.slice(publisher.indexOf('\n    deploy:'))
    assert.match(deployJob, /needs: \[index, publish\]/)
    assert.match(
        deployJob,
        /if: always\(\) && !cancelled\(\) && needs\.index\.result == 'success' && needs\.publish\.outputs\.mode != 'skip'/
    )
    // The route-only gallery job is exclusive to dev pushes; closed PRs cannot enter it.
    const galleryJob = publisher.slice(publisher.indexOf('\n    gallery:'), publisher.indexOf('\n    index:'))
    assert.match(galleryJob, /needs\.route\.result == 'success'/)
    const routeJob = publisher.slice(publisher.indexOf('\n    route:'), publisher.indexOf('\n    publish:'))
    assert.match(routeJob, /github\.event_name == 'push' && github\.ref == 'refs\/heads\/dev'/)
})

test('gallery uses the checked-in bounded diagnostic helper and retains deployment budgets', () => {
    assert.match(gallery, /install -m 700 scripts\/screens\/deploy-operation\.sh \/tmp\/screen-deploy-operation/)
    assert.match(gallery, /timeout-minutes: 10/)
    for (const step of gallery
        .split(/^ {12}- /m)
        .filter((step) => step.includes('run: bash /tmp/screen-deploy-operation')))
        assert.match(step, /timeout-minutes: 5/)
    const helper = readFileSync('scripts/screens/deploy-operation.sh', 'utf8')
    assert.match(helper, /timeout --signal=TERM --kill-after=10s 270s/)
    assert.match(helper, /WRANGLER_LOG_SANITIZE=true/)
    assert.match(helper, /sleep 45/)
    assert.match(helper, /node scripts\/screens\/deploy-diagnostics\.mjs/)
})

test('gallery setup uses its dedicated Access audience without a fallback', () => {
    const step = gallery
        .split(/^ {12}- /m)
        .find((entry) => entry.startsWith('name: Prepare gallery, R2 and optional D1 comments binding\n'))
    assert.ok(step)
    assert.match(step, /^ {18}SCREEN_LIBRARY_ACCESS_AUD: \$\{\{ vars\.SCREEN_LIBRARY_GALLERY_ACCESS_AUD \}\}$/m)
    assert.doesNotMatch(step, /vars\.SCREEN_LIBRARY_ACCESS_AUD\b/)
})

test('collection API and MCP setup retain the shared Access audience', () => {
    const steps = gallery.split(/^ {12}- /m)
    for (const name of ['Prepare collection API Worker', 'Prepare MCP Worker']) {
        const step = steps.find((entry) => entry.startsWith(`name: ${name}\n`))
        assert.ok(step, name)
        assert.match(step, /^ {18}SCREEN_LIBRARY_ACCESS_AUD: \$\{\{ vars\.SCREEN_LIBRARY_ACCESS_AUD \}\}$/m)
    }
})

test('every npm-installed Screen Library package passes the minimum release age check', () => {
    const packages = readdirSync('scripts/screens').filter((name) =>
        existsSync(`scripts/screens/${name}/package-lock.json`)
    )
    assert.ok(packages.length > 0)
    const checked = supplyChain.match(/for package in ([^;\n]+); do\n([\s\S]*?)\n\s+done/)
    assert.ok(checked, 'the workflow must check the packages that pnpm does not install')
    assert.deepEqual(checked[1].trim().split(/\s+/).sort(), packages.sort())
    assert.match(
        checked[2],
        /check-min-release-age\.mjs --head "scripts\/screens\/\$package\/package-lock\.json" --base /
    )
    for (const file of ['package.json', 'package-lock.json'])
        assert.ok(supplyChain.includes(`- 'scripts/screens/*/${file}'`), `a ${file} change must start the check`)
})

test('the release age check still runs for a package that the base branch does not have', () => {
    const loop = supplyChain.match(/for package in [^\n]+; do\n[\s\S]*?\n\s+done/)
    assert.ok(loop)
    const directory = mkdtempSync(join(tmpdir(), 'screen-library-age-'))
    try {
        const command = (name, body) => {
            writeFileSync(join(directory, name), `#!/bin/sh\n${body}\n`)
            chmodSync(join(directory, name), 0o755)
        }
        command('git', 'case "$2" in *new-package*) exit 128 ;; *) echo "{}" ;; esac')
        // The arguments are: script --head <path> --base <path>
        command('node', 'if [ -e "$5" ]; then echo "$3 with base"; else echo "$3 without base"; fi')
        const script = loop[0]
            .replace(/for package in [^;]+;/, 'for package in new-package old-package;')
            .replaceAll('/tmp/', `${directory}/`)
        const run = spawnSync('bash', ['-e', '-c', script], {
            encoding: 'utf8',
            env: { ...process.env, BASE_REF: 'dev', PATH: `${directory}:${process.env.PATH}` },
        })
        assert.equal(run.status, 0, run.stderr)
        assert.deepEqual(run.stdout.trim().split('\n'), [
            'scripts/screens/new-package/package-lock.json without base',
            'scripts/screens/old-package/package-lock.json with base',
        ])
    } finally {
        rmSync(directory, { recursive: true, force: true })
    }
})

test('the release age check finds a new indirect version when only the lockfile changes', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'lockfile-age-'))
    const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString()
    const published = { direct: { '1.0.0': daysAgo(90) }, indirect: { '2.0.0': daysAgo(60), '2.0.1': daysAgo(1) } }
    const asked = []
    const registry = createServer((request, response) => {
        const name = request.url.slice(1)
        asked.push(name)
        if (name === 'throttled') response.statusCode = 429
        response.end(JSON.stringify({ time: published[name] }))
    })
    await new Promise((ready) => registry.listen(0, '127.0.0.1', ready))
    const lockfile = (file, indirect, extra = {}) => {
        const path = join(directory, file)
        const packages = {
            '': { dependencies: { direct: '1.0.0' } },
            'node_modules/direct': { version: '1.0.0' },
            'node_modules/direct/node_modules/indirect': { version: indirect },
            ...extra,
        }
        writeFileSync(path, JSON.stringify({ lockfileVersion: 3, packages }))
        return path
    }
    const check = (head, base) =>
        promisify(execFile)(process.execPath, ['scripts/check-min-release-age.mjs', '--head', head, '--base', base], {
            env: { ...process.env, NPM_REGISTRY: `http://127.0.0.1:${registry.address().port}` },
        })
    try {
        const base = lockfile('base.json', '2.0.0')
        await assert.rejects(check(lockfile('head.json', '2.0.1'), base), (error) => {
            assert.equal(error.code, 1)
            assert.match(error.stderr, /indirect@2\.0\.1/)
            return true
        })
        assert.deepEqual(asked, ['indirect'], 'an unchanged version is not checked again')
        assert.match((await check(base, base)).stdout, /nothing to check/)
        assert.match((await check(base, join(directory, 'missing.json'))).stdout, /all 2 dep\(s\) meet/)
        // The first is refused with HTTP 429, the second has no release date.
        for (const name of ['throttled', 'undated']) {
            const head = lockfile('unverified.json', '2.0.0', { [`node_modules/${name}`]: { version: '3.0.0' } })
            await assert.rejects(check(head, base), (error) => {
                assert.equal(error.code, 1)
                assert.match(error.stderr, new RegExp(`warn ${name}@3\\.0\\.0`))
                return true
            })
            assert.equal(asked.filter((asking) => asking === name).length, 3, 'a failed lookup is tried again')
        }
    } finally {
        registry.close()
        rmSync(directory, { recursive: true, force: true })
    }
})
