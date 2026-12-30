import { Dialog, DialogBackdrop, DialogPanel, Transition } from '@headlessui/react'
import { Fragment, useContext, useRef } from 'react'
import { HomeMotion } from '../AppShell/motion'
import { useTranslations } from 'next-intl'
import { twMerge } from '@/utils/tw'
import { useBackHandler } from '@/hooks/useBackHandler'
import { closingOverlayProps, useOverlayVisibility } from '@/utils/overlay-visibility'
import { Button } from '@/components/0_Bruddle/Button'
import { Icon } from '../Icons/Icon'

export type ModalProps = {
    className?: string
    classWrap?: string
    classOverlay?: string
    classButtonClose?: string
    title?: string
    visible: boolean
    onClose: () => void
    initialFocus?: React.MutableRefObject<HTMLElement | null>
    children: React.ReactNode
    video?: boolean
    hideOverlay?: boolean
    classNameWrapperDiv?: string
    preventClose?: boolean
    closeTestId?: string
}

// This child lives through Headless UI's exit transition. Deferred prompts
// wait until the closing dialog and its focus lock have actually unmounted.
const ModalVisibility = () => {
    useOverlayVisibility(true)
    return null
}

const Modal = ({
    className,
    classWrap,
    classOverlay,
    classButtonClose,
    title,
    visible,
    onClose,
    initialFocus,
    children,
    video,
    hideOverlay,
    classNameWrapperDiv,
    preventClose = false,
    closeTestId,
}: ModalProps) => {
    let dialogRef = useRef(null)
    const inApp = useContext(HomeMotion)
    const tCommon = useTranslations('common')

    useBackHandler(() => {
        if (!preventClose) onClose()
        return true
    }, visible)

    return (
        <Transition show={visible} appear={!!inApp} as={Fragment}>
            <Dialog
                ref={dialogRef}
                initialFocus={initialFocus ?? dialogRef}
                className={`fixed inset-0 z-20 flex items-center overflow-auto scroll-smooth md:p-6 md:px-4 ${className}`}
                onClose={() => {
                    if (!preventClose) {
                        onClose()
                    }
                }}
            >
                <ModalVisibility />
                <Transition.Child
                    as={Fragment}
                    enter="ease-out duration-moderate"
                    enterFrom="opacity-0"
                    enterTo="opacity-100"
                    leave="ease-in duration-fast"
                    leaveFrom="opacity-100"
                    leaveTo="opacity-0"
                >
                    {/* In @headlessui/react v2, `DialogBackdrop` is purely
                     * visual — clicks on it do NOT call the Dialog's onClose,
                     * which is the v1→v2 regression Konrad flagged (M1-M2
                     * readiness: badge modal click-outside does nothing).
                     * Wire it explicitly here, gated by `preventClose` so
                     * destructive-confirmation modals still keep the gate. */}
                    <DialogBackdrop
                        className={`fixed inset-0 bottom-0 bg-black/85 sm:self-auto ${classOverlay}`}
                        onClick={() => {
                            if (!preventClose) onClose()
                        }}
                    />
                </Transition.Child>
                <Transition.Child
                    as={Fragment}
                    enter="ease-out duration-moderate"
                    enterFrom={`opacity-0 ${!video && 'motion-safe:scale-95'}`}
                    enterTo={`opacity-100 ${!video && 'scale-100'}`}
                    leave="ease-in duration-fast"
                    leaveFrom={`opacity-100 ${!video && 'scale-100'}`}
                    leaveTo={`opacity-0 ${!video && 'motion-safe:scale-95'}`}
                >
                    <DialogPanel
                        data-app-modal={inApp ? '' : undefined}
                        {...(!visible && closingOverlayProps)}
                        className={twMerge(
                            // transform-gpu + will-change promote the panel to its own
                            // compositor layer up front, so the scale/opacity enter tween
                            // doesn't hitch on first-frame rasterization (Android WebView)
                            `relative bottom-0 z-10 mx-0 w-full max-w-[26rem] transform-gpu self-end rounded-md border-0 bg-white will-change-transform outline-none sm:m-auto sm:self-auto dark:bg-black ${
                                video
                                    ? 'static aspect-video max-w-[64rem] overflow-hidden bg-black shadow-[0_2.5rem_8rem_rgba(0,0,0,0.5)] dark:border-transparent'
                                    : ''
                            } ${classWrap}`
                        )}
                    >
                        {!hideOverlay ? (
                            <>
                                {title ? (
                                    <>
                                        <div
                                            className={
                                                'border-b border-border-default px-4 py-4 text-start text-heading-card dark:border-white'
                                            }
                                        >
                                            {title}
                                        </div>
                                        <div className={classNameWrapperDiv}>{children}</div>
                                    </>
                                ) : (
                                    children
                                )}

                                {/* board 17829:74037: bare black X inside the panel's
                                    top corner — no circle, border or shadow. The box is
                                    still 40px for the touch target, inset so the glyph
                                    lands ~16px from the panel edge. */}
                                {video ? (
                                    <button
                                        type="button"
                                        aria-label={tCommon('close')}
                                        data-testid={closeTestId}
                                        className={twMerge(
                                            'absolute top-3 right-3 h-14 w-14 fill-white p-2 text-0',
                                            classButtonClose
                                        )}
                                        onClick={onClose}
                                    >
                                        <Icon name="cancel" size={24} className="transition-colors" />
                                    </button>
                                ) : (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="small"
                                        shape="square"
                                        aria-label={tCommon('close')}
                                        data-testid={closeTestId}
                                        icon={<Icon name="cancel" size={20} className="transition-colors" />}
                                        className={twMerge('absolute top-1 right-1 z-10 w-10 text-0', classButtonClose)}
                                        onClick={onClose}
                                    />
                                )}
                            </>
                        ) : (
                            <> {children}</>
                        )}
                    </DialogPanel>
                </Transition.Child>
            </Dialog>
        </Transition>
    )
}

export default Modal
