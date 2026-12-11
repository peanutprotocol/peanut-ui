/**
 * Which bundles a given binary is allowed to run. The version scheme is
 * `<major>.<line>.<n>` (scripts/release-version.mjs): the line is the sprint,
 * and store builds and OTAs share `<n>`, so one line can hold two binaries
 * (1.73.0, then 1.73.5). Floors therefore compare on all three numbers; the
 * line alone is the fallback for a candidate without floors.
 */
import { bundleNeedsNewerBinary, nativeLine, releaseAbove } from '../ota-native-gate'

describe('nativeLine', () => {
    it('reads the binary half of a release version', () => {
        expect(nativeLine('1.6.0')).toEqual([1, 6])
        expect(nativeLine('1.5.3')).toEqual([1, 5])
        // staging bundles carry the commit count as their ota segment
        expect(nativeLine('1.6.10482')).toEqual([1, 6])
        // a bare native version, as App.getInfo() can report it
        expect(nativeLine('1.6')).toEqual([1, 6])
    })

    it('rejects anything off-scheme', () => {
        expect(nativeLine('builtin')).toBeNull()
        expect(nativeLine('')).toBeNull()
        expect(nativeLine('v1.6.0')).toBeNull()
    })
})

describe('bundleNeedsNewerBinary', () => {
    it('blocks a bundle built for a newer native build', () => {
        // the case that shipped: an install reading 1.5.3 is still the 1.5.0 binary
        expect(bundleNeedsNewerBinary('1.6.0', '1.5.0')).toBe(true)
        expect(bundleNeedsNewerBinary('2.0.0', '1.9.0')).toBe(true)
    })

    it('allows every OTA inside the running binary build', () => {
        expect(bundleNeedsNewerBinary('1.5.4', '1.5.0')).toBe(false)
        expect(bundleNeedsNewerBinary('1.5.0', '1.5.0')).toBe(false)
        // staging's commit-count band sits far above production's, and still
        // targets the same binary
        expect(bundleNeedsNewerBinary('1.5.10482', '1.5.0')).toBe(false)
    })

    it('leaves the below-native direction to the separate downgrade gate', () => {
        expect(bundleNeedsNewerBinary('1.4.9', '1.5.0')).toBe(false)
    })

    it('fails open on a version it cannot read', () => {
        // refusing every update on an unparseable version is the failure that
        // killed OTA for the fleet for a month (TASK-21793)
        expect(bundleNeedsNewerBinary('builtin', '1.5.0')).toBe(false)
        expect(bundleNeedsNewerBinary('1.6.0', '')).toBe(false)
    })
})

describe('releaseAbove', () => {
    it('orders on all three numbers, so two binaries of one line differ', () => {
        expect(releaseAbove('1.73.5', '1.73.0')).toBe(true)
        expect(releaseAbove('1.73.0', '1.73.5')).toBe(false)
        expect(releaseAbove('1.73.5', '1.73.5')).toBe(false)
        expect(releaseAbove('1.73.10', '1.73.9')).toBe(true)
        expect(releaseAbove('1.74.0', '1.73.12000')).toBe(true)
    })

    it('ignores the platform suffix and reads a bare binary version as .0', () => {
        expect(releaseAbove('1.73.6-ios', '1.73.5')).toBe(true)
        expect(releaseAbove('1.73.1', '1.73')).toBe(true)
        expect(releaseAbove('1.73', '1.73.0')).toBe(false)
    })

    it('fails open on a version it cannot read', () => {
        expect(releaseAbove('builtin', '1.5.0')).toBe(false)
        expect(releaseAbove('1.6.0', '')).toBe(false)
        expect(releaseAbove('v1.6.0', '1.5.0')).toBe(false)
    })
})

const floors = (android: string, ios: string) => `abc1234 — some commit [ota-floors: android=${android} ios=${ios}]`

