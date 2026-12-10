/**
 * TASK-25833: a Rewards payback's Share receipt lives in More actions. Its row runs the action's
 * own tap handler, then shares the link through ShareButton's hook; the other rows are unchanged.
 */
import React from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { ReceiptMoreActionsDrawer } from '../ReceiptMoreActionsDrawer'

const mockShare = jest.fn()
let mockShared: { url?: string; title?: string } | undefined
jest.mock('@/components/Global/ShareButton/useShareAction', () => ({
    useShareAction: (options: { url?: string; title?: string }) => () => {
        mockShared = options
        mockShare()
    },
}))
jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

test('a share row runs its tap handler, then shares its link; a plain row shares nothing', () => {
    const onShareTap = jest.fn()
    const onDownload = jest.fn()
    renderWithIntl(
        <ReceiptMoreActionsDrawer
            open
            onOpenChange={jest.fn()}
            nested={false}
            actions={[
                {
                    icon: 'share',
                    title: 'Share receipt',
                    shareUrl: 'https://peanut.me/receipt/entry-1?kind=REWARD_PAYOUT',
                    shareTitle: 'Peanut receipt',
                    onSelect: onShareTap,
                    'data-testid': 'more-action-share-link',
                },
                { icon: 'download', title: 'Download receipt (PDF)', onSelect: onDownload, 'data-testid': 'dl' },
            ]}
        />
    )

    // menu order holds: the share row first
    const rows = screen.getAllByRole('button')
    expect(rows[0]).toHaveTextContent('Share receipt')
    expect(rows[1]).toHaveTextContent('Download receipt (PDF)')

    fireEvent.click(screen.getByTestId('dl'))
    expect(onDownload).toHaveBeenCalledTimes(1)
    expect(mockShare).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('more-action-share-link'))
    expect(onShareTap).toHaveBeenCalledTimes(1)
    expect(mockShare).toHaveBeenCalledTimes(1)
    expect(mockShared).toEqual({
        url: 'https://peanut.me/receipt/entry-1?kind=REWARD_PAYOUT',
        title: 'Peanut receipt',
    })
})
