/** @jest-environment jsdom */
import React from 'react'
import { render, screen } from '@testing-library/react'
import DesignSystemLayout from '../layout'
import DevLayout from '@/app/dev/layout'

jest.mock('next/navigation', () => ({
    usePathname: () => '/dev/ds/marketing/brand',
    notFound: jest.fn(),
}))
jest.mock('@/constants/dev-tools.consts', () => ({
    shouldBlockDevRoute: () => false,
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('../_components/DocNavDrawer', () => ({ DocNavDrawer: () => null }))
jest.mock('../_components/DocSidebar', () => ({ DocSidebar: () => null }))

describe('/dev/ds text selection (TASK-23852)', () => {
    it('enables text selection on DesignSystemLayout to override body select-none', () => {
        render(
            <DesignSystemLayout>
                <p>Design token guidance</p>
            </DesignSystemLayout>
        )
        const text = screen.getByText('Design token guidance')
        expect(text.closest('.select-text')).not.toBeNull()
    })

    it('enables text selection on DevLayout so /dev/ds-marketing-preview iframes stay selectable', () => {
        render(
            <DevLayout>
                <p>Marketing preview text</p>
            </DevLayout>
        )
        const text = screen.getByText('Marketing preview text')
        expect(text.closest('.select-text')).not.toBeNull()
    })
})
