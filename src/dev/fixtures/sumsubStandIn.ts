// A fixture's stand-in for Sumsub's WebSDK (Fixture.sumsub), so a screen that follows an SDK event can be
// checked and captured without Sumsub. useSumsubWebSdk loads no script while the global exists. Dev only:
// fixtureRespond, behind DEV_TOOLS_ENABLED, is its one caller.

const STEP_DELAY_MS = 300

/** After launch, reports the ID step done, as Sumsub does once the ID photos are in. */
export function installSumsubIdentityStepStandIn(): void {
    window.snsWebSdk = {
        init: () => {
            const handlers = new Map<string, (payload?: unknown) => void>()
            const chain: SnsWebSdkBuilderChain = {
                withConf: () => chain,
                withOptions: () => chain,
                on: (event, handler) => {
                    handlers.set(event, handler)
                    return chain
                },
                build: () => ({
                    launch: () => {
                        setTimeout(() => handlers.get('onStepCompleted')?.({ idDocSetType: 'IDENTITY' }), STEP_DELAY_MS)
                    },
                    destroy: () => {},
                }),
            }
            return chain
        },
    }
}
