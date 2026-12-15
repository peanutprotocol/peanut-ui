/**
 * A row title is either copy or data. Copy wraps, because a cut title hid what
 * the row does (QA 2026-09-24, "Withdraw to your own accou…"). Data — an
 * address, a bank name, a username — opts into one line, so it cannot stack
 * three lines at 375px.
 */
import { render, screen } from '@testing-library/react'
import { ListItem } from '../ListItem'

jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))

describe('ListItem title', () => {
    it('wraps a copy title by default', () => {
        render(<ListItem title="Withdraw to own account" />)
        const title = screen.getByText('Withdraw to own account')
        expect(title).toHaveClass('break-words')
        // a word too long for the line hyphenates ("Transferên-cia"), never breaks bare (blind QA, release 171)
        expect(title).toHaveClass('hyphens-auto')
        expect(title).not.toHaveClass('truncate')
    })

    it('keeps the leading slot at its size beside a long title', () => {
        render(<ListItem title="A name far too long for one line" truncate leading={<img alt="Pix" />} />)
        // an img with max-width 100% has no min width, so without shrink-0 a long title squeezes it
        expect(screen.getByAltText('Pix').parentElement).toHaveClass('shrink-0')
    })

    it('keeps a data title on one line when asked', () => {
        render(<ListItem title="0x28c6c06298d514db089934071355e5743bf21d60" truncate />)
        const title = screen.getByText('0x28c6c06298d514db089934071355e5743bf21d60')
        expect(title).toHaveClass('truncate')
        expect(title).not.toHaveClass('break-words')
    })
})

describe('ListItem trailingWraps', () => {
    it('keeps the trailing slot whole by default', () => {
        render(<ListItem data-testid="row" title="Last season" trailing="$12.40 left · expires 9 Jan" />)
        const row = screen.getByTestId('row')
        expect(row.firstElementChild).not.toHaveClass('shrink-0')
        expect(row.lastElementChild).toHaveClass('shrink-0')
        expect(row.lastElementChild).not.toHaveClass('shrink')
    })

    it('gives the trailing slot the width that remains, and keeps the title column whole', () => {
        render(<ListItem data-testid="row" title="Last season" trailing="$12.40 left · expires 9 Jan" trailingWraps />)
        const row = screen.getByTestId('row')
        expect(row.firstElementChild).toHaveClass('shrink-0')
        expect(row.lastElementChild).toHaveClass('min-w-0', 'shrink')
        expect(row.lastElementChild).not.toHaveClass('shrink-0')
    })
})
