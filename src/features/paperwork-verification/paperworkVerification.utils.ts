import type { SumsubKycStatus } from '@/app/actions/types/sumsub.types'
import type { KycDocumentPlan } from '@/app/actions/types/kyc-workflow.types'
import type {
    PaperworkVerificationAnswers,
    PaperworkVerificationFeature,
    PaperworkVerificationField,
    PaperworkVerificationFieldKind,
    PaperworkVerificationQuestions,
    PaperworkVerificationStep,
    PaperworkVerificationStepId,
    PaperworkVerificationTaxFormat,
} from '@/app/actions/types/kyc-paperwork-verification.types'
import { callingCodeFor, isE164 } from './callingCodes'
import { draftKeeps } from './answerDraft'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'
import { idCheckLeftPartWay } from '@/features/kyc-features/reportFields'
import type { IdentityVerification } from '@/types/capabilities'

/** Accounts with its residence drawer open: where a verified user's move and its new check happen. */
/** ID document types → their names under `kyc.documents`. */
export const DOCUMENT_KEYS = {
    PASSPORT: 'passport',
    ID_CARD: 'idCard',
    DRIVERS: 'drivers',
    RESIDENCE_PERMIT: 'residencePermit',
    TEMPORARY_PROTECTION: 'temporaryProtection',
} as const

export const RESIDENCE_CHANGE_HREF = `${VERIFICATION_HREF}?open=residence`
export const PAYMENT_METHODS_HREF = VERIFICATION_HREF

/** The server's next step when it names one, else the first one still open. */
export function resumeStep(questions: PaperworkVerificationQuestions): PaperworkVerificationStepId | null {
    if (questions.firstUnanswered && questions.steps.some((s) => s.id === questions.firstUnanswered))
        return questions.firstUnanswered
    return questions.steps.find((s) => !s.answered)?.id ?? null
}

/** Asked together, the phone shares the address screen; asked later on its own, it keeps its own screen. */
export function phoneJoinsAddress(questions: PaperworkVerificationQuestions): boolean {
    const address = questions.steps.find((s) => s.id === 'address')
    const phone = questions.steps.find((s) => s.id === 'phone')
    return !!address && !!phone && address.answered === phone.answered
}

/** A birth step that asks only the nationality serves the ID picker, not a provider, so it says so. */
export const whyKeyOf = (step: { id: PaperworkVerificationStepId; features: string[] }) =>
    step.id === 'birth' && step.features.every((f) => f === 'base') ? ('nationality' as const) : step.id

/** The nationality the questions asked, saved or not; null when they did not ask. */
export const nationalityOf = (questions: PaperworkVerificationQuestions): string | null =>
    questions.steps.flatMap((s) => s.fields).find((f) => f.key === 'nationality')?.value ?? null

// Fields answered from a picker. They read as one sentence, so several steps of them share a screen.
const PICKER_KINDS = new Set<PaperworkVerificationFieldKind>(['choice', 'occupation', 'country', 'place'])
const PREVIOUS_PICKER_GROUP_LIMIT = 6

/**
 * The question forms, named by their first step. Pagination is visual, so a
 * server step can span pages while keeping one complete answer payload. Keep
 * a typed or declaration form ahead of any picker group that followed it before pagination.
 */
export function composeScreens(
    questions: PaperworkVerificationQuestions,
    phoneJoined: boolean
): PaperworkVerificationStepId[][] {
    const screens: PaperworkVerificationStepId[][] = []
    let pickers: { ids: PaperworkVerificationStepId[]; count: number } | undefined
    for (const step of questions.steps) {
        if (phoneJoined && step.id === 'phone') continue
        const pickerOnly =
            step.fields.length > 0 && step.fields.every((f) => f.key !== 'state' && PICKER_KINDS.has(f.kind))
        if (!pickerOnly) {
            screens.push(phoneJoined && step.id === 'address' ? ['address', 'phone'] : [step.id])
            continue
        }
        if (
            !pickers ||
            (screens.at(-1) !== pickers.ids && pickers.count + step.fields.length > PREVIOUS_PICKER_GROUP_LIMIT)
        ) {
            pickers = { ids: [], count: 0 }
            screens.push(pickers.ids)
        }
        pickers.ids.push(step.id)
        pickers.count += step.fields.length
    }
    return screens
}

const isDropdown = (field: PaperworkVerificationField) =>
    !field.locked && (field.kind === 'select' || PICKER_KINDS.has(field.kind))

