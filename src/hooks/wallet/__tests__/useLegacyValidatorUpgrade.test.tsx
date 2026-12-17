import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { decodeFunctionData, padHex, sliceHex, zeroAddress, zeroHash } from 'viem'
import { KernelV3_1AccountAbi as abi } from '@zerodev/sdk'
import { MIGRATION_HELPER_ADDRESS, MigrationHelperAbi } from '@zerodev/sdk/accounts'
import { renderWithIntl } from '@/test-utils/intl'
import LegacyValidatorUpgradeModal from '@/components/Global/LegacyValidatorUpgradeModal'
import { useLegacyValidatorUpgrade } from '../useLegacyValidatorUpgrade'

// Jest maps the SDK to a stub. Exercise the installed ABI and the real self-call encoder.
jest.mock('@zerodev/sdk', () => ({
    ...jest.requireActual(process.cwd() + '/node_modules/@zerodev/sdk/_cjs/index.js'),
    ...jest.requireActual(process.cwd() + '/node_modules/@zerodev/sdk/_cjs/constants.js'),
    ...jest.requireActual(process.cwd() + '/node_modules/@zerodev/sdk/_cjs/accounts/index.js'),
}))
const wallet = '0x1111111111111111111111111111111111111111'
const v2 = '0x01ba45a2bfb8de3d24ca9d7f1b551e14dff5d690fd'
const v3 = '0x017ab16ff354acb328452f1d445b3ddee9a91e9e69'
const mockGetCode = jest.fn()
const mockRead = jest.fn()
const send = jest.fn()
const wait = jest.fn()
const mockEnsureClient = jest.fn()
const mockRebuild = jest.fn()
const mockSession = {
    userId: 'test',
    createdAt: '',
    demo: false,
    fixture: false,
}
jest.mock('@/app/actions/clients', () => ({
    peanutPublicClient: {
        getCode: (...args: unknown[]) => mockGetCode(...args),
        readContract: (...args: unknown[]) => mockRead(...args),
    },
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: mockSession, accounts: [{ type: 'peanut-wallet', identifier: wallet }] } }),
}))
jest.mock('@/context/kernelClient.context', () => ({
    ...jest.requireActual('@/context/kernelClient.context'),
    useKernelClient: () => ({ ensureClientForChain: mockEnsureClient, rebuildClientForChain: mockRebuild }),
}))
jest.mock('@/dev/fixtures/active', () => ({ ensureActiveFixture: () => mockSession.fixture }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => mockSession.demo }))
jest.mock('@/utils/retry.utils', () => ({ retryAsync: (read: () => Promise<unknown>) => read() }))

const client = {
    account: { address: wallet },
    chain: { id: 42161 },
    sendUserOperation: send,
    waitForUserOperationReceipt: wait,
}
const migrationClient = { ...client, account: { address: wallet, getRootValidatorMigrationStatus: jest.fn() } }
function chain(root: string, hook: string) {
    mockRead.mockImplementation(async ({ functionName }) =>
        functionName === 'rootValidator' ? root : { hook, nonce: 1 }
    )
}
beforeEach(() => {
    jest.resetAllMocks()
    Object.assign(mockSession, {
        userId: 'test',
        createdAt: '2025-09-18T13:17:00Z',
        demo: false,
        fixture: false,
    })
    mockGetCode.mockResolvedValue('0x1234')
    mockEnsureClient.mockResolvedValue(client)
    mockRebuild.mockResolvedValue(client)
    send.mockResolvedValue('0xab')
    wait.mockResolvedValue({ success: true, receipt: { status: 'success' } })
    chain(v3, wallet)
})

function Gate() {
    const upgrade = useLegacyValidatorUpgrade()
    if (upgrade.status === 'safe') return <div>Wallet open</div>
    if (upgrade.status === 'checking') return null
    return <LegacyValidatorUpgradeModal {...upgrade} />
}

const update = () => screen.findByRole('button', { name: 'Update wallet security' })

it.each([{ createdAt: '2025-09-18T14:00:00.001Z' }, { userId: '' }, { demo: true }, { fixture: true }])(
    'skips the gate and makes no calls for %j',
    (session) => {
        Object.assign(mockSession, session)
        renderWithIntl(<Gate />)
        expect(screen.getByText('Wallet open')).toBeInTheDocument()
        expect(mockGetCode).not.toHaveBeenCalled()
        expect(mockRead).not.toHaveBeenCalled()
        expect(mockEnsureClient).not.toHaveBeenCalled()
    }
)

