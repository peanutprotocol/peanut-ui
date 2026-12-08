import Capacitor
import Foundation
import StoreKit

/*
 * Sets the SKAdNetwork 4 conversion value so ad networks learn which App Store
 * installs convert without IDFA or an ATT prompt (TASK-25637).
 * The advertised app needs no SKAdNetworkItems; only the app showing the ad lists them.
 * Deployment target is iOS 16.4, so the iOS 16.1 coarse + lockWindow API always exists.
 */
@objc(SkanConversionPlugin)
public class SkanConversionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SkanConversionPlugin"
    public let jsName = "SkanConversion"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "updateConversionValue", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getFirstLaunchAt", returnType: CAPPluginReturnPromise)
    ]

    private static let firstLaunchAtKey = "peanut.skan.firstLaunchAt"
    private static let initialLaunchRegisteredKey = "peanut.skan.initialLaunchRegistered"

    /**
     * Persists the first-launch timestamp in UserDefaults and opens the SKAN 4
     * window natively at launch (0 / low / lockWindow: false) before the WebView
     * boots, so installs that close early still register a Window 1 postback.
     */
    public static func registerInitialLaunchIfNeeded() {
        let defaults = UserDefaults.standard
        if defaults.string(forKey: firstLaunchAtKey) == nil {
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            defaults.set(formatter.string(from: Date()), forKey: firstLaunchAtKey)
        }
        guard !defaults.bool(forKey: initialLaunchRegisteredKey) else { return }
        SKAdNetwork.updatePostbackConversionValue(0, coarseValue: .low, lockWindow: false) { error in
            if error == nil {
                UserDefaults.standard.set(true, forKey: initialLaunchRegisteredKey)
            }
        }
    }

    @objc func getFirstLaunchAt(_ call: CAPPluginCall) {
        if let firstLaunchAt = UserDefaults.standard.string(forKey: Self.firstLaunchAtKey) {
            call.resolve(["firstLaunchAt": firstLaunchAt])
        } else {
            call.resolve(["firstLaunchAt": NSNull()])
        }
    }

    @objc func updateConversionValue(_ call: CAPPluginCall) {
        guard let fine = call.getInt("fine"), (0...63).contains(fine) else {
            call.reject("fine must be 0-63")
            return
        }
        let coarse: SKAdNetwork.CoarseConversionValue
        switch call.getString("coarse") {
        case "high": coarse = .high
        case "medium": coarse = .medium
        default: coarse = .low
        }
        let lockWindow = call.getBool("lockWindow") ?? false
        SKAdNetwork.updatePostbackConversionValue(fine, coarseValue: coarse, lockWindow: lockWindow) { error in
            if let error = error {
                call.reject(error.localizedDescription)
            } else {
                call.resolve(["value": true])
            }
        }
    }
}