describe('bundlePredatesBinary', () => {
    afterEach(() => {
        jest.dontMock('@/utils/app-version')
        jest.resetModules()
    })

    it.each([
        ['1.7.0', '1.5.1000-ios', true],
        ['1.7.0', '1.6.1000-android', true],
        ['1.7.0', '1.7.0', false],
        ['1.7.0', '1.7.1', false],
        ['1.7.0', '1.8.1', false],
        ['1.8.0', '1.7.99999', true],
        ['2.0.0', '1.99.99999', true],
        ['1.5.0', '1.4.9', false],
        ['1.6.0', '1.5.1000-ios', false],
        ['1.7.0', 'builtin', false],
        // a second store build of a sprint refuses JS built for the first
        ['1.73.5', '1.73.4-ios', true],
        ['1.73.5', '1.73.6-ios', false],
        ['1.73.5', '1.73.12000', false],
        ['unknown', '1.6.1000-android', false],
        [null, '1.6.1000-android', false],
    ])('binary %s, candidate %s: rejects older release = %s', async (binary, candidate, rejected) => {
        jest.resetModules()
        jest.doMock('@/utils/app-version', () => ({
            getBinaryInfo: async () => (binary ? { appVersion: binary, appBuild: '1' } : null),
        }))
        const { bundlePredatesBinary } = await import('../ota-native-gate')
        await expect(bundlePredatesBinary(candidate)).resolves.toBe(rejected)
    })
})

/**
 * The candidate's floors, read off the comment Capgo round-trips with it.
 *
 * One release tag names two binaries and the field does not keep them in step:
 * TestFlight has no auto-update, so iOS sat on 1.5.0 while Android moved to
 * 1.6.0, and every native input that changed between those releases was under
 * `android/`. The floors baked into a bundle describe the bundle that is
 * RUNNING, which is the wrong bundle to judge a candidate by — the two cases
 * this exists for are a pre-floor install taking its first floor-bearing bundle,
 * and a floor-bearing install refusing a candidate built after a native release
 * it knows nothing about.
 */
