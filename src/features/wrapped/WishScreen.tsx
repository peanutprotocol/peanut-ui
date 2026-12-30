import { useTranslations } from 'next-intl'
import Image from 'next/image'
import STAR from '@/assets/icons/starStraight.svg'
import { Decal } from './Artwork'
import { wishArt, type WishDesign } from './story'
import styles from './wrapped.module.css'

// The story and its shared PNG use exactly the same stickers and wish.
export function WishScreen({ wish, face, souvenir }: WishDesign) {
    const t = useTranslations('wrapped')
    return (
        <>
            <h2 className="-rotate-6">{t('hello')}</h2>
            <div className={styles.portrait}>
                <Image src={STAR} alt="" className={styles.spark} loading="eager" unoptimized />
                <Image src={STAR} alt="" className={styles.spark} loading="eager" unoptimized />
                <Decal src={wish ? wishArt[wish] : souvenir} className={styles.hero} />
                <Decal src={face} className={styles.wishFace} />
                {wish && souvenir !== wishArt[wish] && <Decal src={souvenir} className={styles.souvenir} />}
            </div>
            <p className={styles.wishLine}>{t(wish ? `${wish}Line` : 'helloLine')}</p>
        </>
    )
}
