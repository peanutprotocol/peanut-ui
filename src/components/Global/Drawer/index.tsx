'use client'

import * as React from 'react'
import { twMerge } from '@/utils/tw'
import { Drawer as DrawerPrimitive } from 'vaul'
import { useBackHandler } from '@/hooks/useBackHandler'
import { acquireBottomNavHide } from '@/utils/bottom-nav-visibility'
import { useOverlayVisibility } from '@/utils/overlay-visibility'

const DrawerVisibilityContext = React.createContext<{ owner: symbol; open: boolean } | null>(null)

// Radix keeps this child mounted during the exit animation, just like its
// portalled content and focus lock. A force-mounted, closed sheet stays inert.
const DrawerBody = ({
    children,
    accessibleTitle,
    forceMount,
}: Pick<DrawerContentProps, 'children' | 'accessibleTitle' | 'forceMount'>) => {
    const drawer = React.useContext(DrawerVisibilityContext)
    useOverlayVisibility(!forceMount || !!drawer?.open, drawer?.owner)
    // Selection-driven sheets clear their data on close. Keep the last frame only
    // while Radix keeps this portal mounted. A reopened sheet always uses live props.
    const last = React.useRef({ children, accessibleTitle })
    React.useLayoutEffect(() => {
        if (drawer?.open) last.current = { children, accessibleTitle }
    }, [drawer?.open, children, accessibleTitle])
    const cleared = children == null || children === false
    const frame = drawer && !drawer.open && !forceMount && cleared ? last.current : { children, accessibleTitle }
    return (
        <>
            {frame.accessibleTitle && <DrawerTitle className="sr-only">{frame.accessibleTitle}</DrawerTitle>}
            {frame.children}
        </>
    )
}

type DrawerProps = React.ComponentProps<typeof DrawerPrimitive.Root> & {
    /**
     * Set on a drawer opened from inside another drawer. Vaul's NestedRoot stacks
     * the two and scales the parent instead of the page; a plain Root nested in a
     * Root double-applies the background scale and fights over the scroll lock.
     */
    nested?: boolean
    /** Identity used by a deferred announcement to exclude its own open surface. */
    overlayOwner?: symbol
    /** Slide the app bottom nav out of view while this (modal) sheet is open. */
    hideBottomNav?: boolean
}

/*
 * Open state is mirrored here (controlled or not) so the wrapper can own the
 * hardware-back contract: a modal sheet consumes back and closes through the
 * same onOpenChange path vaul uses for drag/Escape/outside-click; a
 * non-dismissible one consumes it as a no-op; a modal={false} sheet never
 * intercepts.
 */
const Drawer = ({
    shouldScaleBackground = true,
    nested = false,
    hideBottomNav = false,
    overlayOwner,
    open,
    defaultOpen,
    onOpenChange,
    dismissible = true,
    modal = true,
    children,
    ...props
}: DrawerProps) => {
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen ?? false)
    const isControlled = open !== undefined
    const isOpen = isControlled ? open : uncontrolledOpen
    const localOwner = React.useRef(Symbol('drawer'))
    const owner = overlayOwner ?? localOwner.current
    // Publish requested opens before the portal mounts; its child retains the
    // same owner's hold until the closing content has actually left the DOM.
    useOverlayVisibility(isOpen, owner)

    const handleOpenChange = React.useCallback(
        (next: boolean) => {
            if (!isControlled) setUncontrolledOpen(next)
            onOpenChange?.(next)
        },
        [isControlled, onOpenChange]
    )

    useBackHandler(() => {
        if (dismissible) handleOpenChange(false)
        return true
    }, isOpen && modal)

    React.useEffect(() => {
        if (!hideBottomNav || !isOpen || !modal) return
        return acquireBottomNavHide()
    }, [hideBottomNav, isOpen, modal])

    const Root = nested ? DrawerPrimitive.NestedRoot : DrawerPrimitive.Root
    return (
        <Root
            shouldScaleBackground={shouldScaleBackground}
            snapToSequentialPoint
            open={isOpen}
            defaultOpen={defaultOpen}
            onOpenChange={handleOpenChange}
            dismissible={dismissible}
            modal={modal}
            {...props}
        >
            <DrawerVisibilityContext.Provider value={{ owner, open: isOpen }}>
                {children}
            </DrawerVisibilityContext.Provider>
        </Root>
    )
}
Drawer.displayName = 'Drawer'

const DrawerTrigger = DrawerPrimitive.Trigger

const DrawerPortal = DrawerPrimitive.Portal

const DrawerClose = DrawerPrimitive.Close

const DrawerOverlay = React.forwardRef<
    React.ElementRef<typeof DrawerPrimitive.Overlay>,
    React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Overlay>
>(({ className, ...props }, ref) => (
    <DrawerPrimitive.Overlay ref={ref} className={twMerge('fixed inset-0 z-50 bg-black/80', className)} {...props} />
))
DrawerOverlay.displayName = DrawerPrimitive.Overlay.displayName

type DrawerContentProps = React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Content> & {
    /** Screen-reader-only DialogTitle for drawers without a visible DrawerTitle (Radix a11y requirement). */
    accessibleTitle?: string
    /** Merged onto the inner scroll wrapper — the element that owns panning when content overflows. */
    scrollAreaClassName?: string
    /** Ref to the inner scroll wrapper, for callers that need to measure it. */
    scrollAreaRef?: React.Ref<HTMLDivElement>
}

