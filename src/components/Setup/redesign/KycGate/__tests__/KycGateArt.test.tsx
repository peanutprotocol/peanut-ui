/** @jest-environment jsdom */
import React from 'react'
import { render, screen } from '@testing-library/react'
import { KycGateArt } from '../KycGateArt'

let mockDevice: 'std' | 'sm' = 'std'
jest.mock('@/components/Setup/redesign/shell/useShellDevice', () => ({
    useShellDevice: () => mockDevice,
}))
jest.mock('@/components/Setup/redesign/shell/MascotStage', () => ({
    MascotStage: ({ pose }: { pose: string }) => <div data-testid={`mascot-${pose}`} />,
}))
jest.mock('@/components/Setup/redesign/shell/CoinCharacter', () => ({
    CoinCharacter: () => <div data-testid="coin" />,
}))
jest.mock('@/components/Setup/redesign/shell/ArtPiece', () => ({
    ArtPiece: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

describe('KycGateArt', () => {
    test('leaves transform unset on standard phones (375×667 unchanged)', () => {
        mockDevice = 'std'
        render(<KycGateArt scene="asking" />)
        expect(screen.getByTestId('kyc-gate-art').style.transform).toBe('')
    })

    test('lifts art upward on small phones (320×568) so mascot feet clear the heading', () => {
        mockDevice = 'sm'
        render(<KycGateArt scene="asking" />)
        expect(screen.getByTestId('kyc-gate-art').style.transform).toBe('translateY(-110px)')
    })
})
