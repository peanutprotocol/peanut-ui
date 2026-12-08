import { nativeCapability } from './native-capability'

interface SkanConversionPlugin {
    updateConversionValue(options: { fine: number; coarse: 'low' | 'medium' | 'high' }): Promise<{ value: boolean }>
}

// App-local iOS plugin (ios/App/App/SkanConversionPlugin.swift). Older binaries
// and other platforms answer false, so nothing is stored and a later binary retries.
const SkanConversion = nativeCapability<SkanConversionPlugin>('SkanConversion', { platforms: ['ios'] })

const STATE_KEY = 'skan-conversion-state'

/** The values X Ads Manager maps (TASK-25637): 0 opens the window at launch, 63 is the first own deposit. */
const INSTALL = { fine: 0, coarse: 'low' } as const
const FIRST_DEPOSIT = { fine: 63, coarse: 'high' } as const

async function sync(firstDepositReceived: boolean | null | undefined): Promise<void> {
    if (!SkanConversion.isSupportedPlatform()) return
    const { Preferences } = await import('@capacitor/preferences')
    const state = (await Preferences.get({ key: STATE_KEY })).value
    // SKAN 4 lets a value go down, so nothing is sent after the deposit value.
    if (state === 'deposit') return
    const next = firstDepositReceived === true ? 'deposit' : state ? null : 'started'
    if (!next) return
    const sent = await SkanConversion.call(
        'updateConversionValue',
        next === 'deposit' ? FIRST_DEPOSIT : INSTALL,
        () => ({ value: false })
    )
    if (sent.value) await Preferences.set({ key: STATE_KEY, value: next })
}

let queue: Promise<void> = Promise.resolve()

/**
 * iOS native only. Opens the SKAdNetwork window on the first launch, and sets
 * the first-deposit value once per install. Calls run in order, so a late
 * launch value can never overwrite the deposit value.
 */
export function syncSkanConversion(firstDepositReceived: boolean | null | undefined): Promise<void> {
    queue = queue.then(() => sync(firstDepositReceived)).catch(() => {})
    return queue
}
