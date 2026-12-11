/** @jest-environment node */

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { makeRepo } = require('./fixtures/content-publish-repo')

const workflowsDir = path.join(__dirname, '..', '..', '.github', 'workflows')
const SOURCE_GUARD = path.join(__dirname, '..', 'release-source-guard.mjs')

// Execute only the branch guard, never the version resolver or deployment steps.
function guardOf(file) {
    const workflow = fs.readFileSync(path.join(workflowsDir, file), 'utf8')
    if (file === 'release-ota.yml' || file === 'release-native.yml') {
        const step = workflow.slice(workflow.indexOf('- name: Guard release ref'))
        return step
            .match(
                /run: \|\n([\s\S]*?)\n\s+- (?:name: (?:Check out release tooling|Read native-incompatible OTA evidence)|uses: actions\/checkout)/
            )[1]
            .split('\n')
            .map((line) => line.replace(/^ {18}/, ''))
            .join('\n')
    }
    return workflow.match(/if \[ "\$GITHUB_REF_NAME"[^\n]+; then\n[\s\S]*?\n\s+fi/)[0]
}

function run(guard, branch, event = 'push', runAttempt = '1', inputSha = '') {
    return spawnSync('bash', ['-eu', '-c', guard], {
        env: {
            ...process.env,
            GITHUB_REF_NAME: branch,
            GITHUB_EVENT_NAME: event,
            GITHUB_RUN_ATTEMPT: runAttempt,
            GITHUB_SHA: 'a'.repeat(40),
            OTA_SOURCE_SHA: 'a'.repeat(40),
            INPUT_SHA: inputSha,
        },
        encoding: 'utf8',
    })
}

function promotionShell() {
    const workflow = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
    const step = workflow.indexOf('- name: Promote verified bundles to platform production')
    const runStart = workflow.indexOf('run: |', step)
    const nextStep = workflow.indexOf('\n            - name:', runStart)
    return workflow
        .slice(runStart + 'run: |\n'.length, nextStep)
        .split('\n')
        .map((line) => line.replace(/^ {18}/, ''))
        .join('\n')
}

function floorShell() {
    const workflow = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
    const step = workflow.indexOf('- name: Resolve per-platform OTA floors')
    const runStart = workflow.indexOf('run: |', step)
    const nextStep = workflow.indexOf('\n            - name:', runStart)
    return workflow
        .slice(runStart + 'run: |\n'.length, nextStep)
        .split('\n')
        .map((line) => line.replace(/^ {18}/, ''))
        .join('\n')
}

function nativeCompatibilityShell() {
    const workflow = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
    const step = workflow.indexOf('- name: Preflight OTA native compatibility')
    const runStart = workflow.indexOf('run: |', step)
    const nextStep = workflow.indexOf('\n            - name:', runStart)
    return workflow
        .slice(runStart + 'run: |\n'.length, nextStep)
        .split('\n')
        .map((line) => line.replace(/^ {18}/, ''))
        .join('\n')
}

function cutoverDecisionShell() {
    const workflow = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
    const start = workflow.indexOf(
        '                  BRIDGE="$(node ../release-tooling/scripts/capgo-release-guard.mjs bridge-status)"'
    )
    const end = workflow.indexOf(
        '                  CURRENT="$(node ../release-tooling/scripts/capgo-release-guard.mjs current-release)"',
        start
    )
    return workflow
        .slice(start, end)
        .split('\n')
        .map((line) => line.replace(/^ {18}/, ''))
        .join('\n')
}

function runCutoverDecision({ bridge = 'active', androidBridge = 'active', newNative = 'true', marker } = {}) {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ota-cutover-'))
    if (marker !== undefined) {
        fs.mkdirSync(path.join(dir, '.github'))
        fs.writeFileSync(path.join(dir, '.github', 'native-ota-cutover-version'), `${marker}\n`)
    }
    const script = `
        node() {
            case "$*" in
                *android-bridge-status*) printf '%s\\n' "$ANDROID_BRIDGE";;
                *bridge-status*) printf '%s\\n' "$BRIDGE";;
                *native-floor*) printf '1.7.0\\n';;
                *semver-newer*) printf '%s\\n' "$NEW_NATIVE";;
                *) return 1;;
            esac
        }
        ${cutoverDecisionShell()}
        printf '%s\\n' "$MIGRATION_CUTOVER"
    `
    const result = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, BRIDGE: bridge, ANDROID_BRIDGE: androidBridge, NEW_NATIVE: newNative },
    })
    fs.rmSync(dir, { recursive: true, force: true })
    return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr }
}

function runNativeCompatibility(failure) {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ota-native-compat-'))
    const script = `
        node() {
            if [[ "$*" == *newest-native* ]]; then printf '1.6.0\\n'; return; fi
            if [ "$2" = 'v1.6.0' ] && [ "$4" = android ]; then
                if [ "$COMPAT_FAILURE" = drift ]; then
                    echo "this tree's native surface differs from v1.6.0" >&2
                    return 1
                fi
                if [ "$COMPAT_FAILURE" = unrelated ]; then
                    echo 'tag verification failed' >&2
                    return 1
                fi
            fi
            echo 'native surface matches'
        }
        ${nativeCompatibilityShell()}
    `
    const result = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
        encoding: 'utf8',
        env: { ...process.env, RUNNER_TEMP: dir, OTA_SOURCE_SHA: 'a'.repeat(40), COMPAT_FAILURE: failure },
    })
    const markerPath = path.join(dir, 'ota-native-incompatible', 'head.sha')
    const marker = fs.existsSync(markerPath) ? fs.readFileSync(markerPath, 'utf8') : null
    fs.rmSync(dir, { recursive: true, force: true })
    return { status: result.status, marker }
}

