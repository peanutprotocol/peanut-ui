import { createRef } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from '..'
import { dispatchBackPress, resetBackHandlersForTests } from '@/utils/back-handler'
import { resetBottomNavVisibilityForTests, useBottomNavHidden } from '@/utils/bottom-nav-visibility'

const NavProbe = () => <span data-testid="nav-hidden">{String(useBottomNavHidden())}</span>

beforeAll(() => {
    window.matchMedia =
        window.matchMedia ||
        ((query: string) =>
            ({
                matches: false,
                media: query,
                addEventListener: () => {},
                removeEventListener: () => {},
                addListener: () => {},
                removeListener: () => {},
                dispatchEvent: () => false,
                onchange: null,
            }) as MediaQueryList)
})

describe('DrawerContent accessibility', () => {
    it('keeps the selected body and title through the exit, then uses the new selection on reopen', () => {
        const sheet = (name: string | null) => (
            <Drawer open={!!name}>
                <DrawerContent accessibleTitle={name ?? ''}>{name && <span>{name} details</span>}</DrawerContent>
            </Drawer>
        )
        const view = render(sheet('First'))
        const dialog = screen.getByRole('dialog')
        view.rerender(sheet(null))
        expect(dialog).toHaveAttribute('data-state', 'closed')
        expect(dialog).toHaveAttribute('inert')
        expect(dialog).toHaveAccessibleName('First')
        expect(dialog).toHaveTextContent('First details')
        view.rerender(sheet('Second'))
        expect(dialog).toHaveAttribute('data-state', 'open')
        expect(dialog).not.toHaveAttribute('inert')
        expect(dialog).toHaveAccessibleName('Second')
        expect(dialog).toHaveTextContent('Second details')
        expect(dialog).not.toHaveTextContent('First')
    })

    it('rejects activation in the frame after closing and restores it on reopen', () => {
        const onAction = jest.fn()
        const sheet = (open: boolean) => (
            <Drawer open={open}>
                <DrawerContent accessibleTitle="Actions">
                    <button onClick={onAction}>Deposit</button>
                </DrawerContent>
            </Drawer>
        )
        const view = render(sheet(true))
        const action = screen.getByText('Deposit')
        action.focus()
        view.rerender(sheet(false))
        expect(action).toBeInTheDocument()
        expect(fireEvent.keyDown(action, { key: 'Enter' })).toBe(false)
        expect(fireEvent.keyDown(action, { key: ' ' })).toBe(false)
        fireEvent.click(action)
        expect(onAction).not.toHaveBeenCalled()

        view.rerender(sheet(true))
        fireEvent.click(screen.getByText('Deposit'))
        expect(onAction).toHaveBeenCalledTimes(1)
    })

    it('renders a visually hidden DialogTitle from accessibleTitle', () => {
        render(
            <Drawer open>
                <DrawerContent accessibleTitle="Badge unlocked">
                    <div>body</div>
                </DrawerContent>
            </Drawer>
        )

        const dialog = screen.getByRole('dialog')
        const title = screen.getByText('Badge unlocked')
        expect(title).toHaveClass('sr-only')
        expect(dialog).toHaveAttribute('aria-labelledby', title.id)
    })

    it('labels the dialog with an explicit DrawerTitle child', () => {
        render(
            <Drawer open>
                <DrawerContent>
                    <DrawerTitle>Choose Network</DrawerTitle>
                </DrawerContent>
            </Drawer>
        )

        const dialog = screen.getByRole('dialog')
        const title = screen.getByText('Choose Network')
        expect(dialog).toHaveAttribute('aria-labelledby', title.id)
    })

    it('does not trigger the Radix missing-DialogTitle warning when accessibleTitle is set', () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})

        try {
            render(
                <Drawer open>
                    <DrawerContent accessibleTitle="Transaction Details">
                        <div>body</div>
                    </DrawerContent>
                </Drawer>
            )

            const logged = errorSpy.mock.calls.flat().join(' ')
            expect(logged).not.toContain('DialogTitle')
        } finally {
            errorSpy.mockRestore()
        }
    })
})

// jsdom has no layout, so this pins the contract as classes; the painted result
// is checked in a real browser by e2e/flows/drawer-shadow-clip.spec.ts.
describe('DrawerContent CTA shadow reserve (TASK-23054)', () => {
    it('reserves the deepest button shadow inside the scroll box, whatever padding the caller sets', () => {
        const scrollAreaRef = createRef<HTMLDivElement>()
        render(
            <Drawer open>
                <DrawerContent accessibleTitle="Sheet" scrollAreaClassName="pb-12" scrollAreaRef={scrollAreaRef}>
                    <button>Update residence</button>
                </DrawerContent>
            </Drawer>
        )

        const scrollArea = scrollAreaRef.current!
        expect(scrollArea).toHaveClass('overflow-auto', 'pb-12', 'after:block', 'after:h-2')
        // the wrapper gives the 8px back, so the sheet height does not change
        expect(scrollArea.parentElement).toHaveClass('-mb-2')
    })
})

