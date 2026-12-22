import { fireEvent, render, screen } from '@testing-library/react'
import { persistLocale } from '@/i18n/app/locale-store'
import { LocaleSwitcher } from '../LocaleSwitcher'

let pathname = '/en/help'

jest.mock('next/navigation', () => ({ usePathname: () => pathname }))
jest.mock('@/i18n/app/locale-store', () => ({ persistLocale: jest.fn() }))

const mockedPersist = persistLocale as jest.MockedFunction<typeof persistLocale>

const openAndGetOption = (name = 'Português (Brasil)') => {
    render(<LocaleSwitcher locale="en" label="Language" />)
    fireEvent.click(screen.getByRole('button', { name: /^Language:/ }))
    return screen.getByRole('link', { name })
}

describe('LocaleSwitcher', () => {
    beforeEach(() => {
        mockedPersist.mockClear()
        pathname = '/en/help'
        window.history.replaceState({}, '', '/en/help')
    })

    it('offers the Chinese landing page and persists the app tag', () => {
        pathname = '/'
        const option = openAndGetOption('简体中文')
        expect(option).toHaveAttribute('href', '/zh-hans')
        expect(option).toHaveAttribute('hrefLang', 'zh-Hans')
        fireEvent.click(option)
        expect(mockedPersist).toHaveBeenCalledWith('zh-Hans')
    })

    it('switches from /zh-hans to English via /lp so signed-in users are not bounced to /home', () => {
        pathname = '/zh-hans'
        render(<LocaleSwitcher locale="zh-hans" label="语言" />)
        fireEvent.click(screen.getByRole('button', { name: /^语言:/ }))
        const option = screen.getByRole('link', { name: 'English' })
        expect(option).toHaveAttribute('href', '/lp')
        fireEvent.click(option)
        expect(mockedPersist).toHaveBeenCalledWith('en')
    })

    it('persists the picked locale so the app cookie stops being stale', () => {
        fireEvent.click(openAndGetOption())

        // marketing 'pt-br' maps through toAppLocale to the app tag 'pt-BR'
        expect(mockedPersist).toHaveBeenCalledWith('pt-BR')
    })

    it('carries the query string across the locale switch', () => {
        pathname = '/en/content'
        window.history.replaceState({}, '', '/en/content?type=blog&q=fees')

        expect(openAndGetOption()).toHaveAttribute('href', '/pt-br/content?type=blog&q=fees')
    })

    it('adds no bare ? when there is no query', () => {
        expect(openAndGetOption()).toHaveAttribute('href', '/pt-br/help')
    })
})