function runFloors(bridgeActive, androidBridgeActive = false) {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ota-main-floors-'))
    const output = path.join(dir, 'output')
    const script = `
        node() {
            case "$*" in
                # the newest tag is never the delivery floor (TASK-25355)
                *native-floor*) return 1;;
                *--shared*) printf '1.6.0\\n';;
                *'--platform android'*) printf '1.6.0\\n';;
                *'--platform ios'*) printf '1.5.0\\n';;
                *) return 1;;
            esac
        }
        pnpm() { :; }
        ${floorShell()}
    `
    const result = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
        encoding: 'utf8',
        env: {
            ...process.env,
            BRIDGE_ACTIVE: bridgeActive ? 'active' : 'inactive',
            ANDROID_BRIDGE_ACTIVE: androidBridgeActive ? 'active' : 'inactive',
            MIGRATION_CUTOVER: 'false',
            GITHUB_OUTPUT: output,
        },
    })
    const floors = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : ''
    fs.rmSync(dir, { recursive: true, force: true })
    return { status: result.status, floors }
}

// The main-tip guard runs the real release-source-guard.mjs. Pass `repo` to run
// it inside a repository with real commits; otherwise it runs where no git
// repository exists, so only an unchanged main passes.
function runPromotion({
    firstMainSha,
    staleAfterFirst = false,
    bootstrap = false,
    migration = false,
    iosAlreadyCutOver = false,
    expectedMainSha = 'a'.repeat(40),
    staleMainSha = 'b'.repeat(40),
    repo,
}) {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ota-main-guard-'))
    const gitCalls = path.join(dir, 'git-calls')
    const nodeCalls = path.join(dir, 'node-calls')
    const script = `
        git() {
            if [ "$1" = "ls-remote" ]; then
                COUNT=0
                if [ -f "$GIT_CALLS_FILE" ]; then COUNT="$(cat "$GIT_CALLS_FILE")"; fi
                COUNT=$((COUNT + 1))
                printf '%s' "$COUNT" > "$GIT_CALLS_FILE"
                if [ "$COUNT" -eq 1 ]; then
                    printf '%s\\trefs/heads/main\\n' "$FIRST_MAIN_SHA"
                elif [ "$STALE_AFTER_FIRST" = true ]; then
                    printf '%s\\trefs/heads/main\\n' "$STALE_MAIN_SHA"
                else
                    printf '%s\\trefs/heads/main\\n' "$EXPECTED_MAIN_SHA"
                fi
            else
                command git "$@"
            fi
        }
        node() {
            case "$1" in *release-source-guard.mjs) command node "$SOURCE_GUARD" "$2" "$3"; return;; esac
            printf '%s\\n' "$*" >> "$NODE_CALLS_FILE"
            case "$*" in *current-version*) printf 'previous-%s\\n' "$PLATFORM";; esac
        }
        ${promotionShell()}
    `
    const result = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
        cwd: repo ?? dir,
        encoding: 'utf8',
        env: {
            SOURCE_GUARD,
            ...process.env,
            RELEASE_VERSION: '1.6.4',
            RELEASE_VERSION_IOS: '1.6.4-ios',
            RELEASE_VERSION_ANDROID: '1.6.4-android',
            BRIDGE_ACTIVE: bootstrap ? 'active' : 'inactive',
            ANDROID_BRIDGE_ACTIVE: bootstrap ? 'active' : 'inactive',
            MIGRATION_CUTOVER: migration ? 'true' : 'false',
            IOS_BRIDGE_BEFORE: iosAlreadyCutOver ? 'inactive' : 'active',
            ANDROID_BRIDGE_BEFORE: 'active',
            IOS_BRIDGE_PREVIOUS: bootstrap ? 'inactive' : 'active',
            ANDROID_BRIDGE_PREVIOUS: bootstrap ? 'inactive' : 'active',
            FLOOR_ANDROID: '1.6.0',
            FLOOR_IOS: '1.5.0',
            EXPECTED_MAIN_SHA: expectedMainSha,
            FIRST_MAIN_SHA: firstMainSha,
            STALE_MAIN_SHA: staleMainSha,
            STALE_AFTER_FIRST: String(staleAfterFirst),
            GIT_CALLS_FILE: gitCalls,
            NODE_CALLS_FILE: nodeCalls,
        },
    })
    const calls = fs.existsSync(nodeCalls) ? fs.readFileSync(nodeCalls, 'utf8').trim().split('\n').filter(Boolean) : []
    fs.rmSync(dir, { recursive: true, force: true })
    return { ...result, calls }
}

/*
 * A production OTA reaches every shipped install, and there is exactly one ref
 * it may come from. `dev` and `main` both looked shippable at dispatch time and
 * the older one was picked — bundle 1.6.1 went out from a `main` two days behind
 * the v1.6.0 release. Merging to `main` is now the decision to ship; `dev` goes
 * to staging, which no production device sees.
 */
