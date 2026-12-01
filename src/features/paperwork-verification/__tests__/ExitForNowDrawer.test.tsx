/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react'
import { ExitForNowDrawer } from '../components/ExitForNowDrawer'
import type { ExitForNow } from '../exitForNow.types'

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('../analytics', () => ({ useKycControl: () => ({ track: jest.fn() }) }))
jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
    DrawerContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}))

describe('ExitForNowDrawer', () => {
    it('aborts an in-flight onExit signal when unmounted', () => {
        let capturedSignal: AbortSignal | undefined
        const onExit: ExitForNow = jest.fn((signal?: AbortSignal) => {
            capturedSignal = signal
            return new Promise<void>(() => {})
        })

        const view = render(<ExitForNowDrawer open onOpenChange={jest.fn()} onExit={onExit} />)
        fireEvent.click(screen.getByTestId('verify-id-exit-confirm'))
        expect(capturedSignal?.aborted).toBe(false)

        view.unmount()
        expect(capturedSignal?.aborted).toBe(true)
    })

    it('aborts an in-flight onExit signal when closed externally via open=false', () => {
        let capturedSignal: AbortSignal | undefined
        const onExit: ExitForNow = jest.fn((signal?: AbortSignal) => {
            capturedSignal = signal
            return new Promise<void>(() => {})
        })

        const view = render(<ExitForNowDrawer open onOpenChange={jest.fn()} onExit={onExit} />)
        fireEvent.click(screen.getByTestId('verify-id-exit-confirm'))
        expect(capturedSignal?.aborted).toBe(false)

        view.rerender(<ExitForNowDrawer open={false} onOpenChange={jest.fn()} onExit={onExit} />)
        expect(capturedSignal?.aborted).toBe(true)
    })
})
