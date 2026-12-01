/** What an Exit that waited reports when it did not leave: the answers it waited for are not saved yet. */
export type UnsavedExit = {
    /** true once those answers land after all, false when their save fails */
    landed: Promise<boolean>
}

/**
 * Exit in "Exit for now?". A promise makes Exit wait (a save on its way); closing the drawer meanwhile aborts
 * `cancelled`, so the user stays. A promise that brings an UnsavedExit keeps the user in the flow. `warned`: the
 * drawer already says the answers are not saved, so Exit leaves without waiting.
 */
export type ExitForNow = (cancelled?: AbortSignal, warned?: boolean) => void | Promise<UnsavedExit | void>
