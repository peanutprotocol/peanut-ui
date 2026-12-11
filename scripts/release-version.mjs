#!/usr/bin/env node
// Resolves every version number the release pipeline ships, so nobody types one.
//
// Scheme: <major>.<sprint line>.<n>
//   major   app generation. Only moves on a deliberate major upgrade; read from
//           package.json so there is one place to change it.
//   line    the sprint a store build ships in, minus 100: Release 173 ships
//           1.73.0. Every sprint is the 7 days from a Monday 00:00 UTC.
//   n       one counter per line, shared by store builds and OTAs. The first
//           store build of a sprint is .0; each OTA, and any second store build
//           in the same sprint (a native point release, a build the store
//           refused), takes the next free number after everything used in the
//           line. So 1.73.0, OTAs 1.73.1-1.73.4, native 1.73.5, OTA 1.73.6.
//
// Two properties fall out of the shape, and both used to be hand-maintained:
// every OTA sorts strictly above the binary it targets (Capgo's
// disable_auto_update_under_native drops anything below it — TASK-21793 killed
// OTA for 102 devices for a month that way), and versions only ever increase.
// The number alone no longer says whether it is a binary: a store build is the
// one with an annotated `v<version>` tag ("Native release <version>"), an OTA
// has an `ota-<version>` tag, and in Capgo a store build's record has a plain
// name while an OTA's carries -ios/-android.
//
// The registry is git tags plus the Capgo channel, never a file in the repo:
// `dev` and `main` both carry a pull_request ruleset with no bypass actors, so CI
// cannot push a version-bump commit and package.json cannot be the auto-bumped
// source of truth. Only its major is load-bearing here.
//
// Usage:
//   node scripts/release-version.mjs native [--reserved <version>]
//   node scripts/release-version.mjs ota --current <version>
//   node scripts/release-version.mjs staging
//   node scripts/release-version.mjs native-floor
//   node scripts/release-version.mjs newest-native
//   node scripts/release-version.mjs validate <version> --kind <native|ota>
//   Add --root <app-checkout> when the release tooling is checked out separately.
//   Add --now <ISO time> to resolve as of another moment (tests).
//
// Needs full history and tags (actions/checkout with fetch-depth: 0).

import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLAIN_SEMVER = /^(\d+)\.(\d+)\.(\d+)$/
const CHANNEL_SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/
// A half-release leaves Capgo holding a number that has no tag: one platform
// published its store-build bundle and the run stopped before the tag job. Such
// a number is reserved, never reused, and later releases count past it. More
// untagged numbers than this above the newest tag of a line means the Capgo
// read is wrong, not a half-release.
const MAX_UNTAGGED_BUILDS = 3
// Sprint 172 began Monday 2026-12-07 00:00 UTC; sprints are back-to-back weeks
// from Monday (mono ops/releases.md, ops/schedulers/sprint-rollover/).
const SPRINT_172_START = Date.UTC(2026, 11, 7)
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

let repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function setRepoRoot(root) {
    repoRoot = resolve(root)
}

// Guarded so this file can be imported for its tag reader (ota-platform-floor)
// without running the CLI and calling process.exit on a missing mode.
// realpath, not resolve: the suite copies this script under os.tmpdir(), which on
// macOS hands back /var/... while import.meta.url resolves to /private/var/...,
// and a plain string compare would leave the CLI silently printing nothing.
function invokedDirectly() {
    if (!process.argv[1]) return false
    try {
        return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
    } catch {
        return false
    }
}

if (invokedDirectly()) {
    try {
        process.stdout.write(`${main(process.argv.slice(2))}\n`)
    } catch (err) {
        console.error(`✗ release-version: ${err.message}`)
        process.exit(1)
    }
}

function main(argv) {
    if (argv.includes('--root')) {
        const root = flag(argv, '--root')
        if (!root) throw new Error('--root needs a directory')
        setRepoRoot(root)
    }
    const now = argv.includes('--now') ? new Date(flag(argv, '--now')) : new Date()
    if (Number.isNaN(now.getTime())) throw new Error('--now needs an ISO time')
    const [mode, ...rest] = argv
    const major = readMajor()

    switch (mode) {
        case 'native':
            return nextNative(major, flag(rest, '--reserved'), sprintLine(now))
        case 'ota':
            return nextOta(major, flag(rest, '--current'), sprintLine(now))
        case 'staging':
            return `${major}.${newestNativeOf(major)?.line ?? 0}.${commitCount()}`
        case 'native-floor':
            return nativeFloor(major)
        case 'newest-native':
            return newestNative(rest.includes('--allow-none'))
        case 'validate':
            return validate(major, rest[0], flag(rest, '--kind'))
        default:
            throw new Error(
                `unknown mode "${mode ?? ''}" — expected native, ota, staging, native-floor, newest-native or validate`
            )
    }
}

