import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'
import { captureProfile } from './capture-profiles.mjs'
import { canonicalScope, scopeCapture } from './capture-scope.mjs'
import { COPY_SHOWN_LIMIT, isCopyKey } from './copy-coverage.mjs'
import { validateBeforeHarness } from './before-harness-receipt.mjs'

export const hash = (data) => createHash('sha256').update(data).digest('hex')
const sha = /^[a-f0-9]{40}$/
const digest = /^[a-f0-9]{64}$/
const asset = /^[a-f0-9]{64}\.(png|webp)$/
const id = /^[a-z0-9][a-z0-9-]{0,119}$/
const supportedLocales = new Set(['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'])
const routeOrigin = 'https://screen-library.invalid'
const assert = (ok, message) => {
    if (!ok) throw new Error(message)
}
const text = (value, max = 1000) => {
    assert(typeof value === 'string' && value.length <= max, 'Invalid text')
    return value
}
export function validateCapture(input) {
    assert(input?.schema === 1 && input.type === 'capture', 'Unsupported capture schema')
    assert(sha.test(input.commit) && sha.test(input.contentCommit), 'Invalid commit provenance')
    assert(digest.test(input.harness) && digest.test(input.fixtures), 'Missing harness/fixture identity')
    const captureLocale = input.locale ?? 'en'
    assert(supportedLocales.has(captureLocale), 'Invalid capture locale')
    const size = `${input.width}x${input.height}`
    assert(input.profile === `${captureLocale}-${size}`, 'Unsupported capture profile')
    const profile = captureProfile(size)
    assert(input.width === profile.width && input.height === profile.height, 'Unsupported capture profile')
    let device
    if (input.device !== undefined) {
        assert(JSON.stringify(input.device) === JSON.stringify(profile.device), 'Unsupported capture device')
        device = profile.device
    }
    assert(
        Array.isArray(input.screens) && input.screens.length > 0 && input.screens.length <= 2000,
        'Invalid catalogue'
    )
    const seen = new Set()
    const screens = input.screens.map((s) => {
        assert(id.test(s.id) && !seen.has(s.id), 'Invalid/duplicate screen ID')
        seen.add(s.id)
        assert(['captured', 'failed', 'excluded', 'unavailable', 'absent'].includes(s.status), 'Invalid capture status')
        assert(['route', 'component'].includes(s.kind), 'Invalid screen kind')
        const out = { id: s.id, name: text(s.name), flow: text(s.flow), kind: s.kind, status: s.status }
        if (s.defaultScreen !== undefined) {
            assert(typeof s.defaultScreen === 'boolean', 'Invalid default-screen classification')
            out.defaultScreen = s.defaultScreen
        }
        if (s.order !== undefined) {
            assert(Number.isInteger(s.order) && s.order >= 0 && s.order <= 1_000_000, 'Invalid screen order')
            out.order = s.order
        }
        if (s.journey !== undefined) out.journey = text(s.journey, 120)
        if (s.status === 'captured') {
            assert(
                asset.test(s.image) && s.image.endsWith('.png') && asset.test(s.thumbnail),
                'Invalid image reference'
            )
            out.image = s.image
            out.thumbnail = s.thumbnail
            if (s.copy !== undefined) {
                assert(
                    Array.isArray(s.copy) &&
                        s.copy.length <= COPY_SHOWN_LIMIT &&
                        s.copy.every((key, index) => isCopyKey(key) && (index === 0 || s.copy[index - 1] < key)),
                    'Invalid shown-copy keys'
                )
                out.copy = [...s.copy]
            }
            if (s.flags !== undefined) {
                const entries =
                    s.flags && typeof s.flags === 'object' && !Array.isArray(s.flags) ? Object.entries(s.flags) : []
                const name = /^[a-z0-9_-]{1,80}$/
                assert(
                    entries.length > 0 &&
                        entries.length <= 10 &&
                        entries.every(
                            ([flag, value]) =>
                                name.test(flag) &&
                                (typeof value === 'boolean' || (typeof value === 'string' && name.test(value)))
                        ),
                    'Invalid flag overrides'
                )
                out.flags = Object.fromEntries(entries)
            }
        } else out.reason = text(s.reason)
        return out
    })
    assert(Array.isArray(input.inventory ?? []) && (input.inventory ?? []).length <= 2000, 'Invalid route inventory')
    const inventory = (input.inventory ?? []).map((entry) => {
        if (entry.status === 'catalogued')
            assert(
                Array.isArray(entry.screens) &&
                    entry.screens.length > 0 &&
                    entry.screens.every((value) => seen.has(value)),
                'Inventory references missing screens'
            )
        else assert(typeof entry.reason === 'string' && entry.reason.trim().length > 0, 'Inventory needs a reason')
        assert(['catalogued', 'excluded', 'missing'].includes(entry.status), 'Invalid route inventory status')
        return {
            route: text(entry.route),
            status: entry.status,
            screens: (entry.screens ?? []).map((value) => text(value, 120)),
            ...(entry.reason ? { reason: text(entry.reason) } : {}),
        }
    })
    const adapterFiles = (input.adapterFiles ?? []).map((entry) => {
        assert(digest.test(entry.before) && digest.test(entry.after), 'Invalid adapter file digest')
        return { path: text(entry.path), before: entry.before, after: entry.after }
    })
    assert(
        input.copyRecording === undefined || ['recorded', 'unavailable'].includes(input.copyRecording),
        'Invalid shown-copy recording status'
    )
    const scope = input.scope === undefined ? undefined : canonicalScope(input.scope, seen)
    if (scope) assert(scope.screenIds.length === screens.length, 'Scoped catalogue contains omitted states')
    assert(input.finished === undefined || typeof input.finished === 'boolean', 'Invalid capture completion marker')
    const settled =
        screens.some((s) => s.status === 'captured') &&
        screens.every((s) => ['captured', 'excluded', 'absent'].includes(s.status))
    return {
        schema: 1,
        type: 'capture',
        commit: input.commit,
        publicBase: input.publicBase ? text(input.publicBase) : undefined,
        locale: captureLocale,
        contentCommit: input.contentCommit,
        harness: input.harness,
        fixtures: input.fixtures,
        environment: text(input.environment),
        adapter: text(input.adapter),
        capturedAt: text(input.capturedAt),
        reconstruction: !!input.reconstruction,
        ...(input.finished !== undefined ? { finished: input.finished } : {}),
        ...(input.copyRecording ? { copyRecording: input.copyRecording } : {}),
        profile: input.profile,
        width: input.width,
        height: input.height,
        ...(device ? { device } : {}),
        screens,
        inventory,
        adapterFiles,
        ...(scope ? { scope, scopeComplete: settled && inventory.every((entry) => entry.status !== 'missing') } : {}),
        complete: !scope && inventory.length > 0 && inventory.every((entry) => entry.status !== 'missing') && settled,
    }
}
// Older harnesses wrote capture.json after each screen, filling pending rows with this reason.
const pendingCaptureReason = 'Capture has not completed this state'
export function publicationCapture(input) {
    const capture = validateCapture(input)
    assert(
        capture.finished !== false && !capture.screens.some((screen) => screen.reason === pendingCaptureReason),
        'Capture was interrupted before the catalogue finished'
    )
    assert(
        capture.screens.some((screen) => screen.status === 'captured'),
        'Capture contains zero screenshots'
    )
    return capture
}
export function validateJourneys(input) {
    assert(
        input?.schema === 1 && input.type === 'journeys' && input.source === 'nutcracker',
        'Unsupported journey schema'
    )
    assert(
        sha.test(input.commit) && sha.test(input.uiCommit) && sha.test(input.apiCommit),
        'Invalid journey provenance'
    )
    const captureLocale = input.locale ?? 'en'
    assert(supportedLocales.has(captureLocale), 'Invalid journey locale')
    assert(
        typeof input.profile === 'string' &&
            input.profile.startsWith(`${captureLocale}-`) &&
            Number.isInteger(input.width) &&
            input.width >= 240 &&
            input.width <= 2000 &&
            Number.isInteger(input.height) &&
            input.height >= 240 &&
            input.height <= 2000,
        'Invalid journey capture profile'
    )
    assert(
        Array.isArray(input.screens) && input.screens.length > 0 && input.screens.length <= 2000,
        'Invalid journey catalogue'
    )
    const seen = new Set()
    const screens = input.screens.map((s) => {
        assert(id.test(s.id) && !seen.has(s.id), 'Invalid/duplicate journey ID')
        seen.add(s.id)
        assert(['passed', 'failed'].includes(s.status), 'Invalid journey status')
        assert(
            asset.test(s.image) && s.image.endsWith('.png') && asset.test(s.thumbnail) && s.thumbnail.endsWith('.webp'),
            'Invalid journey image'
        )
        let route
        try {
            route = new URL(s.route, routeOrigin)
        } catch {}
        assert(
            typeof s.route === 'string' &&
                s.route.length <= 1000 &&
                route?.origin === routeOrigin &&
                route.pathname === s.route,
            'Invalid journey route'
        )
        assert(['full-e2e', 'partial-e2e'].includes(s.trustTier), 'Invalid journey trust tier')
        return {
            id: s.id,
            name: text(s.name),
            flow: text(s.flow),
            kind: 'route',
            status: s.status,
            image: s.image,
            thumbnail: s.thumbnail,
            route: s.route,
            trustTier: s.trustTier,
            ...(s.status === 'failed' ? { reason: text(s.reason || 'Journey assertion failed') } : {}),
        }
    })
    const failedScreens = screens.filter((screen) => screen.status === 'failed').length
    assert(
        Number.isInteger(input.attemptedSteps) &&
            input.attemptedSteps >= screens.length &&
            input.attemptedSteps <= 10000 &&
            Number.isInteger(input.failedSteps) &&
            input.failedSteps >= failedScreens &&
            input.failedSteps <= input.attemptedSteps &&
            Number.isInteger(input.omittedFailedSteps) &&
            input.omittedFailedSteps === input.failedSteps - failedScreens,
        'Invalid journey run counts'
    )
    return {
        schema: 1,
        type: 'journeys',
        source: 'nutcracker',
        commit: input.commit,
        uiCommit: input.uiCommit,
        apiCommit: input.apiCommit,
        locale: captureLocale,
        environment: text(input.environment),
        capturedAt: text(input.capturedAt),
        profile: input.profile,
        width: input.width,
        height: input.height,
        attemptedSteps: input.attemptedSteps,
        failedSteps: input.failedSteps,
        omittedFailedSteps: input.omittedFailedSteps,
        screens,
        complete:
            input.complete === true &&
            input.failedSteps === 0 &&
            input.omittedFailedSteps === 0 &&
            screens.every((screen) => screen.status === 'passed'),
    }
}
// Hosted runners mix Azure and AWS hosts and roll kernels and Node patches mid-day; neither changes Chromium's pixels.
export function renderEnvironment(environment) {
    const [host = '', ...rest] = String(environment).split(';')
    return [host.split('-').slice(0, 2).join('-'), ...rest.filter((part) => !part.startsWith('node='))].join(';')
}
export function sameEnvironment(a, b, beforeHarness) {
    const base = validateBeforeHarness(beforeHarness, a.commit)
    return (
        renderEnvironment(a.environment) === renderEnvironment(b.environment) &&
        [
            ...(base ? [] : ['harness', 'fixtures', 'adapter']),
            'profile',
            'locale',
            'publicBase',
            'width',
            'height',
        ].every((k) => a[k] === b[k]) &&
        JSON.stringify(a.device ?? null) === JSON.stringify(b.device ?? null)
    )
}
export function verifyAsset(dir, name, { variableDimensions = false, width = 393, height = 852 } = {}) {
    assert(asset.test(name), 'Unsafe asset name')
    const data = readFileSync(join(dir, name))
    assert(data.length < 8 * 1024 * 1024 && hash(data) === name.split('.')[0], 'Asset integrity failure')
    if (name.endsWith('.png')) {
        assert(data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), 'Invalid PNG')
        const imageWidth = data.readUInt32BE(16),
            imageHeight = data.readUInt32BE(20)
        assert(
            variableDimensions
                ? imageWidth >= 240 &&
                      imageWidth <= 2400 &&
                      imageHeight >= 240 &&
                      imageHeight <= 12000 &&
                      imageWidth * imageHeight <= 16_000_000
                : imageWidth === width && imageHeight === height,
            'Unexpected PNG dimensions'
        )
        PNG.sync.read(data)
    } else {
        assert(data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP', 'Invalid WebP')
    }
    return data
}
export function storeAsset(dir, data, extension = 'png') {
    mkdirSync(dir, { recursive: true })
    const name = `${hash(data)}.${extension}`
    if (!existsSync(join(dir, name))) writeFileSync(join(dir, name), data)
    return name
}
const MAX_TRANSLATION = 3
const MAX_TRANSLATION_PATCH_PIXELS = 16_384

