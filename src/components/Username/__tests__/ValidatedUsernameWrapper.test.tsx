/** @jest-environment jsdom */
/**
 * Release 171 chaos test: a 500 or a dropped connection on the username lookup told the payer
 * "We don't know any @alice". Only the API's own "no such user" says that; a failed lookup offers a retry.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { ValidatedUsernameWrapper } from '../ValidatedUsernameWrapper'

const mockLookUp = jest.fn()
jest.mock('@/lib/validation/recipient', () => ({ lookUpPeanutUsername: (name: string) => mockLookUp(name) }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Payment/Views/Error.validation.view', () => ({
    __esModule: true,
    default: ({ title }: { title: string }) => <h1>{title}</h1>,
}))

const unknownTitle = en.payment.validation.unknownUser.title.replace('{username}', 'alice')

const renderWrapper = () =>
    renderWithIntl(
        <ValidatedUsernameWrapper username="alice">
            <div data-testid="send-flow" />
        </ValidatedUsernameWrapper>
    )

beforeEach(() => mockLookUp.mockReset())

test('a found user opens the flow', async () => {
    mockLookUp.mockResolvedValue('found')
    renderWrapper()
    expect(await screen.findByTestId('send-flow')).toBeInTheDocument()
})

test('the API saying there is no such user shows "we don\'t know"', async () => {
    mockLookUp.mockResolvedValue('unknown')
    renderWrapper()
    expect(await screen.findByText(unknownTitle)).toBeInTheDocument()
})

test('a failed lookup shows an error with a retry, and the retry opens the flow', async () => {
    mockLookUp.mockResolvedValueOnce('failed').mockResolvedValueOnce('found')
    renderWrapper()

    expect(await screen.findByText(en.payment.errorPage.title)).toBeInTheDocument()
    expect(screen.queryByText(unknownTitle)).toBeNull()
    expect(screen.queryByTestId('send-flow')).toBeNull()

    fireEvent.click(screen.getByTestId('username-lookup-retry'))
    expect(await screen.findByTestId('send-flow')).toBeInTheDocument()
    expect(mockLookUp).toHaveBeenCalledTimes(2)
})
