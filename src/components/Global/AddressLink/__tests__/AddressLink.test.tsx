/** @jest-environment jsdom */
import React from 'react'
import { render, screen } from '@testing-library/react'
import AddressLink from '../index'

let mockPrimaryName: string | undefined

jest.mock('@/hooks/usePrimaryNameServer', () => ({
    usePrimaryNameServer: () => ({ primaryName: mockPrimaryName }),
}))
jest.mock('@/utils/native-platform', () => ({
    useNativePlatform: () => ({ isCapacitor: false }),
}))

describe('AddressLink monospace display (TASK-18989)', () => {
    beforeEach(() => {
        mockPrimaryName = undefined
    })

    it('renders raw crypto addresses in font-mono', () => {
        render(<AddressLink isLink={false} address="0x71C7656EC7ab88b098defB751B7401B5f6d8976F" />)
        const el = screen.getByText(/^0x71C7/)
        expect(el).toHaveClass('font-mono')
    })

    it('keeps resolved ENS names in the default sans font', () => {
        mockPrimaryName = 'vitalik.eth'
        render(<AddressLink isLink={false} address="0x71C7656EC7ab88b098defB751B7401B5f6d8976F" />)
        const el = screen.getByText('vitalik.eth')
        expect(el).not.toHaveClass('font-mono')
    })

    it('keeps plain usernames in the default sans font', () => {
        render(<AddressLink isLink={false} address="kushagra" />)
        const el = screen.getByText('kushagra')
        expect(el).not.toHaveClass('font-mono')
    })
})
