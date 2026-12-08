/**
 * The iOS privacy manifest is a store-binary file: a gap costs another store
 * release. App Store Connect refuses an upload whose own code calls a
 * required-reason API without a declared reason, and the manifest must say
 * "no tracking" because iOS has no ATT prompt (ad events never leave iOS).
 */
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

const IOS_APP = join(process.cwd(), 'ios/App/App')
const manifest = readFileSync(join(IOS_APP, 'PrivacyInfo.xcprivacy'), 'utf8')
const swift = readdirSync(IOS_APP)
    .filter((f) => f.endsWith('.swift'))
    .map((f) => readFileSync(join(IOS_APP, f), 'utf8'))
    .join('\n')

// what follows a key, up to the next key: its value
const valueOf = (key: string) => manifest.split(`<key>${key}</key>`)[1]?.split('<key>')[0] ?? ''

describe('iOS privacy manifest', () => {
    it('declares no tracking and no tracking domains', () => {
        expect(valueOf('NSPrivacyTracking')).toContain('<false/>')
        expect(valueOf('NSPrivacyTrackingDomains')).toMatch(/<array\/>/)
        for (const entry of manifest.split('<key>NSPrivacyCollectedDataTypeTracking</key>').slice(1)) {
            expect(entry.trimStart()).toMatch(/^<false\/>/)
        }
    })

    // the web code inside the app collects these too, and Apple counts web-view collection
    it.each([
        ['EmailAddress', 'signup'],
        ['PaymentInfo', 'bank account number (DynamicBankAccountForm)'],
        ['PhysicalAddress', 'bank account street address'],
        ['PhoneNumber', 'Colombia bank account phone'],
    ])('declares %s for the %s', (type) => {
        expect(manifest).toContain(`<string>NSPrivacyCollectedDataType${type}</string>`)
    })

    it('gives a reason for UserDefaults when the app code uses it', () => {
        expect(swift).toMatch(/UserDefaults/)
        const entry = manifest.split('NSPrivacyAccessedAPICategoryUserDefaults')[1]?.split('</dict>')[0] ?? ''
        expect(entry).toContain('CA92.1')
        // the app-group suite shared with the wallet extension
        if (/UserDefaults\(suiteName:/.test(swift)) expect(entry).toContain('1C8F.1')
    })

    it.each([
        ['NSPrivacyAccessedAPICategorySystemBootTime', /systemUptime|mach_absolute_time/],
        ['NSPrivacyAccessedAPICategoryDiskSpace', /volumeAvailableCapacity|systemFreeSize|statfs/],
        ['NSPrivacyAccessedAPICategoryActiveKeyboards', /activeInputModes/],
    ])('declares %s when the app code calls it', (category, call) => {
        if (call.test(swift)) expect(manifest).toContain(category)
    })
    it.each([
        'NSPrivacyCollectedDataTypePaymentInfo',
        'NSPrivacyCollectedDataTypePhysicalAddress',
        'NSPrivacyCollectedDataTypePhoneNumber',
    ])('declares %s, which the bank account forms collect', (type) => {
        expect(manifest).toContain(`<string>${type}</string>`)
    })
})