describe('release-ota.yml publishes main source', () => {
    const guard = guardOf('release-ota.yml')

    it('accepts only the first main push run', () => {
        expect(run(guard, 'main', 'push').status).toBe(0)
        expect(run(guard, 'main', 'push', '2').status).toBe(1)
    })

    // A failed OTA used to need a new main push to retry (Oct 9-11 2026). The
    // retry publishes the main tip only, and the operator must name it.
    it('accepts a dispatch on main only when the sha input names the checked-out main tip', () => {
        expect(run(guard, 'main', 'workflow_dispatch', '1', 'a'.repeat(40)).status).toBe(0)
        expect(run(guard, 'main', 'workflow_dispatch', '2', 'a'.repeat(40)).status).toBe(1)
        const wrong = run(guard, 'main', 'workflow_dispatch', '1', 'b'.repeat(40))
        expect(wrong.status).toBe(1)
        expect(wrong.stderr).toContain('is not the main tip')
        expect(run(guard, 'dev', 'workflow_dispatch', '1', 'a'.repeat(40)).status).toBe(1)
    })

    it.each([
        ['main', 'workflow_dispatch'],
        ['main', 'workflow_run'],
        ['dev', 'workflow_dispatch'],
        ['release/android-kyc', 'workflow_dispatch'],
        ['feature/kyc', 'push'],
        ['', 'workflow_dispatch'],
    ])('refuses %s on %s', (branch, event) => {
        const result = run(guard, branch, event)
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('::error::')
    })

    it('runs on every main push using that exact main commit for tooling and app source', () => {
        const workflow = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
        expect(workflow).toMatch(/push:\n\s+branches: \[main\]/)
        // A content publish moves only the submodule pointer and starts no release.
        // release-source-guard.test.js checks the rest of the list.
        expect(workflow).toMatch(/branches: \[main\]\n(?:\s+#.*\n)*\s+paths-ignore:\n\s+- 'src\/content'\n/)
        const gitmodules = fs.readFileSync(path.join(__dirname, '..', '..', '.gitmodules'), 'utf8')
        expect(gitmodules).toContain('path = src/content\n')
        expect(workflow).toMatch(/workflow_dispatch:\n\s+inputs:\n\s+sha:/)
        expect(workflow).toContain('required: true')
        expect(workflow.match(/github.run_attempt == 1/g)).toHaveLength(3)
        expect(workflow.match(/ref: \$\{\{ github.sha \}\}/g)).toHaveLength(4)
        expect(workflow).toContain('source_sha: ${{ steps.source.outputs.sha }}')
        expect(workflow).toContain('ref: ${{ needs.resolve.outputs.source_sha }}')
        expect(workflow).toContain('path: app')
        expect(workflow).toContain('path: release-tooling')
        expect(workflow).toContain('OTA_SOURCE_SHA: ${{ needs.resolve.outputs.source_sha }}')
    })

    it('holds the iOS delivery floor until the bridge is active', () => {
        expect(runFloors(false)).toEqual({ status: 0, floors: 'android=1.6.0\nios=1.6.0\n' })
        expect(runFloors(true)).toEqual({ status: 0, floors: 'android=1.6.0\nios=1.5.0\n' })
        expect(runFloors(true, true)).toEqual({ status: 0, floors: 'android=1.6.0\nios=1.5.0\n' })
    })

    it('bootstraps both legacy lanes on the first main push', () => {
        const workflow = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
        expect(workflow).toContain('next-ios-bridge')
        expect(workflow).toContain('next-android-bridge')
        expect(workflow).toContain('migration_cutover=$MIGRATION_CUTOVER')
        expect(workflow).toContain('promote-migration-cutover')
        const result = runPromotion({ firstMainSha: 'a'.repeat(40), bootstrap: true })
        expect(result.status).toBe(0)
        expect(result.calls.filter((call) => call.includes('promote-ios-bridge'))).toHaveLength(1)
        expect(result.calls.filter((call) => call.includes('promote-android-bridge'))).toHaveLength(1)
        expect(result.calls.filter((call) => call.includes('promote-production'))).toHaveLength(0)
    })

    it('cuts over active legacy lanes only after a reviewed version marker lands on main', () => {
        expect(runCutoverDecision().status).toBe(1)
        expect(runCutoverDecision({ marker: '1.6.0' }).status).toBe(1)
        expect(runCutoverDecision({ marker: '1.7.0' })).toMatchObject({ status: 0, stdout: 'true' })
        expect(runCutoverDecision({ marker: '1.7.0', bridge: 'inactive' })).toMatchObject({
            status: 0,
            stdout: 'true',
        })
        expect(runCutoverDecision({ marker: '1.7.0', bridge: 'inactive', androidBridge: 'inactive' })).toMatchObject({
            status: 0,
            stdout: 'false',
        })
        expect(runCutoverDecision({ marker: '1.7.0', newNative: 'false' }).status).toBe(1)
    })

    it('rechecks main after the build and immediately before each platform promotion', () => {
        const workflow = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
        const afterBuild = workflow.indexOf('- name: Guard current main after build')
        const build = workflow.indexOf('- name: Build native static export')
        const verifyBundles = workflow.indexOf('- name: Verify the floors reached the bundles')
        const promotion = workflow.indexOf('- name: Promote verified bundles to platform production')
        const perPlatformGuard = workflow.indexOf('guard_current_main\n                    # Bundle selection')

        expect(build).toBeLessThan(afterBuild)
        expect(afterBuild).toBeLessThan(verifyBundles)
        expect(verifyBundles).toBeLessThan(promotion)
        expect(perPlatformGuard).toBeGreaterThan(promotion)
        expect(workflow.match(/git ls-remote origin refs\/heads\/main/g)).toHaveLength(3)
        expect(workflow).toContain('EXPECTED_MAIN_SHA: ${{ needs.resolve.outputs.source_sha }}')
        expect(workflow).toContain('guard_current_main\n                    # Bundle selection and rollout disablement')
    })

    it('runs every main-tip guard through release-source-guard.mjs and keeps the error messages', () => {
        const workflow = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
        expect(workflow.match(/node \.\.\/release-tooling\/scripts\/release-source-guard\.mjs/g)).toHaveLength(3)
        expect(workflow).not.toContain('"$LATEST_MAIN_SHA" != "$EXPECTED_MAIN_SHA"')
        expect(workflow).toContain('main advanced while the OTA source was selected')
        expect(workflow).toContain('main advanced during the build')
        expect(workflow).toContain('main advanced before production promotion')
    })

    it('keeps promoting when main moved by a content publish only', () => {
        const repo = makeRepo()
        try {
            const result = runPromotion({
                expectedMainSha: repo.source,
                firstMainSha: repo.content,
                staleMainSha: repo.secondContent,
                staleAfterFirst: true,
                repo: repo.dir,
            })
            expect(result.status).toBe(0)
            expect(result.calls.filter((call) => call.includes('promote-production'))).toHaveLength(2)
            expect(result.calls.filter((call) => call.includes('restore-production'))).toHaveLength(0)
        } finally {
            fs.rmSync(repo.dir, { recursive: true, force: true })
        }
    })

    it('stops before any Capgo mutation when main moved by code, with or without content', () => {
        const repo = makeRepo()
        try {
            for (const tip of [repo.code, repo.mixed, repo.contentThenCode]) {
                const result = runPromotion({ expectedMainSha: repo.source, firstMainSha: tip, repo: repo.dir })
                expect(result.status).toBe(1)
                expect(result.calls).toEqual([])
                expect(result.stderr).toContain('main advanced before production promotion')
            }
        } finally {
            fs.rmSync(repo.dir, { recursive: true, force: true })
        }
    })

    it('stops before any Capgo mutation when main advanced before the first platform', () => {
        const result = runPromotion({ firstMainSha: 'b'.repeat(40) })

        expect(result.status).toBe(1)
        expect(result.calls).toEqual([])
    })

    it('stops before the second platform when main advances between promotions', () => {
        const result = runPromotion({ firstMainSha: 'a'.repeat(40), staleAfterFirst: true })

        expect(result.status).toBe(1)
        expect(result.calls.filter((call) => call.includes('promote-production'))).toHaveLength(1)
        expect(result.calls.filter((call) => call.includes('verify-production'))).toHaveLength(1)
    })

    // Both channels must serve one release: the first platform goes back when
    // the second cannot follow.
    it('returns the first platform channel to its previous bundle when the second promotion stops', () => {
        const result = runPromotion({ firstMainSha: 'a'.repeat(40), staleAfterFirst: true })
        const restores = result.calls.filter((call) => call.includes('restore-production'))
        expect(restores).toHaveLength(1)
        expect(result.calls.indexOf(restores[0])).toBeGreaterThan(
            result.calls.findIndex((call) => call.includes('promote-production'))
        )
        expect(result.stderr).toContain('returning the ios channel to previous-ios')

        const clean = runPromotion({ firstMainSha: 'a'.repeat(40) })
        expect(clean.status).toBe(0)
        expect(clean.calls.filter((call) => call.includes('restore-production'))).toHaveLength(0)
    })

    it('cuts over each legacy platform and resumes a partially completed cutover', () => {
        const first = runPromotion({ firstMainSha: 'a'.repeat(40), migration: true })
        expect(first.status).toBe(0)
        expect(first.calls.filter((call) => call.includes('promote-migration-cutover'))).toHaveLength(2)

        const resume = runPromotion({ firstMainSha: 'a'.repeat(40), migration: true, iosAlreadyCutOver: true })
        expect(resume.status).toBe(0)
        expect(resume.calls.filter((call) => call.includes('promote-migration-cutover'))).toHaveLength(1)
        expect(resume.calls.filter((call) => call.includes('promote-production'))).toHaveLength(1)
    })
})

function runNative(
    guard,
    branch,
    event,
    {
        mainTip = 'a'.repeat(40),
        otaSha = 'a'.repeat(40),
        runAttempt = '1',
        otaRunAttempt = '1',
        otaEvent = 'push',
        inputSha = '',
    } = {}
) {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'native-guard-'))
    const output = path.join(dir, 'output')
    const script = `
        git() {
            if [ "$1" = "ls-remote" ]; then
                printf '%s\\trefs/heads/main\\n' "$MAIN_TIP"
            else command git "$@"; fi
        }
        ${guard}
    `
    const result = spawnSync('bash', ['-eu', '-c', script], {
        env: {
            ...process.env,
            GITHUB_REF_NAME: branch,
            GITHUB_REF_TYPE: 'branch',
            GITHUB_EVENT_NAME: event,
            GITHUB_REPOSITORY: 'peanutprotocol/peanut-ui',
            GITHUB_RUN_ATTEMPT: runAttempt,
            GITHUB_SHA: 'a'.repeat(40),
            GITHUB_OUTPUT: output,
            OTA_SOURCE_SHA: otaSha,
            OTA_RUN_ATTEMPT: otaRunAttempt,
            OTA_TRIGGER_EVENT: otaEvent,
            INPUT_SHA: inputSha,
            MAIN_TIP: mainTip,
        },
        encoding: 'utf8',
    })
    const outputs = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : ''
    fs.rmSync(dir, { recursive: true, force: true })
    return { ...result, outputs }
}

