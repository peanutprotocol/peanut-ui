/**
 * TASK-25467: a typed amount rides in ?amount=, so "Add $X" can leave for a bank page or /verify and
 * come back to the same request with the amount kept. An amount in the path is fixed and wins.
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import type { ParsedURL } from '@/lib/url-parser/types/payment'
import { SemanticRequestFlowProvider, useSemanticRequestFlowContext } from '../SemanticRequestFlowContext'

const ADDRESS = '0x2222222222222222222222222222222222222222'
const url = (amount?: string): ParsedURL => ({
    recipient: { identifier: ADDRESS, recipientType: 'ADDRESS', resolvedAddress: ADDRESS, person: null },
    amount,
    token: undefined,
    chain: undefined,
})

const renderContext = (parsedUrl: ParsedURL, search: Record<string, string> = {}) => {
    const updates: UrlUpdateEvent[] = []
    const view = renderHook(() => useSemanticRequestFlowContext(), {
        wrapper: ({ children }: { children: ReactNode }) => (
            <NuqsTestingAdapter searchParams={search} hasMemory onUrlUpdate={(e) => updates.push(e)}>
                <SemanticRequestFlowProvider initialParsedUrl={parsedUrl}>{children}</SemanticRequestFlowProvider>
            </NuqsTestingAdapter>
        ),
    })
    return { ...view, updates }
}

it('writes a typed amount to the URL and reads it back on return', async () => {
    const { result, updates } = renderContext(url())
    await act(async () => result.current.setAmount('12.5'))
    expect(result.current.amount).toBe('12.5')
    await waitFor(() => expect(updates.at(-1)?.queryString).toBe('?amount=12.5'))

    expect(renderContext(url(), { amount: '12.5' }).result.current.amount).toBe('12.5')
})

it('ignores ?amount= that is not an amount', () => {
    expect(renderContext(url(), { amount: '5e3' }).result.current.amount).toBe('')
})

it('keeps an amount in the path over one in the query', () => {
    expect(renderContext(url('25'), { amount: '1' }).result.current.amount).toBe('25')
})

it('drops the amount from the URL once the request is paid', async () => {
    const { result, updates } = renderContext(url(), { amount: '12.5' })
    await act(async () => result.current.setIsSuccess(true))
    await waitFor(() => expect(updates.at(-1)?.searchParams.has('amount')).toBe(false))
})
