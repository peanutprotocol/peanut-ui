/**
 * Per-platform OTA floors. One release tag names two binaries and the field does
 * not keep them in step, so "which binaries may receive this bundle" is a
 * question about each platform's native surface, not about a version number.
 */
const { execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const REPO_ROOT = path.join(__dirname, '..', '..')
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'ota-platform-floor.mjs')

// Its own repo per case: the tag list and the native surface at each tag are the
// whole input, so asserting against this checkout would pin the suite to
// whatever release history happens to exist.
function makeRepo() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-floor-'))
    for (const rel of ['scripts', 'android/app/src/main', 'ios/App/App.xcodeproj', 'patches']) {
        fs.mkdirSync(path.join(dir, rel), { recursive: true })
    }
    for (const name of [
        'ota-platform-floor.mjs',
        'native-fingerprint.mjs',
        'release-version.mjs',
        'check-native-ota-surface.mjs',
        'check-native-change-scope.cjs',
        'check-legacy-android-permissions.mjs',
    ]) {
        fs.copyFileSync(path.join(REPO_ROOT, 'scripts', name), path.join(dir, 'scripts', name))
    }
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '1.0.0' }))
    write(dir, 'capacitor.config.ts', 'shared v1\n')
    write(dir, 'android/app/src/main/AndroidManifest.xml', 'android v1\n')
    write(dir, 'ios/App/App.xcodeproj/project.pbxproj', 'ios v1\n')

    const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
    git('init', '-q')
    // Hermetic against a developer's global signing config.
    git('config', 'commit.gpgsign', 'false')
    git('config', 'tag.gpgsign', 'false')
    git('config', 'user.email', 't@t.t')
    git('config', 'user.name', 't')
    return { dir, git }
}

function write(dir, rel, contents) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), contents)
}

function release({ dir, git }, tag) {
    git('add', '-A')
    git('commit', '-q', '-m', tag, '--allow-empty')
    git('tag', '-a', tag, '-m', `Native release ${tag.slice(1)}`)
}

function floors(dir, ref = 'HEAD', prospectiveVersion, replacementPlatform) {
    const args = [SCRIPT, '--root', dir, '--ref', ref]
    if (prospectiveVersion) args.push('--prospective-version', prospectiveVersion)
    if (replacementPlatform) args.push('--replacement-platform', replacementPlatform)
    const out = execFileSync('node', args, { cwd: dir, encoding: 'utf8' })
    return Object.fromEntries(
        out
            .trim()
            .split('\n')
            .map((line) => line.split('='))
    )
}

function lowest(dir) {
    return execFileSync('node', [SCRIPT, '--root', dir, '--lowest'], { cwd: dir, encoding: 'utf8' }).trim()
}

function shared(dir, prospectiveVersion, replacementPlatform) {
    const args = [SCRIPT, '--root', dir, '--shared']
    if (prospectiveVersion) args.push('--prospective-version', prospectiveVersion)
    if (replacementPlatform) args.push('--replacement-platform', replacementPlatform)
    return execFileSync('node', args, { cwd: dir, encoding: 'utf8' }).trim()
}

function floorsFail(dir, platform) {
    const res = require('child_process').spawnSync('node', [SCRIPT, '--root', dir, '--platform', platform], {
        cwd: dir,
        encoding: 'utf8',
    })
    return { status: res.status, stderr: res.stderr }
}

it('lets an untouched platform keep its older binaries', () => {
    const repo = makeRepo()
    release(repo, 'v1.4.0')
    release(repo, 'v1.5.0')
    // The v1.6.0 shape from the real incident: Android-only native change.
    write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'android v2\n')
    release(repo, 'v1.6.0')

    expect(floors(repo.dir)).toEqual({
        NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.6.0',
        NEXT_PUBLIC_OTA_FLOOR_IOS: '1.4.0',
    })
})

it('raises both floors for a shared input, which describes both binaries', () => {
    const repo = makeRepo()
    release(repo, 'v1.4.0')
    write(repo.dir, 'capacitor.config.ts', 'shared v2\n')
    release(repo, 'v1.5.0')

    expect(floors(repo.dir)).toEqual({
        NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.5.0',
        NEXT_PUBLIC_OTA_FLOOR_IOS: '1.5.0',
    })
})

it('raises only the iOS floor for an iOS-only change', () => {
    const repo = makeRepo()
    release(repo, 'v1.4.0')
    write(repo.dir, 'ios/App/App.xcodeproj/project.pbxproj', 'ios v2\n')
    release(repo, 'v1.5.0')

    expect(floors(repo.dir)).toEqual({
        NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.4.0',
        NEXT_PUBLIC_OTA_FLOOR_IOS: '1.5.0',
    })
})

