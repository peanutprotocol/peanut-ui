import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Icon } from '@/components/Global/Icons/Icon'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { Decal, Portrait } from './Artwork'
import { sticker, type Moment } from './story'
import styles from './wrapped.module.css'

const basics = ['frog', 'planet', 'flower', 'heart', 'donut', 'ghost', 'sun', 'egg', 'moon', 'apple']

export function StickerFlickScreen({
    avatar,
    moment,
    selected,
    change,
}: {
    avatar: string | null
    moment: Moment
    selected: string[]
    change: (selected: string[]) => void
}) {
    const t = useTranslations('wrapped')
    const { triggerHaptic } = useAppHaptic()
    const [offset, setOffset] = useState(0)
    const start = useRef<number | null>(null)
    const pool = basics.map((_, i) => `/avatars/basic/${basics[(offset + i) % basics.length]}.webp`)
    const options = Array.from(new Set([...(avatar ? [avatar] : []), ...pool]))
        .filter((src) => src !== sticker(moment))
        .slice(0, 4)
    function add(src: string) {
        if (selected.includes(src) || selected.length === 3) return
        triggerHaptic()
        change([...selected, src])
    }
    return (
        <>
            <h2>{t('flick')}</h2>
            <Portrait moment={moment} decals={selected} />
            <p>{t('place')}</p>
            <div className={styles.tray}>
                {options.map((src, i) => (
                    <button
                        key={src}
                        className="touch-none"
                        aria-label={t('stickerNumber', { number: i + 1 })}
                        aria-pressed={selected.includes(src)}
                        disabled={selected.length === 3 || selected.includes(src)}
                        onClick={() => add(src)}
                        onPointerDown={(e) => {
                            start.current = e.clientY
                            e.currentTarget.setPointerCapture(e.pointerId)
                        }}
                        onPointerCancel={() => {
                            start.current = null
                        }}
                        onPointerUp={(e) => {
                            if (start.current !== null && start.current - e.clientY > 22) add(src)
                            start.current = null
                        }}
                    >
                        <Decal src={src} />
                    </button>
                ))}
                <button onClick={() => setOffset((offset + 3) % basics.length)} aria-label={t('roll')}>
                    <Icon name="dice" size={24} />
                </button>
            </div>
            <Button
                variant="ghost"
                size="small"
                disabled={!selected.length}
                onClick={() => change(selected.slice(0, -1))}
            >
                {t('undo')}
            </Button>
        </>
    )
}
