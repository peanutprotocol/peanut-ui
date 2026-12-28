import { FreelancerSalaryCalculatorView } from '@/components/Marketing/Tools/pages/FreelancerSalaryCalculatorView'
import { buildToolMetadata } from '@/lib/seo/tools'

// Keep request-rendered so nuqs query-state renders full calculator HTML on SSR
// and preserves the 30-min FX freshness window; /fx/rate keeps its own 300s Data Cache.
export const dynamic = 'force-dynamic'

export const metadata = buildToolMetadata('freelancer-usd-salary-calculator', 'en')

export default function FreelancerUsdSalaryCalculatorPage() {
    return <FreelancerSalaryCalculatorView locale="en" />
}
