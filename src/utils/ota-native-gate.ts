import { getBinaryInfo } from '@/utils/app-version'
import { isIOSNative } from '@/utils/capacitor'
import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'

/**
 * The oldest native build of each platform this bundle may run on, baked in at
 * publish time by `scripts/ota-platform-floor.mjs`.
 *
 * A bundle's own version cannot answer the question. One release tag names two
 * binaries, and the field does not keep them in step: TestFlight has no
 * auto-update, so iOS sat on 1.5.0 while Android moved to 1.6.0 — and every
 * native input that changed between those releases was under `android/`. Read
 * as a number, bundle 1.6.x "needs a 1.6 binary" and the whole iOS population
 * is refused JS its binary runs perfectly. Read as a surface, iOS's floor is
 * 1.5.0 and Android's is 1.6.0, which is the truth.
 *
 * Absent on bundles published before the floors existed, and on web. Direct
 * member access on purpose — Next inlines `process.env.NEXT_PUBLIC_*` at build
 * time only when it is written literally.
 */
const OTA_FLOOR = {
    android: process.env.NEXT_PUBLIC_OTA_FLOOR_ANDROID,
    ios: process.env.NEXT_PUBLIC_OTA_FLOOR_IOS,
}

/** The baked floor for the platform this install is running on, if it has one. */
function platformFloor(): string | null {
    const floor = isIOSNative() ? OTA_FLOOR.ios : OTA_FLOOR.android
    return floor && nativeLine(floor) ? floor : null
}

/**
 * The floors of the bundle being OFFERED, read off the string Capgo returns with
 * it.
 *
 * The baked constants above describe the bundle that is *running*, which is the
 * wrong bundle to judge a candidate by: a candidate built after a native release
 * has a higher floor than anything the running JS knows about, and trusting the
 * running value would accept JS this binary cannot execute. Nothing in
 * `LatestVersion` carries `min_update_version`, but `comment` is round-tripped
 * from the upload (verified in the native implementations, which copy the
 * server's value onto the result), and the publish step writes the floors into
 * it. So the candidate's own numbers arrive before the download does.
 *
 * Anchored to the END of the comment, which is the part that makes it
 * unforgeable. The comment also carries the commit subject — arbitrary text a
 * contributor writes — and an unanchored match let a subject reading
 * `fix: ota-floors: android=9.9.9 ios=9.9.9 was wrong` win over the real
 * numbers appended after it. A floor of 9.9.9 refuses every bundle on every
 * binary, so that is fleet-wide OTA death by commit message. The publish lane
 * always appends its marker last, so the last one is the lane's, and `$` is
 * what guarantees we read that one.
 *
 * Otherwise deliberately narrow: both platforms or neither, plain X.Y.Z only. A
 * comment is a human string, and a loose parse of one is how a commit subject
 * gets read as a version.
 */
const FLOOR_MARKER = /\[ota-floors: android=(\d+\.\d+\.\d+) ios=(\d+\.\d+\.\d+)\]\s*$/

export function parseCandidateFloors(comment: string | undefined): { android: string; ios: string } | null {
    const match = FLOOR_MARKER.exec(comment ?? '')
    return match ? { android: match[1], ios: match[2] } : null
}

/*
 * The candidate's floors have to survive the download.
 *
 * A bundle is admitted at check time, when the comment is in hand, but applied
 * on a LATER LAUNCH — and the plugin's queue carries only an id and a version
 * (`BundleInfo` has no comment field). The launch-time gate would therefore
 * re-ask the question with nothing to answer it from, fall back to the version
 * rule, and disarm the very bundle the check had just approved: an iOS 1.5.0
 * install would download 1.6.3 and then throw it away on every launch, forever.
 *
 * So the marker is kept next to the staged id. Only one bundle is ever queued,
 * so this is one entry, replaced on each stage and dropped when the queue is.
 * An id that does not match means no floors, which is the conservative fallback
 * — including for a bundle staged before any of this existed.
 */
const STAGED_FLOORS_KEY = 'capgoStagedFloors'

export function rememberStagedFloors(bundleId: string, comment: string | undefined): void {
    const match = FLOOR_MARKER.exec(comment ?? '')
    if (!match) {
        removeStoredValue(STAGED_FLOORS_KEY)
        return
    }
    // The matched text, not the parsed values: one format, one parser, no second
    // shape to keep in step with the first.
    writeStoredValue(STAGED_FLOORS_KEY, JSON.stringify({ id: bundleId, marker: match[0] }))
}

export function stagedFloors(bundleId: string): string | undefined {
    try {
        const stored = JSON.parse(readStoredValue(STAGED_FLOORS_KEY) ?? '')
        return stored?.id === bundleId && typeof stored.marker === 'string' ? stored.marker : undefined
    } catch {
        return undefined
    }
}

export function forgetStagedFloors(): void {
    removeStoredValue(STAGED_FLOORS_KEY)
}

/**
 * The sprint line a release version belongs to.
 *
 * Peanut's scheme is `<major>.<line>.<n>` (scripts/release-version.mjs): the
 * line is the sprint, and store builds and OTAs share the `<n>` counter, so a
 * line can hold two binaries (1.73.0, then 1.73.5). The line alone is only the
 * fallback for a bundle without floors; floors compare on all three numbers.
 * Staging bundles use the same shape with the commit count as their `<n>`.
 */
