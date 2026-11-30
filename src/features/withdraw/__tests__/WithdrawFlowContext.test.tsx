import { render, act } from '@testing-library/react'
import { WithdrawFlowProvider, useWithdrawFlow } from '../WithdrawFlowContext'
import { ADD_MONEY_RETURN_PARAM, keepWithdrawAddMoneyReturn } from '../add-money-return'

// probe that surfaces the real provider's state + actions to the test
let ctx: ReturnType<typeof useWithdrawFlow>
function Probe() {
    ctx = useWithdrawFlow()
    return null
}

describe('WithdrawFlowContext resetWithdrawFlow', () => {
    test('clears abandoned flow state, including the compatibility modal', () => {
        render(
            <WithdrawFlowProvider>
                <Probe />
            </WithdrawFlowProvider>
        )

        act(() => {
            ctx.setSelectedMethod({ type: 'crypto', title: 'Crypto' })
            ctx.setShowCompatibilityModal(true)
            ctx.setNetworkUnconfirmed(true)
            ctx.setScannedRecipient({ addressFamily: 'evm' })
        })
        expect(ctx.selectedMethod).toEqual({ type: 'crypto', title: 'Crypto' })
        expect(ctx.showCompatibilityModal).toBe(true)
        expect(ctx.networkUnconfirmed).toBe(true)
        expect(ctx.scannedRecipient).toEqual({ addressFamily: 'evm' })

        act(() => {
            ctx.resetWithdrawFlow()
        })

        expect(ctx.selectedMethod).toBeNull()
        expect(ctx.selectedBankAccount).toBeNull()
        // the reset used to leave a browser-back-abandoned modal armed for the
        // next /withdraw/crypto entry — pin that it closes with everything else
        expect(ctx.showCompatibilityModal).toBe(false)
        // a prefilled destination's pending network pick goes with its destination
        expect(ctx.networkUnconfirmed).toBe(false)
        // and so does the scan that opened the pay screen
        expect(ctx.scannedRecipient).toBeNull()
    })
})

// TASK-25467: "Add $X" may leave /withdraw for a bank page or /verify; the way back restores the step
describe('WithdrawFlowContext add-money return', () => {
    const draft = {
        method: { type: 'bridge', countryPath: 'germany', title: 'Bank' },
        account: { id: 'acc-1', type: 'iban' },
        recipient: { name: undefined, address: '0x1111111111111111111111111111111111111111' },
        scannedRecipient: { addressFamily: 'evm' },
    }
    beforeEach(() => {
        sessionStorage.clear()
        window.history.replaceState({}, '', '/withdraw')
    })

    test('on the way back it seeds the method, account and recipient, then forgets the draft', () => {
        keepWithdrawAddMoneyReturn(draft as never)
        window.history.replaceState({}, '', `/withdraw?step=amount&${ADD_MONEY_RETURN_PARAM}=1`)
        render(
            <WithdrawFlowProvider>
                <Probe />
            </WithdrawFlowProvider>
        )
        expect(ctx.selectedMethod).toEqual(draft.method)
        expect(ctx.selectedBankAccount).toEqual(draft.account)
        expect(ctx.recipient).toEqual(draft.recipient)
        expect(ctx.isValidRecipient).toBe(true)
        expect(ctx.scannedRecipient).toEqual(draft.scannedRecipient)
        expect(ctx.addMoneyReturn).toEqual(draft)
        expect(sessionStorage.length).toBe(0)
    })

    test('a fresh entry never picks up a kept draft', () => {
        keepWithdrawAddMoneyReturn(draft as never)
        render(
            <WithdrawFlowProvider>
                <Probe />
            </WithdrawFlowProvider>
        )
        expect(ctx.selectedMethod).toBeNull()
        expect(ctx.recipient.address).toBe('')
        expect(ctx.addMoneyReturn).toBeNull()
    })
})
