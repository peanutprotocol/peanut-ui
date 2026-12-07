import { nativeCapability } from './native-capability'

interface ClipboardDetectPlugin {
    hasStrings(options?: undefined): Promise<{ value: boolean }>
    hasProbableWebUrl(options?: undefined): Promise<{ value: boolean }>
}

// App-local native plugins (ios/App/App/ClipboardDetectPlugin.swift and
// android/.../ClipboardDetectPlugin.java); no web implementation exists, so
// callers must treat "unavailable" as false.
const ClipboardDetect = nativeCapability<ClipboardDetectPlugin>('ClipboardDetect', { platforms: ['ios', 'android'] })

/**
 * Native only: prompt-free "is there text on the clipboard?" check. It reads
 * metadata only (UIPasteboard.hasStrings, ClipDescription), so it never raises
 * the iOS 16+ "Allow Paste" alert or the Android 12+ paste notice. Returns
 * false on the web and on older binaries without the plugin (OTA'd JS).
 */
export async function clipboardHasStrings(): Promise<boolean> {
    return (await ClipboardDetect.call('hasStrings', undefined, () => ({ value: false }))).value
}

/**
 * Native only: prompt-free "does the clipboard probably contain a web url?"
 * (UIPasteboard.detectPatterns, Android's clip classification). Content is
 * never read, so no paste alert. Gates the deferred-deep-link clipboard read
 * (the hand-off is always a url) so unrelated clipboard text is never read.
 * False on the web and on binaries without the method.
 */
export async function clipboardHasProbableWebUrl(): Promise<boolean> {
    return (await ClipboardDetect.call('hasProbableWebUrl', undefined, () => ({ value: false }))).value
}
