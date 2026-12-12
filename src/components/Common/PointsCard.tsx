import { useTranslations } from 'next-intl'
import { useReturnTo } from '@/hooks/useSafeBack'
import Card from '../Global/Card'
import { Icon } from '../Global/Icons/Icon'
import InvitesIcon from '../Home/InvitesIcon'

const PointsCard = ({ points, pointsDivRef }: { points: number; pointsDivRef: React.RefObject<HTMLDivElement> }) => {
    const t = useTranslations('global')
    // points live on Badges & points, where the receipt's points row goes too. The card sits on a finished
    // flow's success screen: leave it the way Done does (rewind or replace, never push), so back cannot reopen the flow
    const openBadges = useReturnTo('/badges')
    return (
        <Card
            ref={pointsDivRef}
            onClick={openBadges}
            // the ListItem press state; p-3 around the 20px icon row keeps the card above 44px
            className="flex cursor-pointer flex-row items-center justify-center gap-3 p-3 transition-colors duration-instant focus-visible:outline-[3px] focus-visible:outline-action-focus active:bg-background-disabled"
        >
            <InvitesIcon />
            <p className="text-body-s text-black">{t('pointsCard.earned', { count: points })}</p>
            <Icon name="chevron-right" size={20} className="text-foreground-primary" />
        </Card>
    )
}

export default PointsCard