function nativeMainGuardShell() {
    const workflow = fs.readFileSync(path.join(workflowsDir, 'release-native.yml'), 'utf8')
    const step = workflow.indexOf('- name: Guard current main')
    const runStart = workflow.indexOf('run: |', step)
    const nextStep = workflow.indexOf('\n            - name:', runStart)
    return workflow
        .slice(runStart + 'run: |\n'.length, nextStep)
        .split('\n')
        .map((line) => line.replace(/^ {18}/, ''))
        .join('\n')
}

function runNativeMainGuard(repo, { workflowSha, mainTip }) {
    const script = `
        git() {
            if [ "$1" = "ls-remote" ]; then
                printf '%s\\trefs/heads/main\\n' "$MAIN_TIP"
            else command git "$@"; fi
        }
        node() {
            [ "$1" = scripts/release-source-guard.mjs ] || return 1
            shift
            command node "$SOURCE_GUARD" "$@"
        }
        ${nativeMainGuardShell()}
    `
    return spawnSync('bash', ['-eu', '-c', script], {
        cwd: repo.dir,
        env: {
            ...process.env,
            GITHUB_SHA: workflowSha,
            SOURCE_SHA: repo.source,
            MAIN_TIP: mainTip,
            SOURCE_GUARD,
        },
        encoding: 'utf8',
    })
}

function runNativeFloor(platform, bridgeStatus) {
    const workflow = fs.readFileSync(path.join(workflowsDir, `${platform}-release.yml`), 'utf8')
    const step = workflow.slice(workflow.indexOf('- name: Check production OTA floor'))
    const shell = step
        .match(/run: \|\n([\s\S]*?)\n\s+- name:/)[1]
        .split('\n')
        .map((line) => line.replace(/^ {18}/, ''))
        .join('\n')
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'native-floor-'))
    const output = path.join(dir, 'output')
    const callsFile = path.join(dir, 'calls')
    const script = `
        node() {
            printf '%s\\n' "$*" >> "$CALLS_FILE"
            case "$*" in
                *bridge-status*) printf '%s\\n' "$BRIDGE_STATUS" ;;
                *current-version*) printf 'builtin\\n' ;;
                *) return 1 ;;
            esac
        }
        ${shell}
    `
    const result = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
        env: {
            ...process.env,
            PRERELEASE: 'false',
            BRIDGE_STATUS: bridgeStatus,
            GITHUB_OUTPUT: output,
            CALLS_FILE: callsFile,
        },
        encoding: 'utf8',
    })
    const outputs = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : ''
    const calls = fs.existsSync(callsFile) ? fs.readFileSync(callsFile, 'utf8') : ''
    fs.rmSync(dir, { recursive: true, force: true })
    return { ...result, outputs, calls }
}

