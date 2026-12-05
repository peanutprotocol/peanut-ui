import { generateMetadata } from '@/app/metadata'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { Badges } from '@/components/Badges'

export const metadata = generateMetadata({
    title: 'Badges & points | Peanut',
    description: 'See your tier, points and badges.',
})

export default function BadgesPage() {
    return (
        <PageContainer>
            <Badges />
        </PageContainer>
    )
}
