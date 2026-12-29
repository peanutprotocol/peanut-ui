/** @jest-environment jsdom */
import React, { useLayoutEffect } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import enMessages from '@/i18n/app/messages/en.json'
import { KycGateCardFrame } from '../KycGateCardFrame'

/** Reports the load in a layout effect, which runs before the frame's own effects, as an instant page does. */
function LoadsAtOnce({ children }: { children: React.ReactNode }) {
    useLayoutEffect(() => {
        fireEvent.load(screen.getByTestId('kyc-gate-card-frame'))
    }, [])
    return children
}

test('a page that loads before the first effect does not stay under the loader', () => {
    render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
            <LoadsAtOnce>
                <KycGateCardFrame
                    src="about:blank"
                    onState={jest.fn()}
                    canReload={false}
                    onReload={jest.fn()}
                    waitingTap={null}
                />
            </LoadsAtOnce>
        </NextIntlClientProvider>
    )
    expect(screen.queryByTestId('kyc-gate-card-loading')).not.toBeInTheDocument()
})