describe('native release source branch', () => {
    const guard = guardOf('release-native.yml')

    it('accepts only the first main-push OTA completion', () => {
        const result = runNative(guard, 'main', 'workflow_run')
        expect(result.status).toBe(0)
        expect(result.outputs).toBe(`sha=${'a'.repeat(40)}\n`)
    })

    it('accepts a dispatched OTA and a guarded dispatch of the current main tip', () => {
        expect(runNative(guard, 'main', 'workflow_run', { otaEvent: 'workflow_dispatch' }).status).toBe(0)
        expect(runNative(guard, 'main', 'workflow_dispatch', { inputSha: 'a'.repeat(40) }).status).toBe(0)
    })

    it.each([
        ['dev dispatch', 'dev', 'workflow_dispatch', { inputSha: 'a'.repeat(40) }],
        ['rerun of native workflow', 'main', 'workflow_run', { runAttempt: '2' }],
        ['rerun of OTA workflow', 'main', 'workflow_run', { otaRunAttempt: '2' }],
        ['OTA from another event', 'main', 'workflow_run', { otaEvent: 'schedule' }],
        ['dispatch without the sha input', 'main', 'workflow_dispatch', {}],
        ['dispatch naming another sha', 'main', 'workflow_dispatch', { inputSha: 'b'.repeat(40) }],
        ['rerun of a dispatch', 'main', 'workflow_dispatch', { inputSha: 'a'.repeat(40), runAttempt: '2' }],
    ])('refuses %s', (_case, branch, event, options) => {
        expect(runNative(guard, branch, event, options).status).toBe(1)
    })

    // In a workflow_run, GITHUB_SHA is the main tip when the OTA finished. The
    // OTA's own commit is the release; the next step checks how main moved.
    it('selects the commit the OTA shipped, or the dispatched main tip', () => {
        const fromOta = runNative(guard, 'main', 'workflow_run', { otaSha: 'b'.repeat(40) })
        expect(fromOta.status).toBe(0)
        expect(fromOta.outputs).toBe(`sha=${'b'.repeat(40)}\n`)
        const dispatched = runNative(guard, 'main', 'workflow_dispatch', { inputSha: 'a'.repeat(40) })
        expect(dispatched.outputs).toBe(`sha=${'a'.repeat(40)}\n`)
    })

    describe('when main moved after the OTA started', () => {
        let repo
        beforeAll(() => {
            repo = makeRepo()
        })
        afterAll(() => {
            fs.rmSync(repo.dir, { recursive: true, force: true })
        })

        it('builds the OTA commit when main is unchanged or moved by content publishes only', () => {
            expect(runNativeMainGuard(repo, { workflowSha: repo.source, mainTip: repo.source }).status).toBe(0)
            expect(runNativeMainGuard(repo, { workflowSha: repo.content, mainTip: repo.content }).status).toBe(0)
            expect(runNativeMainGuard(repo, { workflowSha: repo.content, mainTip: repo.secondContent }).status).toBe(0)
        })

        it.each(['code', 'mixed', 'contentThenCode'])(
            'stops when main moved by %s before the workflow started',
            (tip) => {
                const result = runNativeMainGuard(repo, { workflowSha: repo[tip], mainTip: repo[tip] })
                expect(result.status).toBe(1)
                expect(result.stderr).toContain('main advanced between OTA and native workflow start')
            }
        )

        it.each(['code', 'mixed', 'contentThenCode'])('stops when main moved by %s after the handoff', (tip) => {
            const result = runNativeMainGuard(repo, { workflowSha: repo.content, mainTip: repo[tip] })
            expect(result.status).toBe(1)
            expect(result.stderr).toContain('main advanced after the OTA handoff')
        })
    })

    it.each(['dev', 'release/android-kyc', 'feature/kyc'])('refuses %s', (branch) => {
        const result = runNative(guard, branch, 'workflow_run')
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('::error::')
    })

    it('has one guarded manual retry and no tag-push path into any native build', () => {
        const workflow = fs.readFileSync(path.join(workflowsDir, 'release-native.yml'), 'utf8')
        expect(workflow).toMatch(/workflow_dispatch:\n\s+inputs:\n\s+sha:/)
        expect(workflow).toContain('github.run_attempt == 1')
        expect(workflow).toContain('track: internal')
        expect(workflow.match(/prerelease: false/g)).toHaveLength(2)
        for (const platform of ['ios', 'android']) {
            const callee = fs.readFileSync(path.join(workflowsDir, `${platform}-release.yml`), 'utf8')
            const triggers = callee.slice(callee.indexOf('on:\n'), callee.indexOf('\npermissions:'))
            expect(triggers).toContain('workflow_call:')
            expect(triggers).not.toContain('workflow_dispatch:')
            expect(triggers).not.toContain('push:')
            expect(callee).toContain("github.workflow == 'App Release Android & iOS'")
            expect(callee).toContain("github.ref == 'refs/heads/main' && github.run_attempt == 1")
            expect(callee).toContain(
                "github.event_name == 'workflow_run' && github.event.workflow_run.run_attempt == 1"
            )
        }
    })

    it('only hands success or an attested native-incompatible OTA to the store build', () => {
        const workflow = fs.readFileSync(path.join(workflowsDir, 'release-native.yml'), 'utf8')
        const otaWorkflow = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
        expect(workflow).toMatch(/workflow_run:\n\s+workflows: \['App Release OTA'\]/)
        expect(workflow).toContain("github.event.workflow_run.event == 'push'")
        expect(workflow).toContain("github.event.workflow_run.conclusion == 'success'")
        expect(workflow).toContain("github.event.workflow_run.conclusion == 'failure'")
        expect(workflow).toContain('name: ota-native-incompatible-${{ github.event.workflow_run.id }}')
        expect(workflow).toContain('run-id: ${{ github.event.workflow_run.id }}')
        expect(workflow).toContain('$(cat ota-native-incompatible/head.sha)" != "$OTA_SOURCE_SHA"')
        expect(otaWorkflow).toContain('name: ota-native-incompatible-${{ github.run_id }}')
        expect(runNativeCompatibility('none')).toEqual({ status: 0, marker: null })
        expect(runNativeCompatibility('drift')).toEqual({ status: 1, marker: `${'a'.repeat(40)}\n` })
        expect(runNativeCompatibility('unrelated')).toEqual({ status: 1, marker: null })
    })

    it('uses one native version and the Play internal track after a permitted main-push OTA', () => {
        const workflow = fs.readFileSync(path.join(workflowsDir, 'release-native.yml'), 'utf8')
        // Every job builds, promotes and tags the selected commit, not the main tip.
        expect(workflow).toContain('sha: ${{ steps.guard.outputs.sha }}')
        expect(workflow).toContain('ref: ${{ steps.guard.outputs.sha }}')
        expect(workflow.match(/ref: \$\{\{ needs.resolve.outputs.sha \}\}/g)).toHaveLength(2)
        expect(workflow.match(/sourceSha: \$\{\{ needs.resolve.outputs.sha \}\}/g)).toHaveLength(2)
        expect(workflow).toContain('OTA_SOURCE_SHA: ${{ needs.resolve.outputs.sha }}')
        // Only the failure alert reads the main tip, for its alert script.
        expect(workflow.match(/ref: \$\{\{ github.sha \}\}/g)).toHaveLength(1)
        for (const platform of ['ios', 'android']) {
            const callee = fs.readFileSync(path.join(workflowsDir, `${platform}-release.yml`), 'utf8')
            expect(callee).toMatch(/sourceSha:\n\s+description: .*\n\s+required: true/)
            expect(callee).toContain('ref: ${{ inputs.sourceSha }}')
            expect(callee).toContain('OTA_SOURCE_SHA: ${{ inputs.sourceSha }}')
            expect(callee).not.toContain('GITHUB_SHA')
            expect(callee.match(/actions\/checkout@/g)).toHaveLength(
                callee.match(/ref: \$\{\{ inputs.sourceSha \}\}/g).length
            )
        }
        expect(workflow).toContain('queue: max')
        expect(workflow).not.toContain('Require compatible production OTA lanes before either store upload')
        expect(workflow).not.toContain('nativeFirst')
        expect(workflow).toContain('track: internal')
        expect(workflow.match(/versionName: \$\{\{ needs.resolve.outputs.version \}\}/g)).toHaveLength(2)
    })

    it.each(['ios', 'android'])('keeps the %s legacy lane during store builds', (platform) => {
        const workflow = fs.readFileSync(path.join(workflowsDir, `${platform}-release.yml`), 'utf8')
        expect(workflow).toContain('run: bash scripts/publish-native-ota.sh')
        expect(workflow).not.toContain('channel currentBundle production')
        expect(workflow).not.toContain('--channel production')
        expect(workflow).toContain('echo "needs_ota=false" >> "$GITHUB_OUTPUT"')
        expect(workflow).not.toContain('nativeFirst')
    })

    it.each(['ios', 'android'])('builds %s after an incompatible OTA without moving its old channel', (platform) => {
        const legacy = runNativeFloor(platform, 'active')
        expect(legacy.status).toBe(0)
        expect(legacy.outputs).toBe('needs_ota=false\n')
        expect(legacy.calls).not.toContain('check-native-ota-surface')

        const nativeFloored = runNativeFloor(platform, 'inactive')
        expect(nativeFloored.status).toBe(0)
        expect(nativeFloored.outputs).toBe('needs_ota=true\n')
    })
})