/** Group dropdowns in threes, allowing four up front to avoid a single leftover. */
export function questionPages(
    fields: PaperworkVerificationField[],
    values?: PaperworkVerificationAnswers
): PaperworkVerificationField[][] {
    const status = values?.employmentStatus ?? fields.find((field) => field.key === 'employmentStatus')?.value
    const hideOccupation = jobModeOf(fields, status ?? undefined) === 'none'
    const visible = hideOccupation ? fields.filter((field) => field.key !== 'occupation') : fields
    const count = visible.filter(isDropdown).length
    if (count <= 4) return [visible]

    const pages: PaperworkVerificationField[][] = [[]]
    let remaining = count % 3 === 1 ? 4 : 3
    for (const field of visible) {
        if (isDropdown(field)) {
            if (remaining === 0) {
                pages.push([])
                remaining = 3
            }
            remaining -= 1
        }
        pages[pages.length - 1].push(field)
    }
    return pages
}

/** The screen a step is asked on. */
export const screenOfStep = <S extends string>(
    screens: PaperworkVerificationStepId[][],
    step: S
): S | PaperworkVerificationStepId => screens.find((ids) => (ids as string[]).includes(step))?.[0] ?? step

/**
 * "Step n of m": sign-up counts as the done first step and the ID check as the
 * last, so the first question already shows progress made.
 */
export function stepProgress(
    screens: PaperworkVerificationStepId[],
    step: PaperworkVerificationStepId,
    pageCounts = screens.map(() => 1)
) {
    const group = Math.max(screens.indexOf(step), 0)
    return {
        current: pageCounts.slice(0, group).reduce((total, count) => total + count, 2),
        total: pageCounts.reduce((total, count) => total + count, 2),
    }
}

/** The server's saved values; an empty phone starts with the residence's calling code, an unset toggle reads no. */
// The job-list entry a work status that is not a job stands for; there is no homemaker job.
const JOB_FROM_EMPLOYMENT_STATUS: Readonly<Record<string, string>> = {
    student: 'student',
    retired: 'retired',
    unemployed: 'unemployed',
    homemaker: 'unemployed',
}
/** Job-list entries that are a status, not a job. */
export const STATUS_JOBS: ReadonlySet<string> = new Set(Object.values(JOB_FROM_EMPLOYMENT_STATUS))

type WorkFields = Pick<PaperworkVerificationField, 'key' | 'everyStatus'>[]

/**
 * How the form asks the job, by work status (Slava, 2026-10-27): 'current' for
 * someone working or when no status is asked; 'last' for the retired, someone
 * not working or a homemaker; 'future' for a student. Those two only when Bridge
 * asks a job of every status; otherwise the status answers it ('none').
 */
export type JobMode = 'current' | 'last' | 'future' | 'none'
export function jobModeOf(fields: WorkFields, status: string | undefined): JobMode {
    const job = fields.find((f) => f.key === 'occupation')
    if (!job || !status || !fields.some((f) => f.key === 'employmentStatus') || !JOB_FROM_EMPLOYMENT_STATUS[status])
        return 'current'
    if (!job.everyStatus) return 'none'
    return status === 'student' ? 'future' : 'last'
}

/** The answer "no job to name" in each way of asking: a job-list entry Bridge files as not working. */
export const NO_JOB: Readonly<Partial<Record<JobMode, string>>> = { last: 'unemployed', future: 'student' }

/** The job a work status answers, when the form asks both and Bridge does not need a job of it. */
export const jobFromEmploymentStatus = (fields: WorkFields, status: string | undefined): string | null =>
    jobModeOf(fields, status) === 'none' ? JOB_FROM_EMPLOYMENT_STATUS[status!] : null

/** A job held for one way of asking, as the next way reads it: a status entry is no job anywhere. */
const jobFor = (mode: JobMode, job: string | undefined) =>
    job && STATUS_JOBS.has(job) ? (NO_JOB[mode] ?? '') : (job ?? '')

/** A changed work status updates the job it answers, and reads a "no job" answer the new way. */
export function withEmploymentStatus(
    fields: WorkFields,
    values: PaperworkVerificationAnswers,
    status: string
): PaperworkVerificationAnswers {
    const next: PaperworkVerificationAnswers = { ...values, employmentStatus: status }
    if (!fields.some((f) => f.key === 'occupation') || !fields.some((f) => f.key === 'employmentStatus')) return next
    const job = jobFromEmploymentStatus(fields, status)
    next.occupation = job ?? jobFor(jobModeOf(fields, status), values.occupation)
    return next
}

export const initialValues = (
    fields: PaperworkVerificationField[],
    residence: string | null = null
): PaperworkVerificationAnswers => {
    const values: PaperworkVerificationAnswers = Object.fromEntries(
        fields.map((f) => {
            if (f.value) return [f.key, f.value]
            if (f.kind === 'toggle') return [f.key, 'no']
            const code = f.kind === 'phone' ? callingCodeFor(residence) : null
            return [f.key, code ? `+${code} ` : '']
        })
    )
    const job = jobFromEmploymentStatus(fields, values.employmentStatus)
    if (job) return values.occupation ? values : { ...values, occupation: job }
    // Bridge files "no job" under one code, read back as any status entry: show it as this screen's own.
    const mode = jobModeOf(fields, values.employmentStatus)
    return NO_JOB[mode] && values.occupation ? { ...values, occupation: jobFor(mode, values.occupation) } : values
}

