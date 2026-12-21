import React from 'react'
import { act } from '@testing-library/react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { CHRISTMAS_THEME_BEFORE } from '../christmas'
import { SeatedSantaEdge } from '../SeatedSantaEdge'

jest.mock('react-dom/server', () => jest.requireActual('react-dom/server.node'))
jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => React.createElement('img', props as Record<string, string>),
}))

describe('useChristmasThemeActive hydration safety', () => {
    let container: HTMLDivElement
    let root: Root | undefined

    beforeEach(() => {
        container = document.createElement('div')
        document.body.appendChild(container)
    })

    afterEach(() => {
        if (root) {
            act(() => root!.unmount())
        }
        root = undefined
        container.remove()
        jest.restoreAllMocks()
    })

    it('hydrates cleanly inside the window and enables seated santa after hydration', async () => {
        const cutoffMs = Date.parse(CHRISTMAS_THEME_BEFORE)
        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(cutoffMs - 1000)
        const onRecoverableError = jest.fn()

        const serverHtml = renderToString(
            <SeatedSantaEdge>
                <div data-testid="hero-card">card</div>
            </SeatedSantaEdge>
        )
        expect(serverHtml).not.toContain('seated-santa-edge')

        container.innerHTML = serverHtml
        nowSpy.mockReturnValue(cutoffMs - 500)
        await act(async () => {
            root = hydrateRoot(
                container,
                <SeatedSantaEdge>
                    <div data-testid="hero-card">card</div>
                </SeatedSantaEdge>,
                { onRecoverableError }
            )
        })

        expect(onRecoverableError).not.toHaveBeenCalled()
        expect(container.querySelector('[data-testid="seated-santa-edge"]')).not.toBeNull()
    })

    it('hydrates cleanly without mismatch when client clock crosses the cutoff after ssr', async () => {
        const cutoffMs = Date.parse(CHRISTMAS_THEME_BEFORE)
        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(cutoffMs - 1000)
        const onRecoverableError = jest.fn()

        container.innerHTML = renderToString(
            <SeatedSantaEdge>
                <div data-testid="hero-card">card</div>
            </SeatedSantaEdge>
        )

        nowSpy.mockReturnValue(cutoffMs + 1000)
        await act(async () => {
            root = hydrateRoot(
                container,
                <SeatedSantaEdge>
                    <div data-testid="hero-card">card</div>
                </SeatedSantaEdge>,
                { onRecoverableError }
            )
        })

        expect(onRecoverableError).not.toHaveBeenCalled()
        expect(container.querySelector('[data-testid="seated-santa-edge"]')).toBeNull()
    })

    it('turns off seated santa automatically on an open page once the cutoff passes', async () => {
        const cutoffMs = Date.parse(CHRISTMAS_THEME_BEFORE)
        jest.useFakeTimers({ now: cutoffMs - 5_000 })
        try {
            const onRecoverableError = jest.fn()
            container.innerHTML = renderToString(
                <SeatedSantaEdge>
                    <div data-testid="hero-card">card</div>
                </SeatedSantaEdge>
            )

            await act(async () => {
                root = hydrateRoot(
                    container,
                    <SeatedSantaEdge>
                        <div data-testid="hero-card">card</div>
                    </SeatedSantaEdge>,
                    { onRecoverableError }
                )
            })

            expect(onRecoverableError).not.toHaveBeenCalled()
            expect(container.querySelector('[data-testid="seated-santa-edge"]')).not.toBeNull()

            await act(async () => {
                jest.advanceTimersByTime(5_000)
            })

            expect(container.querySelector('[data-testid="seated-santa-edge"]')).toBeNull()
        } finally {
            jest.useRealTimers()
        }
    })
})