it('stays gated in checking immediately before the on-chain read resolves (even if client init is pending)', async () => {
    chain(v3, zeroAddress)
    let resolveCode!: (value: string) => void
    mockGetCode.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                resolveCode = resolve
            })
    )
    renderWithIntl(<Gate />)
    expect(screen.queryByText('Wallet open')).toBeNull()
    expect(mockEnsureClient).not.toHaveBeenCalled()
    resolveCode('0x1234')
    await screen.findByText('Wallet open')
})

it('allows a future root validator when the legacy hook is cleared', async () => {
    chain('0x019999999999999999999999999999999999999999', zeroAddress)
    renderWithIntl(<Gate />)
    await screen.findByText('Wallet open')
    expect(send).not.toHaveBeenCalled()
})

it.each([undefined, '0x'])('allows an undeployed wallet despite reverted getters (%s)', async (code) => {
    mockGetCode.mockResolvedValue(code)
    mockRead.mockRejectedValue(new Error('no data'))
    renderWithIntl(<Gate />)
    await screen.findByText('Wallet open')
    expect(send).not.toHaveBeenCalled()
})

it('includes the cutoff itself and allows a clean patched wallet', async () => {
    mockSession.createdAt = '2025-09-18T14:00:00Z'
    chain(v3, zeroAddress)
    renderWithIntl(<Gate />)
    await screen.findByText('Wallet open')
    expect(mockGetCode).toHaveBeenCalledWith({ address: wallet })
    expect(mockRead).toHaveBeenCalledWith(
        expect.objectContaining({
            address: wallet,
            functionName: 'validationConfig',
            args: [expect.stringMatching(new RegExp('^' + v2 + '$', 'i'))],
        })
    )
    expect(send).not.toHaveBeenCalled()
})

it('blocks a 13:17Z wallet until uninstall confirms and both getters are re-read', async () => {
    renderWithIntl(<Gate />)
    const button = await update()
    expect(screen.getByRole('heading')).toHaveTextContent('Security update required')
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('main'))
    expect(screen.queryByText('Wallet open')).toBeNull()
    let finish!: () => void
    wait.mockImplementation(
        () =>
            new Promise((resolve) => {
                finish = () => resolve({ success: true, receipt: { status: 'success' } })
            })
    )
    fireEvent.click(button)
    await waitFor(() => expect(wait).toHaveBeenCalledWith(expect.objectContaining({ hash: '0xab' })))
    expect(screen.getByRole('button', { name: /Updating security/ })).toBeDisabled()
    expect(mockRead).toHaveBeenCalledTimes(2)
    expect(mockEnsureClient).toHaveBeenCalledWith('42161')
    const [call] = send.mock.calls[0][0].calls
    expect(call).toMatchObject({ to: wallet, value: 0n })
    const outer = decodeFunctionData({ abi, data: call.data })
    expect(outer.functionName).toBe('execute')
    const [delegateMode, delegatePayload] = outer.args as [`0x${string}`, `0x${string}`]
    expect(delegateMode).toBe(padHex('0xff', { size: 32, dir: 'right' }))
    expect(sliceHex(delegatePayload, 0, 20).toLowerCase()).toBe(MIGRATION_HELPER_ADDRESS.toLowerCase())
    const helperCall = decodeFunctionData({ abi: MigrationHelperAbi, data: sliceHex(delegatePayload, 20) })
    expect(helperCall.functionName).toBe('migrateWithCall')
    const [validators, permissionIds, innerMode, innerPayload] = helperCall.args as [
        readonly string[],
        readonly string[],
        `0x${string}`,
        `0x${string}`,
    ]
    expect(validators).toEqual([])
    expect(permissionIds).toEqual([])
    expect(innerMode).toBe(zeroHash)
    expect(sliceHex(innerPayload, 0, 20).toLowerCase()).toBe(wallet)
    expect(decodeFunctionData({ abi, data: sliceHex(innerPayload, 52) })).toEqual({
        functionName: 'uninstallModule',
        args: [1n, '0xbA45a2BFb8De3D24cA9D7F1B551E14dFF5d690Fd', '0x'],
    })
    chain(v3, zeroAddress)
    finish()
    await screen.findByText('Wallet open')
    expect(mockRead).toHaveBeenCalledTimes(4)
    expect(mockRebuild).not.toHaveBeenCalled()
})