/**
 * A saved value the server shows masked (the tax number as `•••• 1234`), not typed over. The
 * value check stands in for an API that drops the `masked` flag: a masked value must never be sent.
 */
export const maskedUntouched = (field: PaperworkVerificationField, values: PaperworkVerificationAnswers) =>
    !!field.value &&
    (field.masked === true || (field.kind === 'taxId' && field.value.startsWith('•'))) &&
    (values[field.key] ?? field.value) === field.value

/** What a step sends: trimmed, locked fields as given, empty optional and untouched masked fields left out. */
export function stepPayload(
    fields: PaperworkVerificationField[],
    values: PaperworkVerificationAnswers
): PaperworkVerificationAnswers {
    const out: PaperworkVerificationAnswers = {}
    for (const field of fields) {
        if (maskedUntouched(field, values)) continue
        const raw = field.locked ? (field.value ?? '') : (values[field.key] ?? '')
        const value = field.kind === 'phone' ? raw.replace(/[\s()-]/g, '') : raw.trim()
        if (value) out[field.key] = value
    }
    return out
}

/** An answered step still holding the values it was saved with. */
export const stepUnchanged = (step: PaperworkVerificationStep, values: PaperworkVerificationAnswers) =>
    step.answered &&
    step.fields.every(
        (f) => (stepPayload([f], values)[f.key] ?? '') === (stepPayload([f], { [f.key]: f.value ?? '' })[f.key] ?? '')
    )

/**
 * Whether leaving a question screen loses none of its answers, so "Exit for now?" may say the progress is saved:
 * no save of it was refused or failed and not sent again, and it holds no typed answer the session draft never
 * keeps (the tax number). Typed means it differs from the saved value; the saved number, shown masked, and an
 * emptied field are not typed.
 */
export const leavingKeepsAnswers = (
    fields: PaperworkVerificationField[],
    values: PaperworkVerificationAnswers,
    refused: boolean
) =>
    !refused &&
    fields.every((field) => {
        if (draftKeeps(field.key)) return true
        const typed = stepPayload([field], values)[field.key]
        return !typed || typed === stepPayload([field], { [field.key]: field.value ?? '' })[field.key]
    })

/** The bank address minimum applies to the composed line, not either input alone. */
export function addressLineTooShort(
    fields: PaperworkVerificationField[],
    values: PaperworkVerificationAnswers
): boolean {
    const street = fields.find((field) => field.key === 'street')
    const minimum = street?.minAddressLineLength
    if (!street || typeof minimum !== 'number' || !Number.isInteger(minimum) || minimum <= 0) return false
    const number = fields.find((field) => field.key === 'buildingNumber')
    const value = (field: PaperworkVerificationField | undefined) =>
        field ? (field.locked ? (field.value ?? '') : (values[field.key] ?? '')).trim() : ''
    return [value(number), value(street)].filter(Boolean).join(' ').length < minimum
}

/** Continue waits for every required answer and none the screen refuses; the server still checks each one. */
export const stepComplete = (
    fields: PaperworkVerificationField[],
    values: PaperworkVerificationAnswers,
    refused: ReadonlySet<string> = new Set()
) =>
    !addressLineTooShort(fields, values) &&
    fields.every((f) => {
        const value = values[f.key]?.trim() ?? ''
        if (refused.has(f.key)) return false
        if (f.key === 'state' && (f.kind === 'select' || f.kind === 'choice') && (f.required || value))
            return !!f.options?.includes(value)
        if (f.kind === 'phone' && value && !isE164(value)) return false
        if (f.kind === 'taxId' && looksLikeItin(f.format, value)) return false
        return !f.required || f.locked || !!value
    })

const ERROR_KEYS: Record<string, string> = {
    required: 'required',
    invalid_option: 'invalidOption',
    invalid_tax_id: 'invalidTaxId',
    itin_not_accepted: 'itinNotAccepted',
    invalid_phone: 'invalidPhone',
    invalid_country: 'invalidCountry',
    too_long: 'tooLong',
    too_short: 'tooShort',
    street_number_missing: 'streetNumberMissing',
    po_box_not_accepted: 'poBoxNotAccepted',
    invalid_text: 'invalidText',
    invalid_date: 'invalidDate',
    invalid_postal_code: 'invalidPostalCode',
    us_citizen_not_supported: 'usCitizenNotSupported',
}

/** A server error code → its `kyc.paperworkVerification.errors.*` key; an unknown code reads as a generic check-this-answer line. */
export const fieldErrorKey = (code: string) => ERROR_KEYS[code] ?? 'invalid'