it.each(['ios', 'android'])('has no manually dispatched %s OTA recovery workflow', (platform) => {
    expect(fs.existsSync(path.join(workflowsDir, `release-${platform}-legacy-bridge.yml`))).toBe(false)
})

describe('android-release.yml release branches', () => {
    const file = 'android-release.yml'
    const guard = guardOf(file)

    it.each(['dev', 'main', 'release/android-kyc'])('accepts %s', (branch) => {
        expect(run(guard, branch).status).toBe(0)
    })

    it.each(['feature/kyc', 'release/other', 'main-fix', ''])('rejects unrelated branch %s', (branch) => {
        const result = run(guard, branch)
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('::error::')
    })
})

function runNativePromotion({ iosNeedsOta = 'true', androidNeedsOta = 'true', failOn = '' } = {}) {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'native-promote-'))
    const calls = path.join(dir, 'calls')
    const script = `
        node() {
            printf 'node %s %s %s\\n' "$PLATFORM" "$2" "\${PREVIOUS_VERSION:-}" >> "$CALLS_FILE"
            if [ "$2" = restore-production ]; then return 0; fi
            printf 'old-%s\\n' "$PLATFORM"
        }
        bash() {
            printf 'publish %s %s\\n' "$PLATFORM" "$PUBLISH_STAGE" >> "$CALLS_FILE"
            [ "$PLATFORM" != "$FAIL_ON" ]
        }
        source scripts/promote-native-ota.sh
    `
    const result = spawnSync('/bin/bash', ['-c', script], {
        cwd: path.join(__dirname, '..', '..'),
        encoding: 'utf8',
        env: {
            ...process.env,
            VERSION: '1.11.0',
            IOS_NEEDS_OTA: iosNeedsOta,
            ANDROID_NEEDS_OTA: androidNeedsOta,
            FAIL_ON: failOn,
            CALLS_FILE: calls,
        },
    })
    const lines = fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) : []
    fs.rmSync(dir, { recursive: true, force: true })
    return { status: result.status, calls: lines, stderr: result.stderr }
}

/*
 * Oct 7 and Oct 9 2026: each platform job promoted its own Capgo channel before
 * the other platform finished. One failed, no tag was written, and every later
 * OTA stopped on a channel ahead of the newest tag.
 */
