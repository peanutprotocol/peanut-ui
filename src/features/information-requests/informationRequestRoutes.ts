/** The flow that answers a provider's request for more information. Plain constants, so any page can link here. */
export const INFORMATION_REQUEST_PATH = '/settings/verification/request'

/** The flow for one request. The id is the API's opaque request id: no personal data rides in the URL. */
export const informationRequestHref = (id: string) => `${INFORMATION_REQUEST_PATH}?request=${encodeURIComponent(id)}`
