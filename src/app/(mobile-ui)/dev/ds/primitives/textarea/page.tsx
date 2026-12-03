'use client'

import { useState } from 'react'
import { Field } from '@/components/0_Bruddle/Field'
import { Textarea } from '@/components/0_Bruddle/Textarea'
import { Playground } from '../../_components/Playground'
import { PropsTable } from '../../_components/PropsTable'
import { DocHeader } from '../../_components/DocHeader'
import { DocSection } from '../../_components/DocSection'
import { SectionDivider } from '../../_components/SectionDivider'
import { DocPage } from '../../_components/DocPage'
import { CodeBlock } from '../../_components/CodeBlock'
import { ProductUsage } from '../../_components/ProductUsage'
import { WhenToUse } from '../../_components/WhenToUse'

export default function TextareaPage() {
    const [value, setValue] = useState('')

    return (
        <DocPage>
            <DocHeader
                title="Textarea"
                description="The multi-line text control: BaseInput's input recipe with a free height. It has no label, helper or error line; that chrome is Field."
                status="production"
            />

            <WhenToUse
                use={[
                    'A typed answer or a note that runs over one line',
                    'A hard character limit: pass maxLength, so the field holds it while the user types, and show the count in the Field helper',
                    'rows for the visible height; the box scrolls past it',
                ]}
                dontUse={[
                    'One line of text: use BaseInput',
                    'Label and error chrome around it: wrap it in Field',
                    'A text the user must not change: show it as text, not as a disabled field',
                ]}
            />

            <Playground
                name="Textarea"
                importPath={`import { Textarea } from '@/components/0_Bruddle/Textarea'`}
                defaults={{ placeholder: 'Your answer' }}
                controls={[
                    { type: 'text', prop: 'placeholder', label: 'placeholder', placeholder: 'Placeholder text' },
                    { type: 'boolean', prop: 'disabled', label: 'disabled' },
                ]}
                render={(props) => (
                    <Textarea
                        {...props}
                        aria-label="Answer"
                        className="w-full max-w-xs"
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                    />
                )}
                codeTemplate={(props) => {
                    const parts = ['<Textarea']
                    if (props.placeholder) parts.push(`placeholder="${props.placeholder}"`)
                    if (props.disabled) parts.push('disabled')
                    parts.push('/>')
                    return parts.join(' ')
                }}
            />

            <SectionDivider />

            <PropsTable
                rows={[
                    { name: 'rows', type: 'number', default: '6', description: 'Visible lines before the box scrolls' },
                    {
                        name: 'maxLength',
                        type: 'number',
                        default: '(none)',
                        description: 'A hard limit the field holds while the user types and pastes',
                    },
                    { name: 'className', type: 'string', default: '(none)' },
                ]}
            />

            <DocSection title="In a Field, with a counter and an error">
                <DocSection.Content>
                    <Field htmlFor="ds-textarea-counter" helper="12 / 3,000">
                        <Textarea id="ds-textarea-counter" defaultValue="From my salary" maxLength={3000} />
                    </Field>
                    <Field htmlFor="ds-textarea-error" error="Type an answer.">
                        <Textarea id="ds-textarea-error" rows={3} aria-invalid />
                    </Field>
                </DocSection.Content>
                <DocSection.Code>
                    <CodeBlock label="Import" code={`import { Textarea } from '@/components/0_Bruddle/Textarea'`} />
                    <CodeBlock
                        label="With a limit and its count"
                        code={`<Field htmlFor={id} helper={\`\${value.length} / 3,000\`}>
  <Textarea id={id} value={value} maxLength={3000} onChange={(e) => setValue(e.target.value)} />
</Field>`}
                    />
                </DocSection.Code>
            </DocSection>

            <ProductUsage>
                <ProductUsage.Example
                    title="A provider's request for more information: the typed answer"
                    path="src/features/information-requests/components/AnswerTextField.tsx"
                    description="Held at 3,000 characters while the user types; the Field helper shows the count."
                    code={`<Textarea
  id={id}
  value={value}
  maxLength={ANSWER_TEXT_MAX}
  placeholder={t('answerPlaceholder')}
  onChange={(event) => onChange(event.target.value)}
/>`}
                >
                    <Field htmlFor="ds-textarea-usage" helper="34 / 3,000">
                        <Textarea id="ds-textarea-usage" defaultValue="From my salary as a nurse." maxLength={3000} />
                    </Field>
                </ProductUsage.Example>
            </ProductUsage>
        </DocPage>
    )
}
