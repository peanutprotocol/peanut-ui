import { createReportDelivery } from '../crisp-report-delivery'

const report = (reportId: string | undefined, prefilledMessage = 'Bug report (Screen stuck) on /card') => ({
    locale: 'en',
    prefilledMessage,
    ...(reportId ? { reportId } : {}),
})

describe('createReportDelivery', () => {
    beforeEach(() => sessionStorage.clear())

    // A prefilled composer the user never sends leaves no conversation: the report must be a message.
    it('sends a report as the user message once the session has loaded, not before', () => {
        const push = jest.fn()
        const delivery = createReportDelivery(push)
        delivery.offer(report('r1'))
        expect(push).not.toHaveBeenCalled()

        delivery.markSessionLoaded()
        expect(push).toHaveBeenCalledWith(['do', 'message:send', ['text', 'Bug report (Screen stuck) on /card']])
    })

    it('sends each report once, across payload refreshes and a remounted proxy in the same tab', () => {
        const push = jest.fn()
        const delivery = createReportDelivery(push)
        delivery.markSessionLoaded()
        delivery.offer(report('r1'))
        delivery.offer(report('r1'))
        expect(push).toHaveBeenCalledTimes(1)

        const remounted = createReportDelivery(push)
        remounted.markSessionLoaded()
        remounted.offer(report('r1'))
        expect(push).toHaveBeenCalledTimes(1)

        remounted.offer(report('r2'))
        expect(push).toHaveBeenCalledTimes(2)
    })

    it('never sends a plain contact-support topic: the app does not speak for a user who did not ask', () => {
        const push = jest.fn()
        const delivery = createReportDelivery(push)
        delivery.markSessionLoaded()
        delivery.offer(report(undefined, 'Bank transfer deposit help'))
        delivery.offer(report('r3', ''))
        delivery.offer(null)
        expect(push).not.toHaveBeenCalled()
    })
})
