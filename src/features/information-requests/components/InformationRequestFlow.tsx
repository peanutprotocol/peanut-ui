'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useTranslations } from 'next-intl'
import { useInformationRequestFlow } from '../useInformationRequestFlow'
import { RequestItemStep } from './RequestItemStep'
import { RequestSendStep } from './RequestSendStep'
import { RequestSentStep } from './RequestSentStep'

const NO_FILES: readonly File[] = []

/**
 * The questions of a provider's request for more information, one item per step, then one send
 * (mono projects/bridge-rfis.md 3.4 and 3.5). It opens from the account's drawer.
 */
export function InformationRequestFlow() {
    const t = useTranslations('informationRequest')
    const tRoot = useTranslations()
    const flow = useInformationRequestFlow()
    const leave = useSafeBack(VERIFICATION_HREF, { replace: true })
    const { step, items, request } = flow

    if (flow.isLoading) return <Loading variant="mascot" coverFullScreen />
    if (!request || flow.isError)
        return (
            <PageStack>
                <NavHeader title={t('title')} onPrev={leave} />
                <PageStack.Center>
                    <Callout priority="error">{t('readFailed')}</Callout>
                    <Button variant="primary" className="w-full" onClick={() => void flow.retryRead()}>
                        {tRoot('common.tryAgain')}
                    </Button>
                </PageStack.Center>
            </PageStack>
        )
    // answered, or nothing left to answer: the provider has it
    if (step.kind === 'sent' || request.state !== 'open' || !items.length) return <RequestSentStep onDone={leave} />

    if (step.kind === 'send')
        return (
            <RequestSendStep
                items={items}
                texts={flow.texts}
                files={flow.files}
                sending={flow.send.isPending}
                failed={flow.send.data?.kind === 'refused' || flow.send.isError}
                onEdit={(index) => flow.goTo({ kind: 'item', index })}
                onBack={() => flow.goTo({ kind: 'item', index: items.length - 1 })}
                onSend={() => flow.send.mutate()}
            />
        )

    const item = items[step.index]
    return (
        <RequestItemStep
            key={item.id}
            item={item}
            index={step.index}
            count={items.length}
            text={flow.texts[item.id] ?? ''}
            files={flow.files[item.id] ?? NO_FILES}
            fileError={flow.fileError?.itemId === item.id ? flow.fileError.problem : null}
            onText={(text) => flow.setText(item.id, text)}
            onAddFiles={(files) => flow.addFiles(item.id, files)}
            onRemoveFile={(index) => flow.removeFile(item.id, index)}
            onBack={() => (step.index > 0 ? flow.goTo({ kind: 'item', index: step.index - 1 }) : leave())}
            onContinue={() =>
                flow.goTo(step.index < items.length - 1 ? { kind: 'item', index: step.index + 1 } : { kind: 'send' })
            }
        />
    )
}