it('keeps the iOS floor when only the Android runtime dependency changes', () => {
    const repo = makeRepo()
    write(repo.dir, 'pnpm-lock.yaml', "  '@capacitor/android@8.1.0':\n  '@capacitor/ios@8.1.0':\n")
    release(repo, 'v1.4.0')
    write(repo.dir, 'pnpm-lock.yaml', "  '@capacitor/android@8.2.0':\n  '@capacitor/ios@8.1.0':\n")
    release(repo, 'v1.5.0')

    expect(floors(repo.dir)).toEqual({
        NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.5.0',
        NEXT_PUBLIC_OTA_FLOOR_IOS: '1.4.0',
    })
})

it('uses a pre-split v2 same-version replacement as the platform baseline', () => {
    const repo = makeRepo()
    release(repo, 'v1.5.0')
    write(repo.dir, 'android/app/proguard-rules.pro', '# retain runtime metadata\n')
    repo.git('add', 'android/app/proguard-rules.pro')
    repo.git('commit', '-q', '-m', 'repair R8')
    const fingerprint = execFileSync(
        'node',
        [path.join(REPO_ROOT, 'scripts/native-fingerprint.mjs'), '--root', repo.dir, '--ref', 'HEAD', '--schema', 'v2'],
        { cwd: repo.dir, encoding: 'utf8' }
    ).trim()
    repo.git(
        'tag',
        '-a',
        'android-v1.5.0-replacement-fix',
        '-m',
        'Android replacement',
        '-m',
        `peanut-native-replacement-v2: platform=android base=v1.5.0 native-compatible=true js-guard=android-capacitor-permissions-v1 fingerprint=${fingerprint}`
    )
    write(repo.dir, 'src/later.ts', 'export const later = true\n')
    repo.git('add', 'src/later.ts')
    repo.git('commit', '-q', '-m', 'later OTA')

    expect(floors(repo.dir)).toEqual({
        NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.5.0',
        NEXT_PUBLIC_OTA_FLOOR_IOS: '1.5.0',
    })
})

// A second store build in one sprint shares its line with the first (1.73.0,
// then 1.73.5). Its native change must still raise the floor above 1.73.0.
it('tells two store builds of one line apart', () => {
    const repo = makeRepo()
    release(repo, 'v1.73.0')
    write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'android v2\n')
    release(repo, 'v1.73.5')

    expect(floors(repo.dir)).toEqual({
        NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.73.5',
        NEXT_PUBLIC_OTA_FLOOR_IOS: '1.73.0',
    })
})

describe('prospective native release', () => {
    it('keeps the previous binary eligible for the exact .0 bundle when neither native surface changed', () => {
        const repo = makeRepo()
        release(repo, 'v1.7.0')

        expect(floors(repo.dir, 'HEAD', '1.8.0')).toEqual({
            NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.7.0',
            NEXT_PUBLIC_OTA_FLOOR_IOS: '1.7.0',
        })
        expect(shared(repo.dir, '1.8.0')).toBe('1.7.0')
    })

    it('uses the stricter platform floor for the shared .0 record', () => {
        const repo = makeRepo()
        release(repo, 'v1.7.0')
        write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'android v2\n')
        repo.git('add', '-A')
        repo.git('commit', '-q', '-m', 'prospective 1.8.0')

        expect(floors(repo.dir, 'HEAD', '1.8.0')).toEqual({
            NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.8.0',
            NEXT_PUBLIC_OTA_FLOOR_IOS: '1.7.0',
        })
        expect(shared(repo.dir, '1.8.0')).toBe('1.8.0')
    })

    it('floors a second store build of the line at the first when nothing native changed', () => {
        const repo = makeRepo()
        release(repo, 'v1.73.0')

        expect(shared(repo.dir, '1.73.5')).toBe('1.73.0')
        write(repo.dir, 'capacitor.config.ts', 'shared v2\n')
        repo.git('add', '-A')
        repo.git('commit', '-q', '-m', 'native point release')
        expect(shared(repo.dir, '1.73.5')).toBe('1.73.5')
    })

    it('rejects a prospective version behind an attested native release', () => {
        const repo = makeRepo()
        release(repo, 'v1.8.0')

        const result = require('node:child_process').spawnSync(
            'node',
            [SCRIPT, '--root', repo.dir, '--shared', '--prospective-version', '1.7.0'],
            { cwd: repo.dir, encoding: 'utf8' }
        )
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('is older than native release 1.8.0')
    })

    it('accepts an explicitly gated same-version Android replacement and keeps the shared floor safe', () => {
        const repo = makeRepo()
        release(repo, 'v1.7.0')
        release(repo, 'v1.8.0')
        write(repo.dir, 'android/app/proguard-rules.pro', '# replacement packaging fix\n')
        repo.git('add', '-A')
        repo.git('commit', '-q', '-m', 'replace Android 1.8.0')

        expect(floors(repo.dir, 'HEAD', '1.8.0', 'android')).toEqual({
            NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.8.0',
            NEXT_PUBLIC_OTA_FLOOR_IOS: '1.7.0',
        })
        expect(shared(repo.dir, '1.8.0', 'android')).toBe('1.8.0')
    })

    it('rejects a same-version replacement without the explicit platform gate', () => {
        const repo = makeRepo()
        release(repo, 'v1.8.0')
        write(repo.dir, 'android/app/proguard-rules.pro', '# replacement packaging fix\n')
        repo.git('add', '-A')
        repo.git('commit', '-q', '-m', 'unattested replacement')

        const result = require('node:child_process').spawnSync(
            'node',
            [SCRIPT, '--root', repo.dir, '--shared', '--prospective-version', '1.8.0'],
            { cwd: repo.dir, encoding: 'utf8' }
        )
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('already exists but its android native surface differs')
    })

    it('rejects native-contract changes from a same-version replacement', () => {
        const repo = makeRepo()
        release(repo, 'v1.8.0')
        write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'new native contract\n')
        repo.git('add', '-A')
        repo.git('commit', '-q', '-m', 'unsafe replacement')

        const result = require('node:child_process').spawnSync(
            'node',
            [
                SCRIPT,
                '--root',
                repo.dir,
                '--shared',
                '--prospective-version',
                '1.8.0',
                '--replacement-platform',
                'android',
            ],
            { cwd: repo.dir, encoding: 'utf8' }
        )
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('not safe for older same-version android installs')
    })
})

