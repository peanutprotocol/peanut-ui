import { generateMetadata } from '@/app/metadata'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PartnersScreen } from '@/features/partners/PartnersScreen'

export const metadata = generateMetadata({
    title: 'Who handles the money | Peanut',
    description:
        'Peanut is self-custodial software. Licensed partners process bank transfers, Pix, QR payments and the card.',
    image: '/metadata-img.png',
})

export default function PartnersPage() {
    return (
        <PageContainer>
            <PartnersScreen />
        </PageContainer>
    )
}