it.each([zeroAddress, wallet])(
    'migrates through execute with an empty self-call, rebuilds and checks the remaining hook %s',
    async (hook) => {
        mockEnsureClient.mockResolvedValueOnce(migrationClient)
        chain(v2, wallet)
        const { result } = renderHook(useLegacyValidatorUpgrade)
        await waitFor(() => expect(result.current.status).toBe('needs_migration'))
        chain(v3, hook)
        await act(() => result.current.update())
        const [call] = send.mock.calls[0][0].calls
        expect(call).toMatchObject({ to: wallet, value: 0n })
        expect(decodeFunctionData({ abi, data: call.data })).toEqual({
            functionName: 'execute',
            args: [zeroHash, wallet + zeroHash.slice(2)],
        })
        expect(wait).toHaveBeenCalledTimes(1)
        expect(mockRead).toHaveBeenCalledTimes(4)
        expect(mockRebuild).toHaveBeenCalledWith('42161')
        if (hook !== zeroAddress) {
            expect(result.current.status).toBe('needs_uninstall')
            chain(v3, zeroAddress)
            await act(() => result.current.update())
            expect(send).toHaveBeenCalledTimes(2)
            expect(send.mock.calls[1][0].account).toBe(client.account)
        }
        expect(result.current.status).toBe('safe')
    }
)

it('keeps cancellation quiet and permits another passkey attempt', async () => {
    send.mockRejectedValueOnce(new DOMException('cancelled', 'NotAllowedError'))
    renderWithIntl(<Gate />)
    fireEvent.click(await update())
    const button = await update()
    expect(screen.queryByRole('alert')).toBeNull()
    chain(v3, zeroAddress)
    fireEvent.click(button)
    await screen.findByText('Wallet open')
    expect(send).toHaveBeenCalledTimes(2)
})

it('shows Retry and support on a failed check, without signing or exposing the RPC error', async () => {
    mockGetCode.mockRejectedValueOnce(new Error('raw RPC error'))
    renderWithIntl(<Gate />)
    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect(screen.getByRole('alert')).not.toHaveTextContent('raw RPC error')
    expect(screen.getByRole('link', { name: 'Contact support' })).toHaveAttribute(
        'href',
        expect.stringMatching(/^mailto:/)
    )
    fireEvent.click(retry)
    await update()
    expect(send).not.toHaveBeenCalled()
})

it.each(['unchanged', 'missing code', 'read failure', 'failed operation'])(
    'never unlocks after an inconclusive update (%s)',
    async (reason) => {
        renderWithIntl(<Gate />)
        const button = await update()
        if (reason === 'missing code') mockGetCode.mockResolvedValue(undefined)
        if (reason === 'read failure') mockRead.mockRejectedValue(new Error('RPC'))
        if (reason === 'failed operation') wait.mockResolvedValue({ success: false, receipt: { status: 'success' } })
        fireEvent.click(button)
        const retry = await screen.findByRole('button', { name: 'Retry' })
        expect(screen.queryByText('Wallet open')).toBeNull()
        mockGetCode.mockResolvedValue('0x1234')
        chain(v3, zeroAddress)
        fireEvent.click(retry)
        await screen.findByText('Wallet open')
        expect(send).toHaveBeenCalledTimes(1)
    }
)

it('replaces a stale migration signer before uninstall and ignores duplicate taps', async () => {
    mockEnsureClient.mockResolvedValue(migrationClient)
    const { result } = renderHook(useLegacyValidatorUpgrade)
    await waitFor(() => expect(result.current.status).toBe('needs_uninstall'))
    chain(v3, zeroAddress)
    await act(async () => {
        await Promise.all([result.current.update(), result.current.update()])
    })
    expect(mockRebuild).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0].account).toBe(client.account)
    expect(result.current.status).toBe('safe')
})

it('does not rebuild or unlock the next session when an earlier receipt arrives', async () => {
    mockEnsureClient.mockResolvedValue(migrationClient)
    chain(v2, wallet)
    let finish!: () => void
    wait.mockImplementation(
        () =>
            new Promise((resolve) => {
                finish = () => resolve({ success: true, receipt: { status: 'success' } })
            })
    )
    const { result, rerender } = renderHook(useLegacyValidatorUpgrade)
    await waitFor(() => expect(result.current.status).toBe('needs_migration'))
    let pending!: Promise<void>
    act(() => {
        pending = result.current.update()
    })
    await waitFor(() => expect(wait).toHaveBeenCalled())
    mockSession.userId = 'next'
    chain(v3, wallet)
    rerender()
    await waitFor(() => expect(result.current.status).toBe('needs_uninstall'))
    chain(v3, zeroAddress)
    await act(async () => {
        finish()
        await pending
    })
    expect(mockRebuild).not.toHaveBeenCalled()
    expect(result.current.status).toBe('needs_uninstall')
})