describe('store builds never half-release', () => {
    const native = fs.readFileSync(path.join(workflowsDir, 'release-native.yml'), 'utf8')

    it.each(['ios', 'android'])('the %s job uploads to the candidate channel and promotes nothing', (platform) => {
        const callee = fs.readFileSync(path.join(workflowsDir, `${platform}-release.yml`), 'utf8')
        expect(callee).toContain('PUBLISH_STAGE: upload')
        expect(callee).not.toContain('PUBLISH_STAGE: promote')
        expect(callee).not.toContain('promote-production')
        expect(callee).toContain('needs_ota:')
    })

    it('promotes both channels in one job after both platforms, and tags only after it', () => {
        expect(native).toContain(
            'needs: [resolve, ios, android]\n        if: ${{ github.run_attempt == 1 }}\n        runs-on: ubuntu-latest\n        environment: Production'
        )
        expect(native).toContain('run: bash scripts/promote-native-ota.sh')
        expect(native).toContain('IOS_NEEDS_OTA: ${{ needs.ios.outputs.needs_ota }}')
        expect(native).toContain('ANDROID_NEEDS_OTA: ${{ needs.android.outputs.needs_ota }}')
        expect(native).toContain('needs: [resolve, ios, android, publish]')
        expect(native.indexOf('    publish:')).toBeLessThan(native.indexOf('    tag:'))
    })

    it('numbers the store build past every version Capgo already holds', () => {
        expect(native).toContain('RESERVED="$(node scripts/capgo-release-guard.mjs reserved-release)"')
        expect(native).toContain('node scripts/release-version.mjs native --reserved "$RESERVED"')
    })

    it('promotes each platform that needs the bundle, in order', () => {
        const result = runNativePromotion()
        expect(result.status).toBe(0)
        expect(result.calls.filter((call) => call.startsWith('publish'))).toEqual([
            'publish ios promote',
            'publish android promote',
        ])
        expect(result.calls.some((call) => call.includes('restore-production'))).toBe(false)
    })

    it('returns the first channel to its previous bundle when the second promotion fails', () => {
        const result = runNativePromotion({ failOn: 'android' })
        expect(result.status).toBe(1)
        expect(result.calls.filter((call) => call.includes('restore-production'))).toEqual([
            'node ios restore-production old-ios',
            'node android restore-production old-android',
        ])
    })

    it('skips platforms whose legacy bridge keeps the old channel, and does nothing when none need it', () => {
        const iosOnly = runNativePromotion({ androidNeedsOta: 'false' })
        expect(iosOnly.status).toBe(0)
        expect(iosOnly.calls.filter((call) => call.startsWith('publish'))).toEqual(['publish ios promote'])
        const none = runNativePromotion({ iosNeedsOta: 'false', androidNeedsOta: 'false' })
        expect(none.status).toBe(0)
        expect(none.calls).toEqual([])
    })

    it('alerts on any failed job, and the OTA workflow skips the planned native handoff', () => {
        const ota = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
        expect(native).toContain("if: ${{ always() && contains(needs.*.result, 'failure') }}")
        expect(native).toContain('needs: [resolve, ios, android, publish, tag]')
        expect(ota).toContain(
            "if: ${{ always() && contains(needs.*.result, 'failure') && needs.deploy.outputs.native_incompatible != 'true' }}"
        )
        for (const workflow of [native, ota]) {
            expect(workflow).toContain(
                'DISCORD_WEBHOOK: ${{ secrets.RELEASE_ALERT_DISCORD_WEBHOOK || secrets.CONTENT_PIPELINE_DISCORD_WEBHOOK }}'
            )
            expect(workflow).toContain('bash scripts/post-release-alert.sh')
        }
    })
})

describe('an unchanged bundle ships nothing, and any doubt releases', () => {
    const ota = fs.readFileSync(path.join(workflowsDir, 'release-ota.yml'), 'utf8')
    const native = fs.readFileSync(path.join(workflowsDir, 'release-native.yml'), 'utf8')

    function compareShell() {
        const step = ota.indexOf('- name: Compare the bundle with production')
        const runStart = ota.indexOf('run: |', step)
        const nextStep = ota.indexOf('\n            # release-native.yml reads this marker', runStart)
        return ota
            .slice(runStart + 'run: |\n'.length, nextStep)
            .split('\n')
            .map((line) => line.replace(/^ {18}/, ''))
            .join('\n')
    }

    // GitHub runs a step as `bash -e -o pipefail`; continue-on-error turns a
    // failed step into "release as usual" because skip=true is never written.
    function runCompare({ event = 'push', cutover = 'false', bootstrap = 'active', fail = '', same = true } = {}) {
        const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ota-compare-step-'))
        fs.mkdirSync(path.join(dir, '.next'))
        fs.writeFileSync(path.join(dir, '.next', 'BUILD_ID'), 'buildIdAAAAAAAAAAAAAA')
        const script = `
            git() { printf 'abc1234\\n'; }
            node() {
                case "$*" in
                    *" digest "*) [ "$FAIL" = digest ] && return 1; printf 'sha256:%064d\\n' 0;;
                    *live-source*) [ "$FAIL" = "live-$PLATFORM" ] && return 1; printf '%040d\\n' 0;;
                    *" compare "*) [ "$SAME" = true ];;
                    *) return 1;;
                esac
            }
            ${compareShell()}
        `
        const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', script], {
            cwd: dir,
            encoding: 'utf8',
            env: {
                ...process.env,
                GITHUB_EVENT_NAME: event,
                GITHUB_OUTPUT: path.join(dir, 'output'),
                GITHUB_STEP_SUMMARY: path.join(dir, 'summary'),
                RUNNER_TEMP: dir,
                OTA_SOURCE_SHA: 'a'.repeat(40),
                OTA_DISPLAY_VERSION: '1.45.1',
                MIGRATION_CUTOVER: cutover,
                IOS_BRIDGE_PREVIOUS: bootstrap,
                ANDROID_BRIDGE_PREVIOUS: 'active',
                FAIL: fail,
                SAME: String(same),
            },
        })
        const read = (file) =>
            fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), 'utf8') : ''
        const outcome = { status: result.status, output: read('output'), marker: read('ota-bundle-unchanged/head.sha') }
        fs.rmSync(dir, { recursive: true, force: true })
        return outcome
    }

    it('skips only a plain main push whose bundle both production channels serve', () => {
        const skipped = runCompare()
        expect(skipped.status).toBe(0)
        expect(skipped.output).toBe(`digest=sha256:${'0'.repeat(64)}\nskip=true\n`)
        expect(skipped.marker).toBe(`${'a'.repeat(40)}\n`)
    })

    it.each([
        ['a different bundle', { same: false }],
        ['a dispatch', { event: 'workflow_dispatch' }],
        ['a cutover', { cutover: 'true' }],
        ['a bridge bootstrap', { bootstrap: 'inactive' }],
        ['an unreadable iOS channel', { fail: 'live-ios' }],
        ['an unreadable Android channel', { fail: 'live-android' }],
        ['a digest error', { fail: 'digest' }],
    ])('releases on %s', (_case, options) => {
        const result = runCompare(options)
        expect(result.output).not.toContain('skip=true')
        expect(result.marker).toBe('')
    })

    it('cannot fail the job, and gates every later deploy step, the tag and the store build on the skip', () => {
        const compare = ota.indexOf('- name: Compare the bundle with production')
        expect(ota.slice(compare, ota.indexOf('run: |', compare))).toContain('continue-on-error: true')
        expect(ota.indexOf('- name: Verify build output')).toBeLessThan(compare)
        const later = ota.slice(compare, ota.indexOf('\n    tag:'))
        const steps = later.split('\n            - name: ').slice(1)
        expect(steps.map((step) => step.split('\n')[0])).toEqual([
            'Record unchanged-bundle OTA',
            'Resolve bundle version',
            'Resolve native floor',
            'Check the native surface still matches that binary',
            'Prepare disabled candidate channel',
            'Upload bundles to Capgo',
            'Verify the floors reached the bundles',
            'Promote verified bundles to platform production',
            'Deployment summary',
        ])
        for (const step of steps.slice(1)) expect(step).toContain("if: steps.unchanged.outputs.skip != 'true'")
        expect(ota).toContain("github.run_attempt == 1 && needs.deploy.outputs.bundle_unchanged != 'true' }}")
        expect(ota).toContain('name: ota-bundle-unchanged-${{ github.run_id }}')
        expect(native).toContain('name: ota-bundle-unchanged-${{ github.event.workflow_run.id }}')
        expect(native).toContain('artifacts?name=ota-bundle-unchanged-$OTA_RUN_ID')
        expect(native.match(/needs\.resolve\.outputs\.skip_store_build != 'true'/g)).toHaveLength(2)
        expect(native.match(/if: steps\.store_build\.outputs\.skip != 'true'/g)).toHaveLength(3)
        expect(native).toContain("OTA_UNCHANGED: ${{ steps.ota_unchanged.outputs.found || '' }}")
        for (const name of ['Look for', 'Read', 'Verify']) {
            const step = native.indexOf(`- name: ${name} the unchanged-bundle OTA marker`)
            expect(native.slice(step, native.indexOf('\n            - ', step + 1))).toContain(
                'continue-on-error: true'
            )
        }
    })
})