function findChangeBounds(diff, width, height) {
    let left = width
    let top = height
    let right = -1
    let bottom = -1
    // Pixelmatch writes counted pixels in red, excluded antialiasing in yellow,
    // and all other pixels in grayscale. Use the same diff that reviewers see.
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const offset = (y * width + x) * 4
            if (diff[offset] !== 255 || diff[offset + 1] !== 0 || diff[offset + 2] !== 0) continue
            left = Math.min(left, x)
            right = Math.max(right, x)
            top = Math.min(top, y)
            bottom = Math.max(bottom, y)
        }
    }
    return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

function findTranslation(before, after, width, height, bounds) {
    // Leave room for antialiasing excluded from the counted bounds and a flat
    // border wide enough that a candidate cannot move content across the patch.
    const margin = MAX_TRANSLATION + 1
    const left = Math.max(0, bounds.x - margin)
    const top = Math.max(0, bounds.y - margin)
    const right = Math.min(width, bounds.x + bounds.width + margin)
    const bottom = Math.min(height, bounds.y + bounds.height + margin)
    if ((right - left) * (bottom - top) > MAX_TRANSLATION_PATCH_PIXELS) return

    const original = new Uint32Array(before.buffer, before.byteOffset, width * height)
    const current = new Uint32Array(after.buffer, after.byteOffset, width * height)
    let background
    for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
            const border =
                (left > 0 && x < left + MAX_TRANSLATION) ||
                (top > 0 && y < top + MAX_TRANSLATION) ||
                (right < width && x >= right - MAX_TRANSLATION) ||
                (bottom < height && y >= bottom - MAX_TRANSLATION)
            if (!border) continue
            const index = y * width + x
            background ??= original[index]
            if (original[index] !== background || current[index] !== background) return
        }
    }
    if (background === undefined) return

    const matches = (dx, dy) => {
        for (let y = top; y < bottom; y++) {
            for (let x = left; x < right; x++) {
                const sourceX = x - dx
                const sourceY = y - dy
                const insidePatch = sourceX >= left && sourceX < right && sourceY >= top && sourceY < bottom
                const expected = insidePatch ? original[sourceY * width + sourceX] : background
                if (current[y * width + x] !== expected) return false
                // Check the reverse direction too so clipped content cannot disappear
                // at a viewport edge and still be reported as an exact translation.
                const targetX = x + dx
                const targetY = y + dy
                const insideTarget = targetX >= left && targetX < right && targetY >= top && targetY < bottom
                if (!insideTarget && original[y * width + x] !== background) return false
            }
        }
        return true
    }
    let translation
    for (let dy = -MAX_TRANSLATION; dy <= MAX_TRANSLATION; dy++) {
        for (let dx = -MAX_TRANSLATION; dx <= MAX_TRANSLATION; dx++) {
            if ((!dx && !dy) || !matches(dx, dy)) continue
            if (translation) return
            translation = { dx, dy }
        }
    }
    return translation
}

