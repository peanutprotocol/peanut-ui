import { DataRow } from '@/components/0_Bruddle/DataRow'
import Card from '@/components/Global/Card'

/** What an account costs, or what its pause did: one fact a row, as on the withdrawal review. */
export function TermRows({ rows }: { rows: (readonly [label: string, value: string])[] }) {
    return (
        <Card position="solo" className="divide-y divide-dashed divide-border-default px-4 py-0">
            {rows.map(([label, value]) => (
                <DataRow key={label} label={label} value={value} wrapLabel wrapValue />
            ))}
        </Card>
    )
}
