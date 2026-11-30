import { generateMetadata } from '@/app/metadata'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { VerificationView } from '@/components/Profile/views/ProfileDetails.view'

export const metadata = generateMetadata({
    title: 'Verification | Peanut',
    description: 'Where your ID check and payment methods stand, and what you shared with Peanut',
    image: '/metadata-img.png',
})

export default function SettingsVerificationPage() {
    return (
        <PageContainer>
            <VerificationView />
        </PageContainer>
    )
}
