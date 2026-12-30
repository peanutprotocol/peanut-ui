import { useAttentionOptional } from '@/features/attention/AttentionProvider'
import { useAnyAppOverlayOpen } from '@/utils/overlay-visibility'

/** Whether a modal or drawer covers Home, or is about to: a chosen prompt first loads its code. */
export function useHomeCovered() {
    const open = useAnyAppOverlayOpen()
    const chosen = useAttentionOptional()?.decision.interrupt
    return open || !!chosen
}