export function sprintAt(now) {
    return 172 + Math.floor((now.getTime() - SPRINT_172_START) / WEEK_MS)
}

function sprintLine(now) {
    return sprintAt(now) - 100
}

// The Capgo version `held` (a channel's bundle or the highest upload) as
// { line, n }, when it sits above the newest store build of this major — the
// only case in which it can still collide with a number we hand out. Inside the
// newest store build's line any number is plausible: failed OTA runs leave
// untagged uploads there, and the OTA counter never had a bound. Above that
// line only a half-release can leave one; anything in a later sprint than
// today, or more than MAX_UNTAGGED_BUILDS past the tags of its line, is a wrong
// read.
function heldAbove(major, held, label, currentLine) {
    if (held === undefined || held === 'builtin') return null
    const match = CHANNEL_SEMVER.exec(held)
    if (!match) throw new Error(`${label} must be X.Y.Z or X.Y.Z-<prerelease>, got "${held}"`)
    const [, heldMajor, line, n] = match.map(Number)
    if (heldMajor < major) return null
    const newest = newestNativeOf(major)
    if (newest && heldMajor === major && compare([line, n], [newest.line, newest.n]) <= 0) return null
    if (
        heldMajor > major ||
        line > currentLine ||
        (line > (newest?.line ?? 0) && n > highestUsed(major, line) + MAX_UNTAGGED_BUILDS)
    ) {
        throw new Error(
            `${label} ${held} is ahead of the newest native build ${newest?.version ?? 'none'} by more than ` +
                `${MAX_UNTAGGED_BUILDS} untagged builds, or in a later sprint than ${currentLine + 100} — ` +
                'refusing to guess a version that devices would refuse'
        )
    }
    return { line, n }
}

// The first store build of a sprint opens its line at .0. A later one in the
// same sprint counts past every number the line already used: store builds,
// OTAs, and any untagged upload a half-release left in Capgo. Reusing such a
// number collides with the existing Capgo record after both store uploads.
function nextNative(major, reserved, currentLine) {
    const newest = newestNativeOf(major)
    if (newest && newest.line > currentLine) {
        throw new Error(
            `native release ${newest.version} is in a later sprint than ${currentLine + 100} — is the runner clock wrong?`
        )
    }
    const held = heldAbove(major, reserved, '--reserved', currentLine)
    const used = Math.max(highestUsed(major, currentLine), held?.line === currentLine ? held.n : -1)
    return `${major}.${currentLine}.${used + 1}`
}

// The production OTA lane hangs off the newest native build, not off whatever the
// channel happens to serve: a channel left behind by a fresh binary must jump to
// that binary's line rather than keep counting under the old one, and the next
// number in the line sorts above that binary because the binary used one too.
// A channel ahead of the newest tag by an untagged half-release keeps counting in
// that line: its bundle still sorts above every shipped binary.
function nextOta(major, current, currentLine) {
    const newest = newestNativeOf(major)
    if (!newest)
        throw new Error(`no v${major}.<line>.<n> native release exists yet — cut a native release before an OTA`)

    if (current !== 'builtin') {
        const match = CHANNEL_SEMVER.exec(current ?? '')
        if (!match) throw new Error(`--current must be X.Y.Z or X.Y.Z-<prerelease>, got "${current}"`)
        if (Number(match[1]) !== major) {
            throw new Error(
                `channel serves ${current}, which is not in major ${major} — refusing to guess a version that devices would refuse`
            )
        }
    }
    const held = heldAbove(major, current, '--current', currentLine)
    const line = held?.line ?? newest.line
    // A rollback to builtin must not reuse a version already shipped and tagged.
    return `${major}.${line}.${Math.max(highestUsed(major, line), held?.n ?? -1) + 1}`
}

// The highest number any store build or OTA tag used in one line; -1 if none.
function highestUsed(major, line) {
    const pattern = new RegExp(`^(?:v|ota-)${major}\\.${line}\\.(\\d+)$`)
    const natives = allNativeReleases()
        .filter((release) => release.major === major && release.line === line)
        .map((release) => release.n)
    const otas = gitTags('ota-*')
        .map((tag) => pattern.exec(tag))
        .filter(Boolean)
        .map((match) => Number(match[1]))
    return Math.max(-1, ...natives, ...otas)
}

// Staging deliberately keeps the commit count as its last number. It shares one
// bundle namespace with production, and production counts each line in single
// digits, so the ~10k commit count is what keeps the two lanes from colliding on
// a version (a collision no-ops under --version-exists-ok and ships nothing). It
// still rides the newest store build's line, or it would sort below the binary
// the moment one ships.
function commitCount() {
    const shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
        cwd: repoRoot,
        encoding: 'utf8',
    }).trim()
    if (shallow === 'true') throw new Error('shallow clone — OTA workflows need fetch-depth: 0.')
    const out = execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim()
    if (!/^\d+$/.test(out)) throw new Error(`git rev-list returned "${out}"`)
    return Number(out)
}

