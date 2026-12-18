import { renderHook } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import type { ReactNode } from 'react'
import { useRewardsFormat } from '../useRewardsFormat'

const LOCALES = ['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'] as const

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

    it.each(LOCALES)('%s prints compact dollars without trailing .00 for whole amounts', (locale) => {
        const { result } = renderHook(() => useRewardsFormat(), { wrapper: inLocale(locale) })
        expect(result.current.compactMoney(10)).toBe('$10')
        expect(result.current.compactMoney(1000)).toBe('$1,000')
        expect(result.current.compactMoney(36.5)).toBe('$36.50')
        expect(result.current.compactMoney(9.12)).toBe('$9.12')
    })
})

describe('useRewardsFormat calendarDay', () => {
    // the season row and sheet print day before month, like lastUsableDay (TASK-25867)
    it.each([
        ['en', '7 Jan'],
        ['es-419', '7 ene'],
        ['es-AR', '7 ene'],
        ['pt-BR', '7 jan'],
        ['zh-Hans', '1月7日'],
    ] as const)('%s prints "%s"', (locale, day) => {
        const { result } = renderHook(() => useRewardsFormat(), { wrapper: inLocale(locale) })
        expect(result.current.calendarDay('2027-01-07T00:00:00.000Z')).toBe(day)
    })
})

describe('useRewardsFormat localCalendarDay', () => {
    it.each([
        ['en', '7 Jan'],
        ['es-419', '7 ene'],
        ['es-AR', '7 ene'],
        ['pt-BR', '7 jan'],
        ['zh-Hans', '1月7日'],
    ] as const)('%s prints "%s" in local timezone', (locale, day) => {
        const { result } = renderHook(() => useRewardsFormat(), { wrapper: inLocale(locale) })
        // midday local time is always 7 Jan in the test runner's local timezone
        const localNoon = new Date(2027, 0, 7, 12, 0, 0).toISOString()
        expect(result.current.localCalendarDay(localNoon)).toBe(day)
    })
})

describe('useRewardsFormat lastUsableDay', () => {
    // day before month in Latin scripts, with no "de" in pt (Kush, 11 dec 2026); es-AR falls back to es-419
    it.each([
        ['en', '30 Dec'],
        ['es-419', '30 dic'],
        ['es-AR', '30 dic'],
        ['pt-BR', '30 dez'],
        ['zh-Hans', '12月30日'],
    ] as const)('%s prints "%s"', (locale, day) => {
        const { result } = renderHook(() => useRewardsFormat(), { wrapper: inLocale(locale) })
        expect(result.current.lastUsableDay('2026-12-31T12:00:00.000Z')).toBe(day)
    })

    it('reuses its Intl.DateTimeFormat instances across calls for the same locale', () => {
        const dtfSpy = jest.spyOn(Intl, 'DateTimeFormat')
        try {
            const { result, rerender } = renderHook(() => useRewardsFormat(), { wrapper: inLocale('en') })
            const countAfterMount = dtfSpy.mock.calls.length
            expect(result.current.lastUsableDay('2026-12-31T12:00:00.000Z')).toBe('30 Dec')
            expect(result.current.lastUsableDay('2027-01-21T12:00:00.000Z')).toBe('20 Jan')
            rerender()
            expect(result.current.lastUsableDay('2027-02-15T12:00:00.000Z')).toBe('14 Feb')
            expect(result.current.calendarDay('2027-01-07T00:00:00.000Z')).toBe('7 Jan')
            expect(result.current.localCalendarDay(new Date(2027, 2, 5, 12, 0, 0).toISOString())).toBe('5 Mar')
            expect(result.current.calendarDay('2027-03-05T00:00:00.000Z')).toBe('5 Mar')
            expect(dtfSpy.mock.calls.length).toBe(countAfterMount)
        } finally {
            dtfSpy.mockRestore()
        }
    })
})