describe('Drawer hardware back', () => {
    beforeEach(() => {
        resetBackHandlersForTests()
        resetBottomNavVisibilityForTests()
    })

    const pressBack = () => {
        let consumed = false
        act(() => {
            consumed = dispatchBackPress()
        })
        return consumed
    }

    it('closes an open controlled drawer through onOpenChange and consumes the press', () => {
        const onOpenChange = jest.fn()
        render(
            <Drawer open onOpenChange={onOpenChange}>
                <DrawerContent accessibleTitle="Sheet">
                    <div>body</div>
                </DrawerContent>
            </Drawer>
        )

        expect(pressBack()).toBe(true)
        expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it('consumes the press without closing a non-dismissible drawer', () => {
        const onOpenChange = jest.fn()
        render(
            <Drawer open onOpenChange={onOpenChange} dismissible={false}>
                <DrawerContent accessibleTitle="Sheet">
                    <div>body</div>
                </DrawerContent>
            </Drawer>
        )

        expect(pressBack()).toBe(true)
        expect(onOpenChange).not.toHaveBeenCalled()
    })

    it('never intercepts for a modal={false} sheet', () => {
        const onOpenChange = jest.fn()
        render(
            <Drawer open onOpenChange={onOpenChange} modal={false}>
                <DrawerContent accessibleTitle="Sheet">
                    <div>body</div>
                </DrawerContent>
            </Drawer>
        )

        expect(pressBack()).toBe(false)
        expect(onOpenChange).not.toHaveBeenCalled()
    })

    it('does not intercept while closed', () => {
        const onOpenChange = jest.fn()
        render(
            <Drawer open={false} onOpenChange={onOpenChange}>
                <DrawerContent accessibleTitle="Sheet">
                    <div>body</div>
                </DrawerContent>
            </Drawer>
        )

        expect(pressBack()).toBe(false)
    })

    it('opens and closes an uncontrolled DrawerTrigger drawer', async () => {
        render(
            <Drawer>
                <DrawerTrigger>open sheet</DrawerTrigger>
                <DrawerContent accessibleTitle="Sheet">
                    <div>body</div>
                </DrawerContent>
            </Drawer>
        )

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(pressBack()).toBe(false)

        fireEvent.click(screen.getByText('open sheet'))
        const dialog = await screen.findByRole('dialog')
        expect(dialog).toHaveAttribute('data-state', 'open')

        expect(pressBack()).toBe(true)
        // jsdom never fires vaul's exit animationend, so the node lingers: the
        // closed state and the released handler are the observable contract
        await waitFor(() => expect(dialog).toHaveAttribute('data-state', 'closed'))
        expect(pressBack()).toBe(false)
    })

    it('hands the press to a nested drawer before its parent', () => {
        const onOuterChange = jest.fn()
        const onInnerChange = jest.fn()
        render(
            <Drawer open onOpenChange={onOuterChange}>
                <DrawerContent accessibleTitle="Outer">
                    <Drawer nested open onOpenChange={onInnerChange}>
                        <DrawerContent accessibleTitle="Inner">
                            <div>inner body</div>
                        </DrawerContent>
                    </Drawer>
                </DrawerContent>
            </Drawer>
        )

        expect(pressBack()).toBe(true)
        expect(onInnerChange).toHaveBeenCalledWith(false)
        expect(onOuterChange).not.toHaveBeenCalled()
    })

    it('holds the bottom nav hidden only while open with hideBottomNav', () => {
        const view = render(
            <>
                <NavProbe />
                <Drawer open hideBottomNav>
                    <DrawerContent accessibleTitle="Sheet">
                        <div>body</div>
                    </DrawerContent>
                </Drawer>
            </>
        )
        expect(screen.getByTestId('nav-hidden')).toHaveTextContent('true')

        view.rerender(
            <>
                <NavProbe />
                <Drawer open={false} hideBottomNav>
                    <DrawerContent accessibleTitle="Sheet">
                        <div>body</div>
                    </DrawerContent>
                </Drawer>
            </>
        )
        expect(screen.getByTestId('nav-hidden')).toHaveTextContent('false')
    })

    it('does not touch the bottom nav without hideBottomNav or for a non-modal sheet', () => {
        render(
            <>
                <NavProbe />
                <Drawer open>
                    <DrawerContent accessibleTitle="Plain">
                        <div>body</div>
                    </DrawerContent>
                </Drawer>
                <Drawer open modal={false} hideBottomNav>
                    <DrawerContent accessibleTitle="Non-modal">
                        <div>body</div>
                    </DrawerContent>
                </Drawer>
            </>
        )
        expect(screen.getByTestId('nav-hidden')).toHaveTextContent('false')
    })
})
