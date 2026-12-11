'use client'

import Loading from '@/components/Global/Loading'
import { useModalsContext } from '@/context/ModalsContext'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'
import { useSafeBack } from '@/hooks/useSafeBack'
import { answersTaken } from '../requestFlow'
import { useInformationRequestFlow } from '../useInformationRequestFlow'
import { RequestItemScreen } from './RequestItemScreen'
import { RequestSendScreen } from './RequestSendScreen'
import { RequestSentScreen } from './RequestSentScreen'
import { RequestStatusScreen } from './RequestStatusScreen'

const NO_FILES: readonly File[] = []

/**
 * The questions of a provider's request for more information, one item per step, then one send
 * (mono projects/bridge-rfis.md 3.4, 3.5 and 9.1). It opens from the account's drawer.
 */
export function InformationRequestFlow() {
    const flow = useInformationRequestFlow()
    const { openSupportWithMessage } = useModalsContext()
    const leave = useSafeBack(VERIFICATION_HREF, { replace: true })
    const { step, items, request } = flow

    if (flow.isLoading) return <Loading variant="mascot" coverFullScreen />
    // the API stops serving a request once no account waits on it, so the read after this send can find none
    if (flow.status.kind === 'sent') return <RequestSentScreen onDone={leave} />
    if (flow.isError && request === undefined)
        return <RequestStatusScreen kind="read_failed" onLeave={leave} onRetry={() => void flow.retryRead()} />
    if (!request) return <RequestStatusScreen kind="closed" onLeave={leave} onRetry={leave} />
    if (answersTaken(request)) return <RequestSentScreen onDone={leave} />
    if (request.state === 'preparing') return <RequestStatusScreen kind="preparing" onLeave={leave} onRetry={leave} />
    // the provider's system refused the submission before any review: nothing arrived, and sending again cannot help
    if (flow.status.kind === 'refused')
        return (
            <RequestStatusScreen
                kind="refused"
                onLeave={leave}
                onRetry={leave}
                // English on purpose: the line is for the support agent
                onContactSupport={() =>
                    openSupportWithMessage("Information request: our provider's system refused the answers")
                }
            />
        )
    if (!items.length) return <RequestStatusScreen kind="closed" onLeave={leave} onRetry={leave} />

    if (step.kind === 'send')
        return (
            <RequestSendScreen
                items={items}
                texts={flow.texts}
                files={flow.files}
                fields={flow.fields}
                status={flow.status}
                busy={flow.isSending}
                onEdit={(index) => flow.goTo({ kind: 'item', index })}
                onBack={() => flow.goTo({ kind: 'item', index: items.length - 1 })}
                onSend={() => void flow.send()}
                onCheckAgain={flow.checkAgain}
            />
        )

    // a link to the result of a send this request has not taken opens its first question
    const index = step.kind === 'item' ? step.index : 0
    const item = items[index]
    return (
        <RequestItemScreen
            key={item.id}
            item={item}
            index={index}
            count={items.length}
            text={flow.texts[item.id] ?? ''}
            files={flow.files[item.id] ?? NO_FILES}
            fileError={flow.fileError?.itemId === item.id ? flow.fileError.problem : null}
            residence={request.residence ?? null}
            fieldValues={flow.fields[item.id]}
            fieldErrors={flow.fieldErrors[item.id]}
            onText={(text) => flow.setText(item.id, text)}
            onField={(key, value) => flow.setField(item.id, key, value)}
            onAddFiles={(files) => void flow.addFiles(item.id, files)}
            onRemoveFile={(at) => flow.removeFile(item.id, at)}
            onBack={() => (index > 0 ? flow.goTo({ kind: 'item', index: index - 1 }) : leave())}
            onContinue={() =>
                flow.goTo(index < items.length - 1 ? { kind: 'item', index: index + 1 } : { kind: 'send' })
            }
        />
    )
}
