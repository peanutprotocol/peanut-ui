import React from 'react'
import { renderHook } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { useRequestOrigin } from '@/components/Request/useRequestBack'

jest.mock('next/navigation', () => ({ usePathname: () => '/request' }))

const originFor = (searchParams: Record<string, string>) =>
    renderHook(() => useRequestOrigin(), {
        wrapper: ({ children }: { children: React.ReactNode }) => (
            <NuqsTestingAdapter searchParams={searchParams}>{children}</NuqsTestingAdapter>
        ),
    }).result.current

describe('useRequestOrigin', () => {
    it('is home without a returnTo', () => {
        expect(originFor({})).toBe('/home')
    })

    it('is the stated origin with one, so Done there does not say "Go to home"', () => {
        expect(originFor({ returnTo: '/profile' })).toBe('/profile')
    })
})
