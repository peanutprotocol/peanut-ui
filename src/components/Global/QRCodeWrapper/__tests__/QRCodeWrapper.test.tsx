import React from 'react'
import { render, screen } from '@testing-library/react'
import QRCodeWrapper from '../index'

jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => React.createElement('img', props as Record<string, string>),
}))

jest.mock('react-qr-code', () => ({
    __esModule: true,
    default: ({ value }: { value: string }) => <div data-testid="qr-code" data-value={value} />,
}))

jest.mock('@/components/Global/Loading', () => ({
    __esModule: true,
    default: () => <div data-testid="loading" />,
}))

jest.mock('@/assets/mascot', () => ({
    PEANUTMAN_PFP: '/mock/peanut-pfp.svg',
    PEANUTMAN_PFP_SANTA: '/mock/peanut-pfp-santa.webp',
}))

describe('QRCodeWrapper', () => {
    afterEach(() => {
        jest.restoreAllMocks()
    })

    it('uses the borderless santa emblem by default during the christmas window', () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T12:00:00Z'))
        render(<QRCodeWrapper url="https://peanut.me/claim#p=test" />)

        const logo = screen.getByAltText('qr center logo')
        expect(logo).toHaveAttribute('src', '/mock/peanut-pfp-santa.webp')
        expect(logo).not.toHaveClass('rounded-full')
    })

    it('falls back to PEANUTMAN_PFP outside the christmas window', () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-08T03:00:00Z'))
        render(<QRCodeWrapper url="https://peanut.me/claim#p=test" />)

        const logo = screen.getByAltText('qr center logo')
        expect(logo).toHaveAttribute('src', '/mock/peanut-pfp.svg')
        expect(logo).toHaveClass('rounded-full')
    })

    it('keeps an explicit centerImage override even during the christmas window', () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T12:00:00Z'))
        render(<QRCodeWrapper url="0x1234" centerImage="/tokens/usdc.png" />)

        const logo = screen.getByAltText('qr center logo')
        expect(logo).toHaveAttribute('src', '/tokens/usdc.png')
        expect(logo).toHaveClass('rounded-full')
    })
})
