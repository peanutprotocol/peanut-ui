import { act, renderHook, waitFor } from '@testing-library/react'
import { withNuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import type { TRequestResponse } from '@/services/services.types'

jest.mock('../useRequestPot', () => ({
    useRequestPot: (request: TRequestResponse) => ({ request, payAmounts: undefined, refetch: jest.fn() }),
}))
jest.mock('@/lib/person/usePerson', () => ({ usePerson: () => ({ profile: undefined }) }))

import { ContributePotFlowProvider, useContributePotFlowContext } from '../ContributePotFlowContext'

const request = { uuid: 'pot-1', tokenAmount: '30', charges: [] } as unknown as TRequestResponse

// TASK-25467: a bank page or /verify opened to add money comes back to the pot with the amount
function renderContext(searchParams: string) {
    const updates: UrlUpdateEvent[] = []
    const Nuqs = withNuqsTestingAdapter({ searchParams, hasMemory: true, onUrlUpdate: (e) => updates.push(e) })
    const { result } = renderHook(() => useContributePotFlowContext(), {
        wrapper: ({ children }) => (
            <Nuqs>
                <ContributePotFlowProvider initialRequest={request}>{children}</ContributePotFlowProvider>
            </Nuqs>
        ),
    })
    return { result, updates }
}

it('reads the amount back from the URL, the usd amount with it', () => {
    const { result } = renderContext('?id=pot-1&amount=12.5')
    expect(result.current.amount).toBe('12.5')
    expect(result.current.usdAmount).toBe('12.5')
})

it('reads a split bill share from the link without taking it as a typed amount', () => {
    const { result } = renderContext('?id=pot-1&share=10')
    expect(result.current.shareAmount).toBe('10')
    expect(result.current.amount).toBe('')
})

it.each(['5e3', 'abc'])('ignores a URL amount the amount field would not hold: %s', (bad) => {
    const { result } = renderContext(`?id=pot-1&amount=${bad}`)
    expect(result.current.amount).toBe('')
})

it('writes the amount to the URL, keeps the pot id, and drops the amount on reset', async () => {
    const { result, updates } = renderContext('?id=pot-1')
    act(() => result.current.setAmount('20'))
    await waitFor(() => expect(updates.at(-1)?.queryString).toBe('?id=pot-1&amount=20'))
    act(() => result.current.resetContributePotFlow())
    await waitFor(() => expect(updates.at(-1)?.searchParams.has('amount')).toBe(false))
    expect(updates.at(-1)?.searchParams.get('id')).toBe('pot-1')
})
