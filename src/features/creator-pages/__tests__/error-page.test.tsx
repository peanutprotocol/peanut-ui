/** @jest-environment jsdom */
import { render, screen } from '@testing-library/react'
import CreatorPageError from '@/app/c/[username]/error'
import { captureException } from '@/utils/sentry-lazy'

let mockUsername = 'JuanAcervio'
jest.mock('next/navigation', () => ({ useParams: () => ({ username: mockUsername }) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureException: jest.fn() }))

describe('/c/<username> error page', () => {
    it('links to the creator invite and reports the error to Sentry', () => {
        const error = new Error('page threw')
        jest.spyOn(console, 'error').mockImplementation(() => {})
        render(<CreatorPageError error={error} />)
        expect(screen.getByRole('link', { name: 'Continue to Peanut' })).toHaveAttribute(
            'href',
            '/invite?code=juanacervio'
        )
        expect(captureException).toHaveBeenCalledWith(error)
    })

    it('falls back to the tagged squirrel invite if the OG Owls page fails', () => {
        mockUsername = 'og-owls'
        jest.spyOn(console, 'error').mockImplementation(() => {})
        render(<CreatorPageError error={new Error('campaign failed')} />)
        expect(screen.getByRole('link', { name: 'Continue to Peanut' })).toHaveAttribute(
            'href',
            '/invite?code=squirrel&badge_campaign=og-owls&utm_source=twitter&utm_medium=social&utm_campaign=og-owls'
        )
    })
})