// A native change made and then reverted does not make the binaries in between
// able to run this JS — they are exactly the binaries the change was made for.
it('stops at the first mismatch instead of reaching past it', () => {
    const repo = makeRepo()
    release(repo, 'v1.3.0')
    write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'android interim\n')
    release(repo, 'v1.4.0')
    write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'android v1\n')
    release(repo, 'v1.5.0')

    expect(floors(repo.dir).NEXT_PUBLIC_OTA_FLOOR_ANDROID).toBe('1.5.0')
})

it('refuses when no shipped binary of that platform carries this surface', () => {
    const repo = makeRepo()
    release(repo, 'v1.5.0')
    write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'unreleased\n')
    repo.git('add', '-A')
    repo.git('commit', '-q', '-m', 'drift')

    const { status, stderr } = floorsFail(repo.dir, 'android')
    expect(status).toBe(1)
    expect(stderr).toContain("no shipped android binary carries this tree's native contract")
    // iOS is untouched, so it still resolves — the platforms are independent.
    expect(
        execFileSync('node', [SCRIPT, '--root', repo.dir, '--platform', 'ios'], {
            cwd: repo.dir,
            encoding: 'utf8',
        }).trim()
    ).toBe('1.5.0')
})

it('refuses a repository with no native release at all', () => {
    const repo = makeRepo()
    repo.git('add', '-A')
    repo.git('commit', '-q', '-m', 'no releases')

    const { status, stderr } = floorsFail(repo.dir, 'android')
    expect(status).toBe(1)
    expect(stderr).toMatch(/no v\*? ?tags?|no v<major>/)
})

it('rejects an unknown platform', () => {
    const repo = makeRepo()
    release(repo, 'v1.5.0')
    const { status, stderr } = floorsFail(repo.dir, 'windows')
    expect(status).toBe(1)
    expect(stderr).toContain('platform must be android or ios')
})

/*
 * --lowest is a diagnostic compatibility view. Production uploads separate
 * platform records and must use --platform for each record's server floor.
 */
describe('--lowest diagnostic output', () => {
    it('takes the iOS side when iOS is lower', () => {
        const repo = makeRepo()
        release(repo, 'v1.4.0')
        release(repo, 'v1.5.0')
        write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'android v2\n')
        release(repo, 'v1.6.0')

        expect(floors(repo.dir)).toEqual({
            NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.6.0',
            NEXT_PUBLIC_OTA_FLOOR_IOS: '1.4.0',
        })
        expect(lowest(repo.dir)).toBe('1.4.0')
    })

    it('takes the Android side when Android is lower', () => {
        const repo = makeRepo()
        release(repo, 'v1.4.0')
        release(repo, 'v1.5.0')
        write(repo.dir, 'ios/App/App.xcodeproj/project.pbxproj', 'ios v2\n')
        release(repo, 'v1.6.0')

        expect(floors(repo.dir)).toEqual({
            NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.4.0',
            NEXT_PUBLIC_OTA_FLOOR_IOS: '1.6.0',
        })
        expect(lowest(repo.dir)).toBe('1.4.0')
    })

    it('compares builds numerically, not lexically', () => {
        const repo = makeRepo()
        release(repo, 'v1.9.0')
        write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'android v2\n')
        release(repo, 'v1.10.0')

        expect(floors(repo.dir)).toEqual({
            NEXT_PUBLIC_OTA_FLOOR_ANDROID: '1.10.0',
            NEXT_PUBLIC_OTA_FLOOR_IOS: '1.9.0',
        })
        expect(lowest(repo.dir)).toBe('1.9.0')
    })
})

