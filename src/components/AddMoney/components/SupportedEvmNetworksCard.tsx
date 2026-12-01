import EvmChainChips from './EvmChainChips'
import Card from '@/components/Global/Card'
import { useTranslations } from 'next-intl'

/** The EVM chains one EVM deposit address works on, with each chain's token limits. */
const SupportedEvmNetworksCard = () => {
    const t = useTranslations('addMoney.crypto')
    return (
        <Card className="flex flex-col gap-2 p-4">
            <h3 className="text-label-l text-foreground-primary">{t('supportedEvmNetworks')}</h3>
            <div className="flex flex-wrap gap-2">
                <EvmChainChips />
            </div>
        </Card>
    )
}

export default SupportedEvmNetworksCard
