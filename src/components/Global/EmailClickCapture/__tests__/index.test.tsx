import { render } from '@testing-library/react'
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing'
import posthog from 'posthog-js'
import EmailClickCapture from '../index'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

// the root layout's child segment: null on the root page, where a native full load at a deep link boots
let mockSegment: string | null = '(mobile-ui)'
jest.mock('next/navigation', () => ({ useSelectedLayoutSegment: () => mockSegment }))

const mount = (searchParams: string, onUrlUpdate = jest.fn<void, [UrlUpdateEvent]>()) => {
    const ui = () => (
        <NuqsTestingAdapter searchParams={searchParams} onUrlUpdate={onUrlUpdate}>
            <EmailClickCapture />
        </NuqsTestingAdapter>
    )
    const { rerender } = render(ui())
    return Object.assign(onUrlUpdate, { rerender: () => rerender(ui()) })
}

beforeEach(() => {
    jest.clearAllMocks()
    mockSegment = '(mobile-ui)'
})

describe('EmailClickCapture (TASK-22683)', () => {
    it('records an email click with its message and clears msg, keeping the UTM tags', async () => {
        const onUrlUpdate = mount('?msg=lifecycle.welcome&utm_source=peanut&utm_medium=email&utm_campaign=x')
        expect(posthog.capture).toHaveBeenCalledWith('notification_clicked', {
            msg: 'lifecycle.welcome',
            channel: 'email',
        })
        await new Promise((resolve) => setTimeout(resolve, 100))
        const params = onUrlUpdate.mock.calls.at(-1)![0].searchParams
        expect(params.get('msg')).toBeNull()
        expect(params.get('utm_medium')).toBe('email')
    })

    it('records a support email click but leaves msg to SupportDeepLink, which removes it with support=open', async () => {
        const onUrlUpdate = mount('?support=open&msg=support.message.received&utm_medium=email')
        expect(posthog.capture).toHaveBeenCalledWith('notification_clicked', {
            msg: 'support.message.received',
            channel: 'email',
        })
        await new Promise((resolve) => setTimeout(resolve, 100))
        expect(onUrlUpdate).not.toHaveBeenCalled()
    })

    it('leaves msg alone while the root page routes a native full load on, then clears it on the page, counting the click once (TASK-25775)', async () => {
        mockSegment = null
        const onUrlUpdate = mount('?request=made-up-request&msg=kyc.provider_additional_docs_required&utm_medium=email')
        await new Promise((resolve) => setTimeout(resolve, 100))
        // a URL write here cancels the root page's router.replace: the app stayed on a blank screen
        expect(onUrlUpdate).not.toHaveBeenCalled()

        mockSegment = '(mobile-ui)'
        onUrlUpdate.rerender()
        await new Promise((resolve) => setTimeout(resolve, 100))
        expect(onUrlUpdate.mock.calls.at(-1)![0].searchParams.get('msg')).toBeNull()
        expect(posthog.capture).toHaveBeenCalledTimes(1)
    })

    it('records nothing for a push open, which the click listener already counts', () => {
        mount('?msg=kyc.approved')
        expect(posthog.capture).not.toHaveBeenCalled()
    })

    it('records nothing for a value that is not a message type', () => {
        mount('?msg=a%40b.com&utm_medium=email')
        expect(posthog.capture).not.toHaveBeenCalled()
    })
})
