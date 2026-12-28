import { BrazilPixTouristCalculatorView } from '@/components/Marketing/Tools/pages/BrazilPixTouristCalculatorView'
import { buildToolMetadata } from '@/lib/seo/tools'

export const dynamic = 'force-dynamic'

export const metadata = buildToolMetadata('brazil-pix-tourist-calculator', 'en')

export default function BrazilPixTouristCalculatorPage() {
    return <BrazilPixTouristCalculatorView locale="en" />
}
