import { render, screen, within } from '@testing-library/react'
import { getTranslations } from '@/i18n'
import { SUPPORTED_LOCALES } from '@/i18n/types'
import { createMdxComponents } from '../../mdx/components'
import { AppWalkthrough } from '../AppWalkthrough'
import { WALKTHROUGH_SCREENS } from '../appWalkthrough.screens'
import type { AppWalkthroughFlow } from '../appWalkthrough.types'

const FLOWS = Object.keys(WALKTHROUGH_SCREENS) as AppWalkthroughFlow[]

describe('AppWalkthrough', () => {
    it.each(FLOWS.flatMap((flow) => SUPPORTED_LOCALES.map((locale) => [flow, locale] as const)))(
        '%s on a %s page shows three steps, each with its own described screen',
        (flow, locale) => {
            render(<AppWalkthrough flow={flow} locale={locale} />)
            expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(getTranslations(locale).walkthroughTitle)
            const steps = screen.getAllByRole('listitem')
            expect(steps).toHaveLength(3)
            const alts = steps.map((step) => within(step).getByRole('img').getAttribute('alt'))
            expect(alts.every(Boolean)).toBe(true)
            expect(new Set(alts).size).toBe(3)
        }
    )

    it('dates the exchange rate on the QR screens', () => {
        const { container } = render(<AppWalkthrough flow="qr-argentina" />)
        expect(container.textContent).toContain('Exchange rate from December 22, 2026')
    })

    it('names no rate date on the bank screens, which show no rate', () => {
        const { container } = render(<AppWalkthrough flow="bank-accounts" />)
        expect(container.textContent).toContain('Real Peanut screens with sample data.')
        expect(container.textContent).not.toContain('Exchange rate')
    })

    it('tells residents of Brazil about the provider fee the sample does not show', () => {
        const { container } = render(<AppWalkthrough flow="pix-brazil" locale="pt-br" />)
        expect(container.textContent).toContain(getTranslations('pt-br').walkthroughNotePix)
    })

    it.each(['pix', 'constructor'])('renders nothing for the unknown flow "%s"', (flow) => {
        const { container } = render(<AppWalkthrough flow={flow as AppWalkthroughFlow} />)
        expect(container.childElementCount).toBe(0)
    })

    it('takes the page locale when content uses the MDX tag', () => {
        const { AppWalkthrough: MdxAppWalkthrough } = createMdxComponents('es-ar')
        render(<MdxAppWalkthrough flow="qr-argentina" />)
        expect(screen.getByText('Escaneá el QR')).toBeTruthy()
    })
})
