import { useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { usePosterShare } from './usePosterShare'
import { useWrappedExport } from './useWrappedExport'
import { countryOptions, type Role } from './story'
import type { Card } from './journey'
import { Mark, Portrait, Stamps } from './Artwork'
import { Collage, type Design } from './StickerFlickScreen'
import { WishScreen } from './WishScreen'
import { Bananas } from './HighlightsScreen'
import styles from './wrapped.module.css'

const SITE = 'peanut.me'

interface PreviewProps {
    countries: string[]
    card: Card
    design?: Design
    question: Role
    bananas: number
    tone: string
    username: string | null
    changeColor: () => void
    close: () => void
    action: (type: 'save' | 'share') => void
}

// Every picture goes through this allowlist. No history rows, names, balances or dates.
// The text beside it adds only the member's own invite link, and the privacy line says so.
export function PosterScreen({
    card,
    countries,
    design,
    question,
    bananas,
    tone,
    username,
    changeColor,
    close,
    action,
}: PreviewProps) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    const preview = useRef<HTMLElement>(null)
    useEffect(() => {
        preview.current?.focus({ preventScroll: true })
    }, [])
    const ref = useRef<HTMLDivElement>(null)
    const [quiz, setQuiz] = useState(false)
    const key = JSON.stringify({ card, countries, design, question, bananas, tone, locale, quiz })
    const share = usePosterShare(card, quiz, username)
    const file = useWrappedExport(ref, key, share.text, share.onShared)
    const ready = file.status === 'ready' || file.status === 'saved'
    return (
        <section
            ref={preview}
            tabIndex={-1}
            className={styles.preview + ' ph-no-capture'}
            data-private
            data-sentry-mask
            aria-label={t('preview')}
        >
            <div className={styles.poster} ref={ref} data-tone={tone}>
                <Mark />
                {typeof card === 'object' ? (
                    <WishScreen {...card} />
                ) : card === 'stamps' ? (
                    quiz ? (
                        <>
                            <h2>{t('quiz')}</h2>
                            <Portrait moment="passport" />
                            <p>{countryOptions(countries.length).join(' · ')}</p>
                        </>
                    ) : (
                        <>
                            <h2>{t('stamps')}</h2>
                            <Stamps countries={countries} />
                            <p>{t('merchants')}</p>
                        </>
                    )
                ) : card === 'question' ? (
                    <>
                        <h2>{t('awards')}</h2>
                        <Portrait moment={question} />
                        <p>{t(`question.${question}`)}</p>
                    </>
                ) : (
                    <>
                        <h2>{t(`title.${card}`)}</h2>
                        {design ? (
                            <Collage design={design} />
                        ) : card === 'banana' ? (
                            <Bananas count={bananas} />
                        ) : (
                            <Portrait moment={card} />
                        )}
                        <p>{t(`line.${card}`)}</p>
                    </>
                )}
                <b className={styles.site}>{SITE}</b>
            </div>
            {card === 'stamps' && countries.length > 1 && (
                <Button variant="secondary" disabled={file.busy} onClick={() => setQuiz(!quiz)}>
                    {quiz ? t('answer') : t('challenge')}
                </Button>
            )}
            <p role="status">
                {file.status === 'error'
                    ? t('exportError')
                    : file.status === 'saved'
                      ? t('saved')
                      : file.busy
                        ? t('preparing')
                        : !file.canSave && !file.canShare
                          ? t('screenshot')
                          : t(file.withText ? 'privacyLink' : 'privacy')}
            </p>
            <div className={styles.actions}>
                <Button variant="secondary" onClick={close} aria-label={t('back')} icon="cancel" shape="square" />
                <Button
                    variant="secondary"
                    disabled={file.busy}
                    onClick={changeColor}
                    aria-label={t('style')}
                    icon="dice"
                    shape="square"
                />
                {file.status === 'error' ? (
                    <Button onClick={file.retry}>{t('retry')}</Button>
                ) : (
                    <>
                        {file.canSave && (
                            <Button
                                disabled={!ready || file.busy}
                                onClick={() => {
                                    action('save')
                                    file.save()
                                }}
                                aria-label={t('save')}
                                icon="download"
                                shape={file.canShare ? 'square' : 'default'}
                                variant={file.canShare ? 'secondary' : 'primary'}
                            >
                                {!file.canShare && t('save')}
                            </Button>
                        )}
                        {file.canShare && (
                            <Button
                                disabled={!ready || file.busy}
                                onClick={() => {
                                    action('share')
                                    file.share()
                                }}
                                icon="share"
                            >
                                {t('share')}
                            </Button>
                        )}
                    </>
                )}
            </div>
        </section>
    )
}
