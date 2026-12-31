const fs = require('fs')
const path = require('path')

// PR CI cannot compile this plugin (the MeaWallet SDK is private), so this reads its source.
const plugin = fs.readFileSync(
    path.join(__dirname, '../../android/app/src/meawallet/java/me/peanut/wallet/PushProvisioningPlugin.java'),
    'utf8'
)

describe('Google Wallet record on logout', () => {
    const [, logout] = plugin.match(/public void clearWalletSession\(PluginCall call\) \{\n([\s\S]*?)\n {4}\}/) ?? []

    it('keeps the saved token, so the card screen does not offer Add again after a login', () => {
        expect(logout).toBeDefined()
        expect(logout).not.toMatch(/bindingFile|delete/)
    })

    it('still drops in-flight work, so an add that ends after logout saves nothing', () => {
        expect(logout).toContain('bindingGeneration++')
        expect(plugin).toContain('if (generation != bindingGeneration) return;')
    })
})
