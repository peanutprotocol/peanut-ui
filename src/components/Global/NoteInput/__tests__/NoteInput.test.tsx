import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import NoteInput from '..'

const Controlled = () => {
    const [value, setValue] = useState('')
    return <NoteInput placeholder="Comment" value={value} onChange={setValue} />
}

// the field stopped at 140 characters and said nothing
it('counts the characters once the user types, against the limit it enforces', () => {
    render(<Controlled />)
    const input = screen.getByPlaceholderText('Comment')
    expect(input).toHaveAttribute('maxlength', '140')
    expect(screen.queryByText(/\/140/)).not.toBeInTheDocument()

    fireEvent.change(input, { target: { value: 'dinner' } })

    expect(screen.getByText('6/140')).toBeInTheDocument()
})