export function compare(beforeInput, afterInput, assetsDir, beforeHarness) {
    let before = validateCapture(beforeInput),
        after = validateCapture(afterInput)
    const receipt = validateBeforeHarness(beforeHarness, before.commit)
    const scope = after.scope ?? before.scope
    if (scope) {
        if (before.scope && after.scope)
            assert(JSON.stringify(before.scope) === JSON.stringify(after.scope), 'Capture scopes differ')
        // An unscoped revision can predate a selected ID. The scoped peer supplies the
        // display metadata, and absence from the unscoped catalogue proves membership.
        const project = (capture, peer) => {
            if (capture.scope) return capture
            const registered = new Set(capture.screens.map(({ id }) => id))
            const selected = new Set(scope.screenIds)
            const absent = peer.screens
                .filter(({ id }) => selected.has(id) && !registered.has(id))
                .map(({ id, name, flow, kind }) => ({
                    id,
                    name,
                    flow,
                    kind,
                    status: 'absent',
                    reason: 'State is absent from this revision’s catalogue',
                }))
            return validateCapture(scopeCapture({ ...capture, screens: [...capture.screens, ...absent] }, scope))
        }
        before = project(before, after)
        after = project(after, before)
    }
    assert(
        sameEnvironment(before, after, receipt),
        'Capture environments differ; recapture both with the same harness, fixtures and renderer'
    )
    const left = new Map(before.screens.map((s) => [s.id, s])),
        right = new Map(after.screens.map((s) => [s.id, s]))
    const screenIds = [...new Set([...left.keys(), ...right.keys()])].sort((leftId, rightId) => {
        const leftScreen = right.get(leftId) ?? left.get(leftId)
        const rightScreen = right.get(rightId) ?? left.get(rightId)
        const leftOrder = Number.isInteger(leftScreen?.order) ? leftScreen.order : Number.MAX_SAFE_INTEGER
        const rightOrder = Number.isInteger(rightScreen?.order) ? rightScreen.order : Number.MAX_SAFE_INTEGER
        return leftOrder - rightOrder || leftId.localeCompare(rightId)
    })
    const screens = screenIds.map((id) => {
        const a = left.get(id),
            b = right.get(id),
            metadata = b ?? a
        const row = {
            id,
            name: metadata.name,
            flow: metadata.flow,
            kind: metadata.kind,
            ...(metadata.defaultScreen !== undefined ? { defaultScreen: metadata.defaultScreen } : {}),
            ...(metadata.order !== undefined ? { order: metadata.order } : {}),
            ...(metadata.journey !== undefined ? { journey: metadata.journey } : {}),
            before: a,
            after: b,
        }
        if ((!a || a.status === 'absent') && b?.status === 'captured') return { ...row, status: 'new' }
        if ((!b || b.status === 'absent') && a?.status === 'captured') return { ...row, status: 'removed' }
        if (a?.status !== 'captured' || b?.status !== 'captured') {
            if (a && a.status === b?.status && ['excluded', 'absent'].includes(a.status))
                return { ...row, status: a.status }
            return { ...row, status: 'not-comparable' }
        }
        const ad = verifyAsset(assetsDir, a.image, after),
            bd = verifyAsset(assetsDir, b.image, after)
        if (a.image === b.image) return { ...row, status: 'unchanged', pixels: 0, percent: 0 }
        const ap = PNG.sync.read(ad),
            bp = PNG.sync.read(bd),
            diff = new PNG({ width: after.width, height: after.height })
        const pixels = pixelmatch(ap.data, bp.data, diff.data, after.width, after.height, { threshold: 0.1 })
        const percent = (pixels / (after.width * after.height)) * 100
        // Match the viewer's two-decimal precision: a difference reported as
        // 0.00% is below the visual-change threshold, not a changed screen.
        const changed = Number(percent.toFixed(2)) > 0
        const changeBounds = changed ? findChangeBounds(diff.data, after.width, after.height) : undefined
        const translation = changeBounds
            ? findTranslation(ap.data, bp.data, after.width, after.height, changeBounds)
            : undefined
        return {
            ...row,
            status: changed ? 'changed' : 'unchanged',
            pixels,
            percent,
            ...(pixels && !changed ? { belowThreshold: true } : {}),
            ...(changed ? { diff: storeAsset(assetsDir, PNG.sync.write(diff)), changeBounds } : {}),
            ...(translation ? { translation } : {}),
        }
    })
    const comparable = screens.every((row) => row.status !== 'not-comparable')
    assert(before.locale === after.locale, 'Capture locales differ; compare the same locale')
    return {
        schema: 1,
        type: 'comparison',
        ...(receipt ? { beforeHarness: receipt } : {}),
        locale: before.locale,
        before,
        after,
        complete: comparable && before.complete && after.complete,
        ...(scope ? { scope, scopeComplete: comparable && before.scopeComplete && after.scopeComplete } : {}),
        screens,
    }
}
export function reviewRefs(base, head, git) {
    assert(sha.test(base) && sha.test(head), 'Expected immutable SHAs')
    return { before: git(['merge-base', base, head]).trim(), after: head }
}
export function mergeRefs(head, git) {
    assert(sha.test(head), 'Expected immutable SHA')
    return { before: git(['rev-parse', `${head}^1`]).trim(), after: head }
}

export function materializeCatalogue(catalogue, results) {
    const byId = new Map(results.map((s) => [s.id, s]))
    return catalogue.map(
        (s) =>
            byId.get(s.id) ?? {
                id: s.id,
                name: s.name,
                flow: s.flow,
                kind: s.kind,
                ...(s.defaultScreen !== undefined ? { defaultScreen: s.defaultScreen } : {}),
                ...(s.order !== undefined ? { order: s.order } : {}),
                ...(s.journey !== undefined ? { journey: s.journey } : {}),
                status: 'unavailable',
                reason: pendingCaptureReason,
            }
    )
}