/*
 * A major is a deliberate app-generation break. release-version.mjs keeps a
 * bundle's floor inside one major band, and the on-device comparison checks
 * majors before builds — so a floor reaching back across the boundary would have
 * every 1.x binary accept a 2.x bundle.
 */
describe('major boundary', () => {
    const acrossMajors = () => {
        const repo = makeRepo()
        release(repo, 'v1.5.0')
        release(repo, 'v1.6.0')
        // A new generation whose iOS surface is untouched all the way back.
        write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'android v2\n')
        release(repo, 'v2.1.0')
        return repo
    }

    it('does not reach past the newest major, even when the surface matches', () => {
        const repo = acrossMajors()
        expect(floors(repo.dir)).toEqual({
            NEXT_PUBLIC_OTA_FLOOR_ANDROID: '2.1.0',
            NEXT_PUBLIC_OTA_FLOOR_IOS: '2.1.0',
        })
    })

    it('keeps the diagnostic floor inside the same band', () => {
        expect(lowest(acrossMajors().dir)).toBe('2.1.0')
    })
})

/*
 * The release-ota "Resolve per-platform OTA floors" step, run as written.
 * release-native tags a store version after every OTA, even when nothing native
 * changed and the tag never reaches a store (v1.40.0, TASK-25355). The floor
 * must stay at the last native change, or the OTA reaches no installed app.
 */
describe('release-ota floor step', () => {
    const workflow = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'release-ota.yml'), 'utf8')
    const step = workflow.slice(workflow.indexOf('- name: Resolve per-platform OTA floors'))
    const shell = step
        .match(/run: \|\n([\s\S]*?)\n\s+- name:/)[1]
        .split('\n')
        .map((line) => line.replace(/^ {18}/, ''))
        .join('\n')
        // the tests copy the scripts into the app repo instead of a second checkout
        .replaceAll('../release-tooling/scripts/', 'scripts/')

    function runStep(dir) {
        const output = path.join(dir, 'github-output')
        const res = require('child_process').spawnSync('bash', ['-euo', 'pipefail', '-c', shell], {
            cwd: dir,
            env: {
                ...process.env,
                BRIDGE_ACTIVE: 'inactive',
                ANDROID_BRIDGE_ACTIVE: 'inactive',
                MIGRATION_CUTOVER: 'false',
                GITHUB_OUTPUT: output,
            },
            encoding: 'utf8',
        })
        const outputs = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : ''
        return { status: res.status, stderr: res.stderr, outputs }
    }

    // ios alone would reach back to 1.38.0; the shared floor takes the stricter one
    it('keeps one shared floor at the last native change when a newer tag changed nothing native', () => {
        const repo = makeRepo()
        release(repo, 'v1.38.0')
        write(repo.dir, 'android/app/src/main/AndroidManifest.xml', 'android v2\n')
        release(repo, 'v1.39.0')
        write(repo.dir, 'src/page.ts', 'export const page = 1\n')
        release(repo, 'v1.40.0')

        expect(runStep(repo.dir)).toMatchObject({ status: 0, outputs: 'android=1.39.0\nios=1.39.0\n' })
    })

    it('raises the floor to the release that changed the native surface', () => {
        const repo = makeRepo()
        release(repo, 'v1.39.0')
        write(repo.dir, 'capacitor.config.ts', 'shared v2\n')
        release(repo, 'v1.40.0')

        expect(runStep(repo.dir)).toMatchObject({ status: 0, outputs: 'android=1.40.0\nios=1.40.0\n' })
    })

    // the earlier preflight step hands this case to the store build; this step
    // refuses as well rather than publish a floor no binary satisfies.
    it('refuses a native change made after the newest tag', () => {
        const repo = makeRepo()
        release(repo, 'v1.39.0')
        release(repo, 'v1.40.0')
        write(repo.dir, 'capacitor.config.ts', 'shared v2\n')
        repo.git('add', '-A')
        repo.git('commit', '-q', '-m', 'native change after v1.40.0')

        const result = runStep(repo.dir)
        expect(result.status).not.toBe(0)
        expect(result.stderr).toContain("no shipped android binary carries this tree's native contract")
        expect(result.outputs).toBe('')
    })
})
