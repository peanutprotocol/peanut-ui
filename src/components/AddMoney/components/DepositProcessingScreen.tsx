import ProcessingScreen from '@/components/Global/ProcessingScreen'
import { useTranslations } from 'next-intl'

/** A crypto deposit or payment was detected and is settling. */
const DepositProcessingScreen = ({ title, description }: { title?: string; description?: string }) => {
    const t = useTranslations('addMoney')
    return (
        <ProcessingScreen
            title={title ?? t('processingDepositTitle')}
            description={description ?? t('processingDepositBody')}
        />
    )
}

export default DepositProcessingScreen
