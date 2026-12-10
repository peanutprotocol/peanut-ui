/**
 * The iOS privacy manifest is a store-binary file: a gap costs another store
 * release. App Store Connect refuses an upload whose own code calls a
 * required-reason API without a declared reason. NSPrivacyTracking true with no
 * tracking domains is ITMS-91064 (build 1.54.0 rejected): the app connects to
 * no tracking domain, so the flag is false and the domains key is absent. The
 * data types still flag what goes to ad networks after ATT: the IDFA, hashed
 * email and conversion events.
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
    it('flags exactly the ad-network data types as tracking, with no tracking domains', () => {
        expect(valueOf('NSPrivacyTracking')).toContain('<false/>')
        expect(manifest).not.toContain('<key>NSPrivacyTrackingDomains</key>')

        const collectedTypesSection =
            manifest
                .split('<key>NSPrivacyCollectedDataTypes</key>')[1]
                ?.split('<key>NSPrivacyAccessedAPITypes</key>')[0] ?? ''
        const trackingTypes = collectedTypesSection
            .split('<dict>')
            .slice(1)
            .filter((entry) => /<key>NSPrivacyCollectedDataTypeTracking<\/key>\s*<true\/>/.test(entry))
            .map((entry) => entry.match(/<key>NSPrivacyCollectedDataType<\/key>\s*<string>([^<]+)<\/string>/)?.[1])

        expect(trackingTypes).toEqual([
            'NSPrivacyCollectedDataTypeEmailAddress',
            'NSPrivacyCollectedDataTypeProductInteraction',
            'NSPrivacyCollectedDataTypeOtherFinancialInfo',
            'NSPrivacyCollectedDataTypeDeviceID',
        ])

        const entryFor = (type: string) =>
            collectedTypesSection
                .split('<dict>')
                .slice(1)
                .find((entry) => entry.includes(`<string>${type}</string>`)) ?? ''
        for (const type of trackingTypes) {
            const entry = entryFor(type!)
            expect(entry).toMatch(/<key>NSPrivacyCollectedDataTypeLinked<\/key>\s*<true\/>/)
            expect(entry).toContain('<string>NSPrivacyCollectedDataTypePurposeDeveloperAdvertising</string>')
        }
        // Tracking adds a purpose; it never replaces what the app uses the data for.
        expect(entryFor('NSPrivacyCollectedDataTypeEmailAddress')).toContain(
            '<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>'
        )
        expect(entryFor('NSPrivacyCollectedDataTypeProductInteraction')).toContain(
            '<string>NSPrivacyCollectedDataTypePurposeAnalytics</string>'
        )
        expect(entryFor('NSPrivacyCollectedDataTypeOtherFinancialInfo')).toContain(
            '<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>'
        )
    })

    it('declares each collected data type once', () => {
        const types = [...manifest.matchAll(/<string>(NSPrivacyCollectedDataType[A-Za-z]+)<\/string>/g)]
            .map((m) => m[1])
            .filter((t) => !t.startsWith('NSPrivacyCollectedDataTypePurpose'))
        expect(types).toContain('NSPrivacyCollectedDataTypeEmailAddress')
        expect(new Set(types).size).toBe(types.length)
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
