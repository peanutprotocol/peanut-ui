import { ArgentinaTouristCalculatorView } from '@/components/Marketing/Tools/pages/ArgentinaTouristCalculatorView'
import { buildToolMetadata } from '@/lib/seo/tools'

export const dynamic = 'force-dynamic'

export const metadata = buildToolMetadata('argentina-tourist-payment-calculator', 'en')

export default function ArgentinaTouristCalculatorPage() {
    return <ArgentinaTouristCalculatorView locale="en" />
}
