/** What an Exit that waited reports when it did not leave: the answers it waited for are not saved yet. */
export type UnsavedExit = {
    /** true once those answers land after all, false when their save fails */
    landed: Promise<boolean>
    /** leaves without waiting again: the user has been told */
    leave: () => void
}

/**
 * Exit in "Exit for now?". A promise makes Exit wait (a save on its way); closing the drawer meanwhile aborts
 * `cancelled`, so the user stays. A promise that brings an UnsavedExit keeps the user in the flow.
 */
export type ExitForNow = (cancelled?: AbortSignal) => void | Promise<UnsavedExit | void>