const DrawerContent = React.forwardRef<React.ElementRef<typeof DrawerPrimitive.Content>, DrawerContentProps>(
    ({ className, children, accessibleTitle, scrollAreaClassName, scrollAreaRef, ...props }, ref) => (
        <DrawerPortal>
            <DrawerOverlay />
            <DrawerPrimitive.Content
                ref={ref}
                className={twMerge(
                    // chrome per the TX Details board (17490:115877): white background,
                    // no border, handle 32x5 sitting 8px from the top with 24px below.
                    // tx-details board 17835:84492: 16px top corners (was a hardcoded 10px)
                    // bg-white is deliberate (#2984, kush ruling 2026-09-07): the sheet
                    // is a clean white surface, not the page background
                    'fixed inset-x-0 bottom-0 z-50 mt-24 flex flex-col rounded-t-2xl bg-white',
                    className
                )}
                aria-describedby={undefined}
                {...props}
                // Radix holds focus through the exit. Escape then Enter must not activate a dismissed action.
                inert={React.useContext(DrawerVisibilityContext)?.open === false || props.inert}
                // no onTouchMove stopPropagation here: it silenced vaul's own
                // document-level touchmove handlers (scroll containment + drag
                // coordination), which broke dragging the sheet from its body.
                // pull-to-refresh ignores drawer touches itself (usePullToRefresh).
            >
                <div className="mx-auto mt-2 mb-6 h-[5px] w-8 rounded-full bg-foreground-secondary" />
                {/* -mb-2 gives back the 8px shadow reserve below, so the sheet
                 * keeps its height and every consumer's bottom spacing. */}
                <div className="-mb-2 flex w-full justify-center">
                    {/* The scroll wrapper owns the horizontal L/16 container
                     * padding (design.md spacing table). It must live HERE,
                     * inside the overflow box: overflow-auto clips painting at
                     * its own edge, so padding on the panel around it leaves a
                     * w-full button's 4px offset shadow outside the clip box —
                     * cut off in a straight line. Consumers must not re-add
                     * horizontal padding on the panel or on their content.
                     *
                     * The same holds at the bottom edge: a CTA that ends the
                     * content sits flush with the clip box, and the panel's own
                     * pb-* is outside it (TASK-23054, "Update residence"). The
                     * ::after block reserves 8px — the deepest button shadow —
                     * inside the box. It is a pseudo-element rather than padding
                     * so a consumer's scrollAreaClassName pb-* cannot remove it,
                     * and it sits above pb-safe-bottom, so the native inset still
                     * applies. */}
                    <div
                        ref={scrollAreaRef}
                        className={twMerge(
                            // scrollbar-none: android flashes a scrollbar on this
                            // container while the sheet itself is being dragged
                            'scrollbar-none max-h-[80vh] w-full overflow-auto px-4 pb-safe-bottom after:block after:h-2 md:max-w-xl',
                            scrollAreaClassName
                        )}
                    >
                        <DrawerBody accessibleTitle={accessibleTitle} forceMount={props.forceMount}>
                            {children}
                        </DrawerBody>
                    </div>
                </div>
            </DrawerPrimitive.Content>
        </DrawerPortal>
    )
)
DrawerContent.displayName = 'DrawerContent'

// No margin here on purpose. Most callers place the header in their own gapped
// flex column, so a margin on the shared primitive stacks with that gap (16 + 12
// = 28px) on every screen nobody touched. Each drawer owns the M/12 under its
// own head instead — see CancelSendLinkDrawer and KycRegionRestrictedModal.
const DrawerHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div
        // py only: the scroll wrapper owns the horizontal L/16 padding
        className={twMerge('grid gap-1 py-4 text-center sm:text-left', className)}
        data-testid="drawer-header"
        {...props}
    />
)
DrawerHeader.displayName = 'DrawerHeader'

const DrawerFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div className={twMerge('mt-auto flex flex-col gap-2 py-4', className)} {...props} />
)
DrawerFooter.displayName = 'DrawerFooter'

const DrawerTitle = React.forwardRef<
    React.ElementRef<typeof DrawerPrimitive.Title>,
    React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Title>
>(({ className, ...props }, ref) => (
    <DrawerPrimitive.Title
        ref={ref}
        // Heading/Card (18/700/24) as a token, not the vaul-boilerplate trio it
        // replaces. `font-semibold` and `leading-none` fill --tw-font-weight and
        // --tw-leading, which is where a type token reads ITS weight and line
        // height from — so the three callers passing `text-heading-s` got the
        // 24px size and kept this component's 600 weight and 1.0 line height.
        // A token in the same conflict group loses to the caller cleanly.
        // `tracking-tight` also went: every board style is letterSpacing 0.
        className={twMerge('text-heading-card', className)}
        {...props}
    />
))
DrawerTitle.displayName = DrawerPrimitive.Title.displayName

const DrawerDescription = React.forwardRef<
    React.ElementRef<typeof DrawerPrimitive.Description>,
    React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Description>
>(({ className, ...props }, ref) => (
    <DrawerPrimitive.Description
        ref={ref}
        className={twMerge('text-body-s text-foreground-secondary', className)}
        {...props}
    />
))
DrawerDescription.displayName = DrawerPrimitive.Description.displayName

export { Drawer, DrawerTrigger, DrawerClose, DrawerContent, DrawerHeader, DrawerFooter, DrawerTitle, DrawerDescription }
