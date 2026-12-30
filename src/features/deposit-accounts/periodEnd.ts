/**
 * The day a paid period ends that starts at `from`, as the API counts it (`paidUntilFrom` in peanut-api-ts): so many
 * months later, never past the last day of that month, at the next midnight UTC.
 */
export function periodEnd(from: Date, months: number): string {
    const lastDay = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months + 1, 0)).getUTCDate()
    const end = new Date(from)
    end.setUTCDate(1)
    end.setUTCMonth(end.getUTCMonth() + months)
    end.setUTCDate(Math.min(from.getUTCDate(), lastDay))
    const day = 24 * 60 * 60 * 1000
    return new Date(Math.ceil(end.getTime() / day) * day).toISOString()
}
