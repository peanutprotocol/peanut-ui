import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { RESIDENCE_STICKERS, RESIDENCE_STICKER_DIR } from '@/components/Setup/components/residence-stickers.consts'
import { WORDMARK } from '@/assets/brand'
import { type Moment, sticker } from './story'
import styles from './wrapped.module.css'

export function Mark() {
    const t = useTranslations('wrapped')
    return (
        <div className={styles.mark}>
            <Image src={WORDMARK} alt="Peanut" width={86} height={26} loading="eager" unoptimized /> {t('entry')}
        </div>
    )
}

export function Decal({ src, className }: { src: string; className?: string }) {
    return (
        <Image
            alt=""
            width={450}
            height={450}
            src={src}
            data-sticker={src}
            unoptimized
            loading="eager"
            draggable={false}
            className={[styles.art, className].join(' ')}
        />
    )
}

export function Portrait({ moment, decals }: { moment: Moment; decals: string[] }) {
    return (
        <div className={styles.portrait}>
            <Decal src={sticker(moment)} className={styles.hero} />
            {decals.map((src, i) => (
                <Decal key={src} src={src} className={styles[`corner${i}`]} />
            ))}
        </div>
    )
}

export function Stamps({ countries }: { countries: string[] }) {
    return (
        <div className={styles.stamps} data-dense={countries.length > 6}>
            {countries.map((country) => {
                const file = RESIDENCE_STICKERS[country]?.[0]
                return (
                    <div key={country}>
                        {file && <Decal src={`${RESIDENCE_STICKER_DIR}/${file}`} />}
                        {country}
                    </div>
                )
            })}
        </div>
    )
}
