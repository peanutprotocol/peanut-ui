import { generateMetadata } from '@/app/metadata'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { InformationRequestFlow } from '@/features/information-requests/components/InformationRequestFlow'

export const metadata = generateMetadata({
    title: 'More information | Peanut',
    description: 'Answer the questions our provider asks about your account',
    image: '/metadata-img.png',
})

export default function InformationRequestPage() {
    return (
        <PageContainer>
            <InformationRequestFlow />
        </PageContainer>
    )
}