describe('needsStoreUpdate with candidate floors', () => {
    const load = async (platform: 'android' | 'ios', binary: string) => {
        jest.resetModules()
        jest.doMock('@/utils/capacitor', () => ({ isIOSNative: () => platform === 'ios' }))
        jest.doMock('@/utils/app-version', () => ({
            getBinaryInfo: async () => ({ appVersion: binary, appBuild: '1' }),
        }))
        return import('../ota-native-gate')
    }

    afterEach(() => {
        jest.dontMock('@/utils/capacitor')
        jest.dontMock('@/utils/app-version')
        jest.resetModules()
    })

    // The population this exists to unfreeze.
    it('lets an iOS 1.5.0 binary take a 1.6.x candidate whose iOS floor is 1.5.0', async () => {
        const { needsStoreUpdate } = await load('ios', '1.5.0')
        await expect(needsStoreUpdate('1.6.3', floors('1.6.0', '1.5.0'))).resolves.toBe(false)
    })

    it('admits a 1.5.x bridge on the old numeric gate, then a 1.6.x bundle on the floor-aware gate', async () => {
        const { bundleNeedsNewerBinary, needsStoreUpdate } = await load('ios', '1.5.0')
        expect(bundleNeedsNewerBinary('1.5.999-ios', '1.5.0')).toBe(false)
        await expect(needsStoreUpdate('1.6.8-ios', floors('1.6.0', '1.5.0'))).resolves.toBe(false)
    })

    it('still refuses that candidate on an Android 1.5.0 binary, whose floor is 1.6.0', async () => {
        const { needsStoreUpdate } = await load('android', '1.5.0')
        await expect(needsStoreUpdate('1.6.3', floors('1.6.0', '1.5.0'))).resolves.toBe(true)
    })

    // The inverse, and the reason the candidate has to be authoritative: judged
    // against the RUNNING bundle's floor (android 1.6.0) this device would accept
    // JS its binary cannot run.
    it('refuses a native-changing 1.7 candidate on the 1.6.0 binary it was not built for', async () => {
        const { needsStoreUpdate } = await load('android', '1.6.0')
        await expect(needsStoreUpdate('1.7.1', floors('1.7.0', '1.5.0'))).resolves.toBe(true)
    })

    it('lets the same 1.7 candidate through on iOS, which that release did not touch', async () => {
        const { needsStoreUpdate } = await load('ios', '1.5.0')
        await expect(needsStoreUpdate('1.7.1', floors('1.7.0', '1.5.0'))).resolves.toBe(false)
    })

    // A native point release: 1.73.5 changed Android in the line 1.73.0 opened.
    it('refuses an OTA floored at a second store build on the first binary of its line', async () => {
        const first = await load('android', '1.73.0')
        await expect(first.needsStoreUpdate('1.73.6-android', floors('1.73.5', '1.73.0'))).resolves.toBe(true)
        const second = await load('android', '1.73.5')
        await expect(second.needsStoreUpdate('1.73.6-android', floors('1.73.5', '1.73.0'))).resolves.toBe(false)
        const ios = await load('ios', '1.73.0')
        await expect(ios.needsStoreUpdate('1.73.6-ios', floors('1.73.5', '1.73.0'))).resolves.toBe(false)
    })

    it('falls back to the candidate version when the comment carries no floors', async () => {
        const { needsStoreUpdate } = await load('ios', '1.5.0')
        await expect(needsStoreUpdate('1.6.3', 'abc1234 — a plain commit message')).resolves.toBe(true)
        await expect(needsStoreUpdate('1.6.3', undefined)).resolves.toBe(true)
        await expect(needsStoreUpdate('1.5.4', undefined)).resolves.toBe(false)
    })

    // A comment is a human string, and a loose parse of one reads a commit
    // message as a version. Both platforms or neither, plain X.Y.Z only.
    it.each([
        ['one platform only', 'abc1234 [ota-floors: android=1.6.0]'],
        ['a prerelease', 'abc1234 [ota-floors: android=1.6.0-rc1 ios=1.5.0]'],
        ['a bare mention', 'abc1234 bumped ota-floors for android'],
    ])('ignores a malformed marker — %s', async (_label, comment) => {
        const { parseCandidateFloors } = await load('ios', '1.5.0')
        expect(parseCandidateFloors(comment)).toBeNull()
    })

    it('reads the marker out of a comment that also carries the commit line', async () => {
        const { parseCandidateFloors } = await load('ios', '1.5.0')
        expect(parseCandidateFloors(floors('1.6.0', '1.5.0'))).toEqual({ android: '1.6.0', ios: '1.5.0' })
    })
})

/**
 * A different question from needsStoreUpdate, and the only one the baked
 * constants can answer honestly: this install is running JS built for a native
 * contract it does not have, so a store update is owed whether or not any new
 * bundle exists.
 */
describe('runningBundleOutranksBinary', () => {
    const load = async (platform: 'android' | 'ios', binary: string, baked?: { android: string; ios: string }) => {
        jest.resetModules()
        if (baked) {
            process.env.NEXT_PUBLIC_OTA_FLOOR_ANDROID = baked.android
            process.env.NEXT_PUBLIC_OTA_FLOOR_IOS = baked.ios
        }
        jest.doMock('@/utils/capacitor', () => ({ isIOSNative: () => platform === 'ios' }))
        jest.doMock('@/utils/app-version', () => ({
            getBinaryInfo: async () => ({ appVersion: binary, appBuild: '1' }),
        }))
        return import('../ota-native-gate')
    }

    afterEach(() => {
        delete process.env.NEXT_PUBLIC_OTA_FLOOR_ANDROID
        delete process.env.NEXT_PUBLIC_OTA_FLOOR_IOS
        jest.dontMock('@/utils/capacitor')
        jest.dontMock('@/utils/app-version')
        jest.resetModules()
    })

    it('is true when the binary is behind the running bundle floor', async () => {
        const m = await load('android', '1.5.0', { android: '1.6.0', ios: '1.5.0' })
        await expect(m.runningBundleOutranksBinary()).resolves.toBe(true)
    })

    it('is false when the binary clears it', async () => {
        const m = await load('ios', '1.5.0', { android: '1.6.0', ios: '1.5.0' })
        await expect(m.runningBundleOutranksBinary()).resolves.toBe(false)
    })

    it('tells two binaries of one sprint line apart', async () => {
        const behind = await load('android', '1.73.0', { android: '1.73.5', ios: '1.73.0' })
        await expect(behind.runningBundleOutranksBinary()).resolves.toBe(true)
        const clear = await load('android', '1.73.5', { android: '1.73.5', ios: '1.73.0' })
        await expect(clear.runningBundleOutranksBinary()).resolves.toBe(false)
    })

    it('is false on a bundle with no baked floors', async () => {
        const m = await load('android', '1.5.0')
        await expect(m.runningBundleOutranksBinary()).resolves.toBe(false)
    })
})

