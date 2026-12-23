/**
 * One drawer serves both tables, so the thing worth pinning is that it writes
 * through the adapter it was handed — a bank account must not be renamed by
 * the address-book call, and only the bank account asks before it is deleted.
 */
import React from 'react'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import DestinationEditDrawer, { type EditableDestination } from '../DestinationEditDrawer'
import { WithdrawalNotConfirmedError } from '../withdrawal-not-confirmed-error'

jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
    DrawerContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    DrawerDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}))

const account = (overrides: Partial<EditableDestination> = {}): EditableDestination => ({
    id: 'account-1',
    name: '',
    identifier: '···· 0802',
    maxLength: 15,
    rename: jest.fn().mockResolvedValue(undefined),
    ...overrides,
})

const open = (destination: EditableDestination, onClose = jest.fn()) => {
    render(<DestinationEditDrawer destination={destination} onClose={onClose} />, { wrapper: IntlWrapper })
    return onClose
}

const save = () => screen.getByRole('button', { name: /save/i })

it('renames through the adapter it was given, with the name trimmed', async () => {
    const destination = account()
    const onClose = open(destination)

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  Payroll  ' } })
    fireEvent.click(save())

    await waitFor(() => expect(destination.rename).toHaveBeenCalledWith('account-1', 'Payroll'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
})

it('deletes an address-book row at once, and offers no delete where there is none', async () => {
    const remove = jest.fn().mockResolvedValue(undefined)
    const onClose = jest.fn()
    const { unmount } = render(
        <DestinationEditDrawer
            destination={account({ id: 'address-1', remove, removeLabel: 'Delete address' })}
            onClose={onClose}
        />,
        { wrapper: IntlWrapper }
    )
    fireEvent.click(screen.getByRole('button', { name: 'Delete address' }))
    expect(remove).toHaveBeenCalledWith('address-1')
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    unmount()

    open(account())
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull()
})

describe('a bank account', () => {
    const bankAccount = (remove: () => Promise<unknown>) =>
        account({
            remove: jest.fn(remove),
            confirmRemove: true,
        })
    const askToDelete = () => fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const confirmDrawer = () => within(screen.getByTestId('destination-delete'))
    const confirmDelete = () => fireEvent.click(confirmDrawer().getByRole('button', { name: 'Delete' }))

    it('is deleted only after the confirmation', async () => {
        const destination = bankAccount(async () => undefined)
        const onClose = open(destination)

        askToDelete()
        expect(screen.getByText('Delete this bank account?')).toBeInTheDocument()
        expect(destination.remove).not.toHaveBeenCalled()

        confirmDelete()
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(destination.remove).toHaveBeenCalledWith('account-1')
    })

    it('is deleted once when the user taps twice', async () => {
        let finish = () => {}
        const destination = bankAccount(() => new Promise<void>((resolve) => (finish = resolve)))
        const onClose = open(destination)

        askToDelete()
        const deleteButton = confirmDrawer().getByRole('button', { name: 'Delete' })
        fireEvent.click(deleteButton)
        fireEvent.click(deleteButton)

        expect(destination.remove).toHaveBeenCalledTimes(1)
        finish()
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    })

    it('stays when the user cancels', () => {
        const destination = bankAccount(async () => undefined)
        const onClose = open(destination)

        askToDelete()
        fireEvent.click(confirmDrawer().getByRole('button', { name: 'Cancel' }))

        expect(screen.queryByTestId('destination-delete')).toBeNull()
        expect(destination.remove).not.toHaveBeenCalled()
        expect(onClose).not.toHaveBeenCalled()
    })

    it('says the delete failed, not that the name was not saved', async () => {
        const onClose = open(
            bankAccount(async () => {
                throw new Error('nope')
            })
        )

        askToDelete()
        confirmDelete()

        await confirmDrawer().findByText(/could not delete it/i)
        expect(screen.queryByText(/could not save the name/i)).toBeNull()
        expect(onClose).not.toHaveBeenCalled()

        fireEvent.click(confirmDrawer().getByRole('button', { name: 'Cancel' }))
        expect(screen.queryByText(/could not delete it/i)).toBeNull()
    })

    it('says what to do first while a withdrawal to it is not confirmed', async () => {
        const onClose = open(
            bankAccount(async () => {
                throw new WithdrawalNotConfirmedError()
            })
        )

        askToDelete()
        confirmDelete()

        await confirmDrawer().findByText(/open the account to check it/i)
        expect(screen.queryByText(/could not delete it/i)).toBeNull()
        expect(onClose).not.toHaveBeenCalled()
    })

    it('asks again for the next account after one is deleted', async () => {
        const onClose = jest.fn()
        const { rerender } = render(
            <DestinationEditDrawer destination={bankAccount(async () => undefined)} onClose={onClose} />,
            { wrapper: IntlWrapper }
        )
        askToDelete()
        confirmDelete()
        await waitFor(() => expect(onClose).toHaveBeenCalled())
        expect(screen.queryByTestId('destination-delete')).toBeNull()

        const next = bankAccount(async () => undefined)
        rerender(<DestinationEditDrawer destination={next} onClose={onClose} />)

        expect(screen.queryByTestId('destination-delete')).toBeNull()
        expect(next.remove).not.toHaveBeenCalled()
    })
})

it('keeps the drawer open and says so when the write fails', async () => {
    const destination = account({ rename: jest.fn().mockRejectedValue(new Error('nope')) })
    const onClose = open(destination)

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Payroll' } })
    fireEvent.click(save())

    await screen.findByText(/could not save the name/i)
    expect(onClose).not.toHaveBeenCalled()
})

it('clears a saved label through the same rename adapter', async () => {
    const destination = account({ name: 'Payroll' })
    const onClose = open(destination)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } })
    expect(save()).toBeEnabled()
    fireEvent.click(save())
    await waitFor(() => expect(destination.rename).toHaveBeenCalledWith('account-1', ''))
    expect(onClose).toHaveBeenCalled()
})