/*
 * Store builds follow the sprint: Release 173 ships 1.73.0. Before this, every
 * main merge built for the stores and the store went 1.51 to 1.58 in one week.
 * Only the release merge that opens the sprint line, a changed native surface,
 * or a manual dispatch may use a store version.
 */
describe('a store build only for a sprint release or a native change', () => {
    const native = fs.readFileSync(path.join(workflowsDir, 'release-native.yml'), 'utf8')

    function decisionShell() {
        const step = native.indexOf('- name: Decide whether this push needs a store build')
        const runStart = native.indexOf('run: |', step)
        const nextStep = native.indexOf('\n            # Stop when main moved', runStart)
        return native
            .slice(runStart + 'run: |\n'.length, nextStep)
            .split('\n')
            .map((line) => line.replace(/^ {18}/, ''))
            .join('\n')
    }

    function decide({
        event = 'workflow_run',
        conclusion = 'success',
        unchanged = '',
        headRef = 'dev',
        ghFails = false,
        next = '1.73.0',
    } = {}) {
        const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'store-build-decision-'))
        const script = `
            gh() {
                printf '%s\\n' "$*" >> "$CALLS"
                [ "$GH_FAILS" = true ] && return 1
                [ -z "$HEAD_REF" ] || printf '%s\\n' "$HEAD_REF"
            }
            node() {
                [ "$*" = 'scripts/release-version.mjs native' ] || return 1
                printf '%s\\n' "$NEXT"
            }
            ${decisionShell()}
        `
        const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', script], {
            cwd: dir,
            encoding: 'utf8',
            env: {
                ...process.env,
                GITHUB_EVENT_NAME: event,
                GITHUB_OUTPUT: path.join(dir, 'output'),
                GITHUB_REPOSITORY: 'peanutprotocol/peanut-ui',
                OTA_CONCLUSION: event === 'workflow_run' ? conclusion : '',
                OTA_UNCHANGED: unchanged,
                SOURCE_SHA: 'a'.repeat(40),
                HEAD_REF: headRef,
                GH_FAILS: String(ghFails),
                NEXT: next,
                CALLS: path.join(dir, 'calls'),
            },
        })
        const read = (file) =>
            fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), 'utf8') : ''
        const outcome = { status: result.status, skip: read('output').includes('skip=true'), calls: read('calls') }
        fs.rmSync(dir, { recursive: true, force: true })
        return outcome
    }

    it.each([
        ['the weekly release merge from dev that opens the sprint line', {}],
        ['a point release from a release branch that opens the line', { headRef: 'release/173.1' }],
        ['a manual dispatch, even of a hotfix', { event: 'workflow_dispatch', headRef: 'hotfix/x' }],
        ['a hotfix whose native surface changed', { conclusion: 'failure', headRef: 'hotfix/x' }],
        ['a commit whose PR cannot be read', { ghFails: true }],
    ])('builds for %s', (_case, options) => {
        const result = decide(options)
        expect(result.status).toBe(0)
        expect(result.skip).toBe(false)
    })

    it.each([
        ['a hotfix', { headRef: 'hotfix/itms-91064-privacy-manifest' }],
        ['a landing-page PR', { headRef: 'feat/palermo-poster-page' }],
        ['a commit no PR merged', { headRef: '' }],
        ['a second release merge in the sprint', { next: '1.73.3' }],
        ['a release whose bundle production already serves', { unchanged: 'true' }],
    ])('ships %s by OTA only', (_case, options) => {
        const result = decide(options)
        expect(result.status).toBe(0)
        expect(result.skip).toBe(true)
    })

    it('asks GitHub for the PR merged as exactly this commit into main', () => {
        const { calls } = decide()
        expect(calls).toContain(`repos/peanutprotocol/peanut-ui/commits/${'a'.repeat(40)}/pulls`)
        expect(calls).toContain(`select(.merge_commit_sha == "${'a'.repeat(40)}" and .base.ref == "main")`)
        expect(native).toContain('pull-requests: read')
    })
})
