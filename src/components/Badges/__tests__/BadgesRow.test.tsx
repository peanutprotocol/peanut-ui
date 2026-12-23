import { fireEvent, render as rtlRender, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import React from 'react'
import type { ComponentProps } from 'react'
import BadgesRow from '@/components/Badges/BadgesRow'
import { getBadgeIcon } from '@/components/Badges/badge.utils'
import { PEANUT_API_URL } from '@/constants/general.consts'

const render = (ui: React.ReactElement, options?: Omit<Parameters<typeof rtlRender>[1], 'wrapper'>) =>
    rtlRender(ui, { wrapper: IntlWrapper, ...options })

jest.mock('next/image', () => ({
    __esModule: true,
    default: ({ unoptimized, fill, ...rest }: ComponentProps<'img'> & { unoptimized?: boolean; fill?: boolean }) => (
        <img {...rest} />
    ),
}))

jest.mock('@/components/Tooltip', () => ({
    Tooltip: ({ children, content }: { children: React.ReactNode; content: React.ReactNode }) => (
        <>
            {children}
            {content}
        </>
    ),
}))

const badge = (code: string, earnedAt: string) => ({
    code,
    name: code,
    description: null,
    iconUrl: null,
    earnedAt,
})

describe('BadgesRow', () => {
    it('does not mutate the badges array it is given', () => {
        // Oldest first, so a newest-first sort has to reorder them.
        const badges = [
            badge('OLDEST', '2024-01-01T00:00:00.000Z'),
            badge('MIDDLE', '2024-06-01T00:00:00.000Z'),
            badge('NEWEST', '2024-12-01T00:00:00.000Z'),
        ]

        render(
            <IntlWrapper>
                <BadgesRow badges={badges} />
            </IntlWrapper>
        )

        expect(badges.map((b) => b.code)).toEqual(['OLDEST', 'MIDDLE', 'NEWEST'])
    })

    it('uses backend self and public descriptions according to profile audience', () => {
        const apiBadge = {
            ...badge('NEW', '2026-08-04T00:00:00.000Z'),
            description: 'You earned this badge.',
            publicDescription: 'They earned this badge.',
        }

        const { rerender } = render(<BadgesRow badges={[apiBadge]} isSelfProfile />)
        expect(screen.getByText('You earned this badge.')).toBeInTheDocument()
        expect(screen.queryByText('They earned this badge.')).not.toBeInTheDocument()

        rerender(<BadgesRow badges={[apiBadge]} isSelfProfile={false} />)
        expect(screen.getByText('They earned this badge.')).toBeInTheDocument()
        expect(screen.queryByText('You earned this badge.')).not.toBeInTheDocument()
    })

    // a real catalog code: the api copy must still beat the app catalog
    it('prefers api copy over the app catalog for both audiences', () => {
        const apiBadge = {
            ...badge('VERIFIED', '2026-08-04T00:00:00.000Z'),
            name: 'Verificado',
            description: 'Verificaste tu identidad.',
            publicDescription: 'Verificó su identidad.',
        }

        const { rerender } = render(<BadgesRow badges={[apiBadge]} isSelfProfile />)
        expect(screen.getByText('Verificaste tu identidad.')).toBeInTheDocument()
        expect(screen.getByText('Verificado')).toBeInTheDocument()
        expect(screen.queryByText(/officially verified/)).not.toBeInTheDocument()

        rerender(<BadgesRow badges={[apiBadge]} isSelfProfile={false} />)
        expect(screen.getByText('Verificó su identidad.')).toBeInTheDocument()
        expect(screen.queryByText(/officially verified/)).not.toBeInTheDocument()
    })

    it('falls back to the badge code when the api sends no name', () => {
        render(<BadgesRow badges={[{ ...badge('VERIFIED', '2026-08-04T00:00:00.000Z'), name: '' }]} />)

        expect(screen.getByRole('img', { name: 'VERIFIED' })).toBeInTheDocument()
    })

    it('keeps an earned badge visible with generic art when the backend icon fails', () => {
        const apiBadge = {
            ...badge('NEW', '2026-08-04T00:00:00.000Z'),
            name: 'Backend Badge',
            iconUrl: `${PEANUT_API_URL}/badges/art/missing.svg`,
        }

        render(<BadgesRow badges={[apiBadge]} />)
        const image = screen.getByRole('img', { name: 'Backend Badge' })
        expect(image).toHaveAttribute('src', apiBadge.iconUrl)

        fireEvent.error(image)

        expect(image).toHaveAttribute('src', getBadgeIcon())
    })

    it('keeps the earned Offramp badge visible independently of migration-entry policy', () => {
        const offrampIconUrl = `${PEANUT_API_URL}/badges/art/offramp_user.523aa2c7b04b.png`
        render(
            <BadgesRow
                badges={[
                    {
                        ...badge('OFFRAMP_USER', '2026-08-04T00:00:00.000Z'),
                        name: 'Offramp User',
                        iconUrl: offrampIconUrl,
                    },
                ]}
            />
        )

        expect(screen.getByRole('img', { name: 'Offramp User' })).toHaveAttribute('src', offrampIconUrl)
    })
})
