import Capacitor
import StoreKit

/*
 * Sets the SKAdNetwork conversion value, so ad networks (X) learn which App
 * Store installs led to a first own deposit without IDFA or an ATT prompt.
 * The JS side (src/utils/skan-conversion.ts) chooses the values. The advertised
 * app needs no SKAdNetworkItems; only the app that shows the ad lists them.
 * The deployment target is 16.4, so the 16.1 coarse-value API always exists.
 */
@objc(SkanConversionPlugin)
public class SkanConversionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SkanConversionPlugin"
    public let jsName = "SkanConversion"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "updateConversionValue", returnType: CAPPluginReturnPromise)
    ]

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
        SKAdNetwork.updatePostbackConversionValue(fine, coarseValue: coarse) { error in
            if let error = error {
                call.reject(error.localizedDescription)
            } else {
                call.resolve(["value": true])
            }
        }
    }
}
