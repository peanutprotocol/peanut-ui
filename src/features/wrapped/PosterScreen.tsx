import { useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { useWrappedExport } from './useWrappedExport'
import type { Moment } from './story'
import { Mark, Portrait, Stamps } from './Artwork'
import styles from './wrapped.module.css'

interface PreviewProps {
    countries: string[]
    moment: Moment | 'stamps'
    decals: string[]
    tone: string
    changeColor: () => void
    close: () => void
    action: (type: 'save' | 'share') => void
}

// Same allowlisted DOM for the preview and PNG. Keep the date range, personal totals, account and controls outside it.
export function PosterScreen({ moment, countries, decals, tone, changeColor, close, action }: PreviewProps) {
    const t = useTranslations('wrapped')
    const locale = useLocale()
    const ref = useRef<HTMLDivElement>(null)
    const file = useWrappedExport(ref, [moment, tone, locale, ...decals, ...countries].join('|'), t('year'))
    const ready = file.status === 'ready' || file.status === 'saved'
    return (
        <section className={styles.preview + ' ph-no-capture'} data-private data-sentry-mask aria-label={t('preview')}>
            <div className={styles.poster} ref={ref} data-tone={tone}>
                <Mark />
                {moment === 'stamps' ? (
                    <>
                        <h2>{t('stamps')}</h2>
                        <Stamps countries={countries} />
                        <p>{t('merchants')}</p>
                    </>
                ) : (
                    <>
                        <h2>{t(`title.${moment}`)}</h2>
                        <Portrait moment={moment} decals={decals} />
                        <p>{t(`line.${moment}`)}</p>
                    </>
                )}
            </div>
            <p role="status">
                {file.status === 'error'
                    ? t('exportError')
                    : file.status === 'saved'
                      ? t('saved')
                      : file.busy
                        ? t('preparing')
                        : !file.canSave && !file.canShare
                          ? t('screenshot')
                          : t('privacy')}
            </p>
            <div className={styles.actions}>
                <Button variant="secondary" onClick={close} aria-label={t('back')} icon="cancel" shape="square" />
                <Button variant="secondary" onClick={changeColor} aria-label={t('style')} icon="dice" shape="square" />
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