// The newest native release, for a bundle's --min-update-version. A bundle
// built from the current tree targets the newest shell, and Capgo's
// --auto-min-update-version only copies the previous bundle's floor forward,
// so on a checkout with no native version stamped on disk the floor never rose.
function nativeFloor(major) {
    const newest = newestNativeOf(major)
    if (!newest) {
        throw new Error(
            `no v${major}.<line>.<n> native release exists — cut a native release before publishing a bundle`
        )
    }
    return newest.version
}

// The newest native release in the repository, ACROSS majors — which is the one
// a release ref has to contain. `nativeFloor` deliberately scopes to the current
// major, because a bundle's --min-update-version has to sit in the same major
// band as the bundle. Provenance is the opposite question: the moment
// package.json advances to a major with no tag yet, the major-scoped floor has
// no answer, and skipping the check there is what would let a lagging ref build
// 2.1.0 without containing v1.6.0 — a higher store version carrying older code,
// exactly what the guard exists to stop.
function newestNative(allowNone = false) {
    const releases = allNativeReleases()
    if (releases.length === 0) {
        if (allowNone) return ''
        throw new Error('no attested v<major>.<line>.<n> native release exists in this repository')
    }
    return releases[0].version
}

function newestNativeOf(major) {
    return allNativeReleases({ allowEmpty: false }).find((release) => release.major === major)
}

// All app generations count for provenance, regardless of the checked-out
// package major. The release workflow creates annotated tags with this exact
// subject after its native jobs succeed, and that subject is the only thing
// that tells a store build from an OTA or an older hand-made v1.0.x tag. A
// date-shaped or unrelated tag is not release evidence. Never infer a tag's
// meaning from the stale checkout's major. Newest first.
export function allNativeReleases({ allowEmpty = true } = {}) {
    readTags({ allowEmpty })
    return execFileSync(
        'git',
        ['for-each-ref', '--format=%(refname:lstrip=2)%00%(objecttype)%00%(contents:subject)', 'refs/tags/v*'],
        { cwd: repoRoot, encoding: 'utf8' }
    )
        .split('\n')
        .map((line) => line.split('\0'))
        .filter(([tag, type, subject]) => type === 'tag' && subject === `Native release ${tag.slice(1)}`)
        .map(([tag]) => /^v(0|[1-9]\d*)\.([1-9]\d*)\.(0|[1-9]\d*)$/.exec(tag))
        .filter(Boolean)
        .map(([tag, major, line, n]) => ({
            version: tag.slice(1),
            major: Number(major),
            line: Number(line),
            n: Number(n),
        }))
        .sort((a, b) => compare([b.major, b.line, b.n], [a.major, a.line, a.n]))
}

function compare(a, b) {
    return a.map((value, i) => value - b[i]).find((difference) => difference !== 0) ?? 0
}

// Store builds and OTAs share one counter, so the number cannot tell them
// apart; this checks only what every release version must be. One rule still
// holds by construction: .0 is always the first store build of a line, so an
// OTA can never be .0.
function validate(major, version, kind) {
    const match = PLAIN_SEMVER.exec(version ?? '')
    if (!match) throw new Error(`"${version}" is not a plain X.Y.Z version`)
    const [, versionMajor, line, n] = match.map(Number)

    if (versionMajor !== major) {
        throw new Error(`"${version}" is major ${versionMajor}, but this app is major ${major}`)
    }
    if (line < 1) throw new Error(`"${version}" has line 0 — lines start at 1`)
    if (kind === 'ota' && n === 0) {
        throw new Error(`"${version}" ends in .0, which is the JS baked into a binary — an OTA must be .1 or above`)
    }
    if (kind !== 'native' && kind !== 'ota') throw new Error(`--kind must be native or ota, got "${kind ?? ''}"`)
    return version
}

function readMajor() {
    const { version } = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'))
    const match = PLAIN_SEMVER.exec(version ?? '')
    if (!match) throw new Error(`package.json version must be a plain X.Y.Z, got "${version}"`)
    return Number(match[1])
}

function readTags({ allowEmpty = false } = {}) {
    const shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
        cwd: repoRoot,
        encoding: 'utf8',
    }).trim()
    if (shallow !== 'false') throw new Error('shallow clone — release registry needs fetch-depth: 0')
    const tags = gitTags('v*')
    if (!allowEmpty && tags.length === 0) {
        throw new Error('no v* tags are visible — the resolver needs actions/checkout with fetch-depth: 0')
    }
    return tags
}

function gitTags(pattern) {
    return execFileSync('git', ['tag', '--list', pattern], { cwd: repoRoot, encoding: 'utf8' })
        .split('\n')
        .map((tag) => tag.trim())
        .filter(Boolean)
}

function flag(argv, name) {
    const index = argv.indexOf(name)
    return index === -1 ? undefined : argv[index + 1]
}
