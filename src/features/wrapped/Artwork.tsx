import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { WORDMARK } from '@/assets/brand'
import { type Moment, countryArt, sticker } from './story'
import type { GiftSpot } from './giftJump'
import styles from './wrapped.module.css'

export function Mark() {
    const t = useTranslations('wrapped')
    return (
        <div className={styles.mark}>
            <Image src={WORDMARK} alt="Peanut" width={86} height={26} loading="eager" unoptimized /> {t('entry')}
        </div>
    )
}

export function Decal({ src, className, spot }: { src: string; className?: string; spot?: GiftSpot }) {
    return (
        <Image
            alt=""
            width={450}
            height={450}
            src={src}
            data-sticker={src}
            data-wrapped-gift={spot}
            unoptimized
            loading="eager"
            draggable={false}
            className={[styles.art, className].join(' ')}
        />
    )
}

export function Portrait({ moment }: { moment: Moment }) {
    return (
        <div className={styles.portrait}>
            <Decal src={sticker(moment)} className={styles.hero} />
        </div>
    )
}

export function Stamps({ countries }: { countries: string[] }) {
    return (
        <div
            className={styles.stamps}
            data-dense={countries.length > 6}
            data-rows={countries.length <= 4 ? Math.ceil(countries.length / 2) : undefined}
        >
            {countries.map((country) => {
                const file = countryArt(country)
                return (
                    <div key={country}>
                        {file && <Decal src={file} />}
                        {country}
                    </div>
                )
            })}
        </div>
    )
}