export function nativeLine(version: string): [number, number] | null {
    const match = /^(\d+)\.(\d+)(?:\.|$)/.exec(version.trim())
    return match ? [Number(match[1]), Number(match[2])] : null
}

/**
 * Whether release version `a` sorts above `b` on all three numbers, ignoring a
 * `-ios`/`-android` suffix; a bare `1.6`, as App.getInfo() can report a
 * binary, reads as 1.6.0. Versions only ever increase, so a native version
 * below a floor is a binary older than the one that floor names, and a bundle
 * below a binary is JS older than the binary. Fails open (false) on a version
 * either side cannot be parsed, for the reason given on bundleNeedsNewerBinary.
 */
export function releaseAbove(a: string, b: string): boolean {
    const parse = (version: string) =>
        /^(\d+)\.(\d+)(?:\.(\d+))?(?:-|$)/
            .exec(version.trim())
            ?.slice(1)
            .map((value) => Number(value ?? 0))
    const x = parse(a)
    const y = parse(b)
    if (!x || !y) return false
    const difference = x.map((value, i) => value - y[i]).find((value) => value !== 0)
    return difference !== undefined && difference > 0
}

/**
 * Whether `bundleVersion` was built for a newer binary than `binaryVersion` —
 * i.e. only a store update can deliver it. Line-level: the fallback for a
 * candidate that carries no floors.
 *
 * The opposite direction is checked separately by `bundlePredatesBinary`:
 * legacy bridge channels deliberately allow below-native updates in Capgo.
 * A native release auto-publishes a bundle under its own version so that
 * devices on the new binary have something to update to (TASK-21793), and that
 * bundle is built from the same commit as the binary — new plugins, permissions
 * and entitlements included. Delivered to an older shell it is JS calling
 * native code that install does not have, which fails silently.
 *
 * Fails OPEN on a version either side cannot be parsed. Capgo's own floor
 * (`min_update_version`) is the server-side half of this rule; refusing every
 * update because a version is off-scheme is the failure that killed OTA for the
 * fleet for a month, and it is strictly worse than the one this guards against.
 */
export function bundleNeedsNewerBinary(bundleVersion: string, binaryVersion: string): boolean {
    const bundle = nativeLine(bundleVersion)
    const binary = nativeLine(binaryVersion)
    if (!bundle || !binary) return false
    if (bundle[0] !== binary[0]) return bundle[0] > binary[0]
    return bundle[1] > binary[1]
}

/**
 * Keep new binaries on JS from their own release or later while production
 * channels still serve the legacy bridges. A candidate's minimum native floor
 * says it can RUN here, not that it includes this release's fixes.
 *
 * The 1.5/1.6 fleet still needs lower-version bridge recovery, so this starts
 * with native 1.7. OTA rollbacks to JS built after this binary remain allowed. Unreadable versions keep the existing fail-open
 * behavior, and later candidates still pass through needsStoreUpdate.
 */
export async function bundlePredatesBinary(bundleVersion: string): Promise<boolean> {
    const binary = await getBinaryInfo()
    if (!binary?.appVersion || !bundleNeedsNewerBinary(binary.appVersion, '1.6.0')) return false
    return releaseAbove(binary.appVersion, bundleVersion)
}

/**
 * Whether this install needs a store update before it can run the JS on offer.
 *
 * Uses the offered candidate's own platform floor from its comment. Without a
 * valid marker, compares the candidate version conservatively. The running
 * bundle's baked floor is never authority for admitting a different bundle.
 *
 * False on web and whenever the binary's own version cannot be read — see the
 * fail-open reasoning above.
 */
export async function needsStoreUpdate(bundleVersion: string, candidateComment?: string): Promise<boolean> {
    const binary = await getBinaryInfo()
    if (!binary?.appVersion) return false

    // Best answer first: the candidate's own floor for this platform.
    const candidate = parseCandidateFloors(candidateComment)
    if (candidate) {
        const floor = isIOSNative() ? candidate.ios : candidate.android
        return releaseAbove(floor, binary.appVersion)
    }

    // No floors on the candidate — a bundle published before they existed, or a
    // server that did not return the comment. Compare its version, exactly as
    // before the floors: conservative, and the direction that cannot hand a
    // binary JS built against a native surface it lacks.
    return bundleNeedsNewerBinary(bundleVersion, binary.appVersion)
}

/**
 * Whether the binary is behind the floor of the JS it is ALREADY running.
 *
 * A different question from `needsStoreUpdate`, and the only one the baked
 * constants can answer honestly. It is what the profile's store row should
 * reflect: this install is running JS built for a newer native contract than it
 * has, so a store update is owed whether or not any new bundle exists.
 */
export async function runningBundleOutranksBinary(): Promise<boolean> {
    const floor = platformFloor()
    if (!floor) return false
    const binary = await getBinaryInfo()
    if (!binary?.appVersion) return false
    return releaseAbove(floor, binary.appVersion)
}
