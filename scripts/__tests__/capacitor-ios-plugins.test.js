// capacitor.config.ts names the build branch at load; the test must not depend on a git checkout.
process.env.PEANUT_BUILD_BRANCH = 'dev'
const pkg = require('../../package.json')
const config = require('../../capacitor.config').default

// The iOS allowlist keeps AppsFlyer out of the iOS binary. Anything else missing
// from it is dropped by `cap sync ios` in ios-release.yml: a missing Sumsub
// plugin removes KYC from iOS.
describe('ios.includePlugins', () => {
    it('lists every native plugin in package.json except AppsFlyer', () => {
        const runtimes = ['@capacitor/android', '@capacitor/cli', '@capacitor/core', '@capacitor/ios']
        const plugins = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
            .filter((name) => /capacitor|cordova|^@onesignal\/|^@sumsub\//i.test(name))
            .filter((name) => !runtimes.includes(name) && name !== 'appsflyer-capacitor-plugin')

        expect([...config.ios.includePlugins].sort()).toEqual(plugins.sort())
        expect(config.ios.includePlugins).toContain('@sumsub/cordova-idensic-mobile-sdk-plugin')
        expect(config.ios.includePlugins).not.toContain('appsflyer-capacitor-plugin')
    })
})
