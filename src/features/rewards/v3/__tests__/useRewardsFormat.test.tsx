import { renderHook } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import type { ReactNode } from 'react'
import { useRewardsFormat } from '../useRewardsFormat'

const LOCALES = ['en', 'es-419', 'es-AR', 'pt-BR'] as const

const inLocale = (locale: (typeof LOCALES)[number]) =>
    function Wrapper({ children }: { children: ReactNode }) {
        return (
            <NextIntlClientProvider locale={locale} messages={{}} timeZone="UTC">
                {children}
            </NextIntlClientProvider>
        )
    }

describe('useRewardsFormat money', () => {
    // es-AR printed "$9,12" and "$1.256,42" on rewards next to home's "$8,392.96" (TASK-25833)
    it.each(LOCALES)('%s prints dollars like home: "$9.12" and "$1,256.42"', (locale) => {
        const { result } = renderHook(() => useRewardsFormat(), { wrapper: inLocale(locale) })
        expect(result.current.money(9.12)).toBe('$9.12')
        expect(result.current.money(1256.42)).toBe('$1,256.42')
        // both decimals stay
        expect(result.current.money(10)).toBe('$10.00')
    })
})

describe('useRewardsFormat lastUsableDay', () => {
    // day before month in every locale, with no "de" in pt (Kush, 11 dec 2026); es-AR falls back to es-419
    it.each([
        ['en', '30 Dec'],
        ['es-419', '30 dic'],
        ['es-AR', '30 dic'],
        ['pt-BR', '30 dez'],
    ] as const)('%s prints "%s"', (locale, day) => {
        const { result } = renderHook(() => useRewardsFormat(), { wrapper: inLocale(locale) })
        expect(result.current.lastUsableDay('2026-12-31T12:00:00.000Z')).toBe(day)
    })

    it('reuses one Intl.DateTimeFormat instance across calls for the same locale', () => {
        const dtfSpy = jest.spyOn(Intl, 'DateTimeFormat')
        try {
            const { result, rerender } = renderHook(() => useRewardsFormat(), { wrapper: inLocale('en') })
            const countAfterMount = dtfSpy.mock.calls.length
            expect(result.current.lastUsableDay('2026-12-31T12:00:00.000Z')).toBe('30 Dec')
            expect(result.current.lastUsableDay('2027-01-21T12:00:00.000Z')).toBe('20 Jan')
            rerender()
            expect(result.current.lastUsableDay('2027-02-15T12:00:00.000Z')).toBe('14 Feb')
            expect(dtfSpy.mock.calls.length).toBe(countAfterMount)
        } finally {
            dtfSpy.mockRestore()
        }
    })
})