const TAX_GROUPS: Partial<Record<NonNullable<PaperworkVerificationTaxFormat>, { groups: number[]; seps: string[] }>> = {
    ssn: { groups: [3, 2, 4], seps: ['-', '-'] },
    cuit: { groups: [2, 8, 1], seps: ['-', '-'] },
    cpf: { groups: [3, 3, 3, 2], seps: ['.', '.', '-'] },
}

/** Formats a tax number as it is typed, for the formats with a fixed digit pattern. */
export function formatTaxId(format: PaperworkVerificationTaxFormat | undefined, value: string): string {
    const spec = format ? TAX_GROUPS[format] : undefined
    if (!spec) return value
    const digits = value.replace(/\D/g, '').slice(
        0,
        spec.groups.reduce((a, b) => a + b, 0)
    )
    if (format === 'cuit' && digits.length <= 8) return digits
    let out = ''
    let at = 0
    spec.groups.forEach((size, i) => {
        const part = digits.slice(at, at + size)
        if (!part) return
        out += (i > 0 ? spec.seps[i - 1] : '') + part
        at += size
    })
    return out
}

/** ITINs start with 9. Caught as it is typed; the server refuses it either way. */
export const looksLikeItin = (format: PaperworkVerificationTaxFormat | undefined, value: string) =>
    format === 'ssn' && /^9\d{8}$/.test(value.replace(/\D/g, ''))

/** `bridge-terms`: Bridge's terms before the ID document, when bank is in the plan (TASK-25694). */
export type VerifyPhase = 'bridge-terms' | 'id' | 'review' | 'verified' | 'address-proof'
export const BRIDGE_TERMS_STEP = 'bridge-terms' satisfies VerifyPhase
export type VerifyStep = PaperworkVerificationStepId | VerifyPhase

// REVERIFYING is an approved user's selfie re-check; the API counts it as approved.
export const APPROVED_STATUSES = new Set<string>(['APPROVED', 'REVERIFYING'])
export const IN_REVIEW_STATUSES = new Set<string>(['PENDING', 'IN_REVIEW'])
export const FAILED_STATUSES = new Set<string>(['ACTION_REQUIRED', 'REJECTED', 'FAILED'])
// FAILED is our check erroring with nothing decided; only REJECTED is final.
export const RETRYABLE_STATUSES = new Set<string>(['ACTION_REQUIRED', 'FAILED'])

/** A question still open after approval is that feature's add-later question: the feature to ask it for, if any. */
export function featureOpenAfterApproval(
    questions: PaperworkVerificationQuestions,
    status: SumsubKycStatus | undefined
): PaperworkVerificationFeature | null {
    if (!status || !APPROVED_STATUSES.has(status)) return null
    for (const step of questions.steps) {
        const feature = step.answered ? undefined : step.features.find((f) => f !== 'base')
        if (feature) return feature
    }
    return null
}

/**
 * Whether the check failed its review. ACTION_REQUIRED with nothing submitted (support reset the ID document
 * step, TASK-25678: the profile's `notSubmitted`) is no review result: the check waits for its upload, so it
 * asks again. A Sumsub RETRY never sets `notSubmitted`, so a real rejection stays failed.
 */
export function reviewFailed(status: SumsubKycStatus | undefined, identity: IdentityVerification | undefined): boolean {
    if (!status || !FAILED_STATUSES.has(status)) return false
    return status !== 'ACTION_REQUIRED' || !idCheckLeftPartWay(identity)
}

/** Where a visit starts: approval and review win over the questions, the first open question over the ID picker. */
export function entryStep(
    {
        questions,
        plan,
        status,
        identity,
    }: {
        questions: PaperworkVerificationQuestions
        plan: KycDocumentPlan | null
        status: SumsubKycStatus | undefined
        identity?: IdentityVerification
    },
    submitted = false
): VerifyStep {
    if (status && APPROVED_STATUSES.has(status))
        return plan?.proofOfAddress === 'suggested' ? 'address-proof' : 'verified'
    if (submitted || (status && IN_REVIEW_STATUSES.has(status)) || reviewFailed(status, identity)) return 'review'
    return resumeStep(questions) ?? 'id'
}

/** The questions as GET would return them after a save, so Back shows what was saved. */
export function markSaved(
    questions: PaperworkVerificationQuestions,
    step: PaperworkVerificationStepId,
    values: PaperworkVerificationAnswers
): PaperworkVerificationQuestions {
    return {
        ...questions,
        steps: questions.steps.map((s) =>
            s.id === step
                ? {
                      ...s,
                      answered: true,
                      fields: s.fields.map((f) => (f.locked ? f : { ...f, value: values[f.key] ?? f.value })),
                  }
                : s
        ),
    }
}
