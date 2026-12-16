'use client'

import Image from 'next/image'
import { BulletList } from '@/components/0_Bruddle/BulletList'
import { CodeBlock } from '../../_components/CodeBlock'
import { DesignNote } from '../../_components/DesignNote'
import { DocHeader } from '../../_components/DocHeader'
import { DocPage } from '../../_components/DocPage'
import { DocSection } from '../../_components/DocSection'
import { SectionDivider } from '../../_components/SectionDivider'
import { WhenToUse } from '../../_components/WhenToUse'
import { EMAIL_CODE, EMAIL_TYPES } from './emails-data'

export default function EmailsPage() {
    return (
        <DocPage>
            <DocHeader
                title="Emails"
                description="One layout for every email. The header art says what happened, so pick the type first and write the text second."
                status="production"
            />

            <DesignNote type="info">
                The code is in peanut-api-ts: src/notifications/templates (theme.ts, layout/EmailLayout.tsx). The full
                rules are in design.md, section Emails.
            </DesignNote>

            <WhenToUse
                use={[
                    'EmailLayout for every email, automatic or campaign.',
                    'The first of the 8 types below that fits. It sets the header art.',
                    'One main button that opens the exact screen the email is about.',
                ]}
                dontUse={[
                    'An email with no header art.',
                    'The same amount twice: in the title and again in the text or a box.',
                    'New art for one email. → pick the closest type; a new type needs a design decision first.',
                    'A colour or button made for one email. → theme.ts holds the tokens.',
                ]}
            />

            <DocSection
                title="The order"
                description="Every email stacks the same parts. Leave a part out, never move it."
            >
                <DocSection.Content>
                    <BulletList
                        items={[
                            'Header: the art on a yellow or pink band.',
                            'Title: what happened, in a few words.',
                            'BigFact: the amount, large, when money is the point. It shows once.',
                            'StepTracker: only while money is on its way.',
                            'P: one or two short paragraphs.',
                            'DetailRow: bank, shop, reason, date.',
                            'Note with a tone: a tinted box for a safety or money warning.',
                            'One pink button. A second, white button only when there is a real second choice.',
                            'Note: small print. The layout puts it under the button.',
                        ]}
                    />
                </DocSection.Content>
                <DocSection.Code>
                    <CodeBlock label="tsx" code={EMAIL_CODE} />
                </DocSection.Code>
            </DocSection>

            <SectionDivider />

            {EMAIL_TYPES.map((type) => (
                <DocSection key={type.id} title={type.title} description={type.rule}>
                    <BulletList
                        items={[
                            `Art: ${type.art}.`,
                            `Band: ${type.band.toLowerCase()}.`,
                            `Used for: ${type.examples}.`,
                        ]}
                    />
                    <CodeBlock code={type.header} />
                    <div className="grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
                        {(['light', 'dark'] as const).map((mode) => (
                            <Image
                                key={mode}
                                src={`/dev/emails/${type.id}-${mode}.webp`}
                                alt={`${type.title} email, ${mode} mode`}
                                width={375}
                                height={type.height}
                                className="h-auto w-full rounded-sm border border-border-disabled"
                            />
                        ))}
                    </div>
                </DocSection>
            ))}

            <SectionDivider />

            <DocSection title="Dark mode" description="It comes with the layout. Three things keep it working.">
                <BulletList
                    items={[
                        'Apple Mail and Outlook.com read our dark colours. Gmail ignores them and repaints the email itself.',
                        'The band and the button are gradients, because Gmail does not repaint pink or yellow gradients. Do not turn them into plain colours.',
                        'Test a layout change in Gmail on an iPhone and on an Android phone. They repaint in different ways.',
                    ]}
                />
            </DocSection>
        </DocPage>
    )
}