/**
 * The floors have to survive the download. A bundle is admitted at check time,
 * when the comment is in hand, but applied on a later launch — and the plugin's
 * queue carries only an id and a version. Without this, the launch-time gate
 * re-asks with nothing to answer from, falls back to the version rule, and
 * disarms the bundle the check just approved: an iOS 1.5.0 install downloads
 * 1.6.3 and throws it away on every launch, forever.
 */
describe('staged floors', () => {
    let gate: typeof import('../ota-native-gate')

    beforeEach(async () => {
        window.localStorage.clear()
        jest.resetModules()
        jest.doMock('@/utils/capacitor', () => ({ isIOSNative: () => true }))
        jest.doMock('@/utils/app-version', () => ({
            getBinaryInfo: async () => ({ appVersion: '1.5.0', appBuild: '1' }),
        }))
        gate = await import('../ota-native-gate')
    })

    afterEach(() => {
        jest.dontMock('@/utils/capacitor')
        jest.dontMock('@/utils/app-version')
        jest.resetModules()
    })

    const marker = '[ota-floors: android=1.6.0 ios=1.5.0]'

    it('carries the admitting floors from the check to the next launch', async () => {
        // check time: admitted on the candidate's iOS floor
        await expect(gate.needsStoreUpdate('1.6.3', `abc1234 — subject ${marker}`)).resolves.toBe(false)
        gate.rememberStagedFloors('b-9', `abc1234 — subject ${marker}`)

        // next launch: only the id and version remain, and the answer must hold
        await expect(gate.needsStoreUpdate('1.6.3', gate.stagedFloors('b-9'))).resolves.toBe(false)
    })

    it('gives nothing back for a different bundle id', async () => {
        gate.rememberStagedFloors('b-9', `abc1234 ${marker}`)
        expect(gate.stagedFloors('b-other')).toBeUndefined()
        // …so the launch gate falls back to the version rule and refuses
        await expect(gate.needsStoreUpdate('1.6.3', gate.stagedFloors('b-other'))).resolves.toBe(true)
    })

    // A bundle staged before any of this existed has no entry, which must read as
    // "no floors" rather than as an error.
    it('gives nothing back when nothing was remembered', () => {
        expect(gate.stagedFloors('b-9')).toBeUndefined()
    })

    it('replaces the entry on each stage, so only the queued bundle is described', () => {
        gate.rememberStagedFloors('b-9', `abc1234 ${marker}`)
        gate.rememberStagedFloors('b-10', 'abc1234 — no floors here')
        expect(gate.stagedFloors('b-9')).toBeUndefined()
        expect(gate.stagedFloors('b-10')).toBeUndefined()
    })

    it('drops the entry when the queue is dropped', () => {
        gate.rememberStagedFloors('b-9', `abc1234 ${marker}`)
        gate.forgetStagedFloors()
        expect(gate.stagedFloors('b-9')).toBeUndefined()
    })

    it('survives unreadable storage without throwing', () => {
        window.localStorage.setItem('capgoStagedFloors', 'not json')
        expect(gate.stagedFloors('b-9')).toBeUndefined()
    })
})
