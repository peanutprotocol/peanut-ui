import { useTranslations } from 'next-intl'
import { Icon } from '@/components/Global/Icons/Icon'
import { Decal } from './Artwork'
import { wishes, wishArt, type Wish } from './story'
import styles from './wrapped.module.css'

export function WishPicker({ choose }: { choose: (wish: Wish) => void }) {
    const t = useTranslations('wrapped')
    return (
        <>
            <h2>{t('wish')}</h2>
            <div className={styles.wishes}>
                {wishes.map((wish) => (
                    <button key={wish} onClick={() => choose(wish)}>
                        <Decal src={wishArt[wish]} />
                        <span>{t(wish)}</span>
                        <Icon name="chevron-right" size={20} />
                    </button>
                ))}
            </div>
            <p>{t('pickWish')}</p>
        </>
    )
}
