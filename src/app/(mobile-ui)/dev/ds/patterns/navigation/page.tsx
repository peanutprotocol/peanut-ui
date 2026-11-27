'use client'

import { useState } from 'react'
import { Button } from '@/components/0_Bruddle/Button'
import NavHeader from '@/components/Global/NavHeader'
import { PropsTable } from '../../_components/PropsTable'
import { DesignNote } from '../../_components/DesignNote'
import { DocHeader } from '../../_components/DocHeader'
import { DocSection } from '../../_components/DocSection'
import { WhenToUse } from '../../_components/WhenToUse'
import { SectionDivider } from '../../_components/SectionDivider'
import { DocPage } from '../../_components/DocPage'
import { CodeBlock } from '../../_components/CodeBlock'
import { ProductUsage } from '../../_components/ProductUsage'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'

export default function NavigationPage() {
    const [flowStep, setFlowStep] = useState(1)

    return (
        <DocPage>
            <DocHeader
                title="Navigation"
                description="NavHeader for page-level navigation — back button, optional title, optional trailing element (board navigation.top.*)."
                status="production"
            />

            <WhenToUse
                use={[
                    'A page under a section: NavHeader with a title. Back links to /home by default — pass href for a different parent.',
                    'A step inside a flow: NavHeader onPrev sets the previous step.',
                    'An entry that may be a deep link: useSafeBack(fallbackUrl), because the history can be empty.',
                    'A terminal screen (success, error): useSafeBack(fallbackUrl, { replace: true }) so back cannot pop into a finished flow.',
                    'One title for a whole flow — the step changes, the title does not.',
                ]}
                dontUse={[
                    'A hand-rolled header on the first step of a flow. → use NavHeader with hideBackBtn.',
                    'A long page title — it truncates past about 18 characters at 375px. Shorten the copy first.',
                    'Driving the bottom-nav pill from a drawer or modal flag — the active pill tracks the route only.',
                ]}
            />

            {/* NavHeader */}
            <DocSection title="NavHeader">
                <DocSection.Content>
                    <p className="text-body-s text-foreground-secondary">
                        Top navigation bar with back button (link or callback), centered title, and optional logout
                        button. Uses authContext for logout.
                    </p>

                    <DesignNote type="warning">
                        NavHeader uses useAuth() internally for the logout button. It cannot be rendered in isolation
                        outside of the auth provider. Showing code examples only.
                    </DesignNote>

                    <PropsTable
                        rows={[
                            { name: 'title', type: 'string', default: '(none)', description: 'Centered title text' },
                            {
                                name: 'href',
                                type: 'string',
                                default: "'/home'",
                                description: 'Link destination when no onPrev',
                            },
                            {
                                name: 'onPrev',
                                type: '() => void',
                                default: '(none)',
                                description: 'Callback replaces Link with Button',
                            },
                            {
                                name: 'icon',
                                type: 'IconName',
                                default: "'chevron-up'",
                                description: 'Back button icon (rotated -90deg)',
                            },
                            {
                                name: 'hideLabel',
                                type: 'boolean',
                                default: 'false',
                                description: 'Hides the title text',
                            },
                            {
                                name: 'titleClassName',
                                type: 'string',
                                default: "''",
                                description: 'Override title styles',
                            },
                        ]}
                    />
                </DocSection.Content>
                <DocSection.Code>
                    <CodeBlock label="Import" code={`import NavHeader from '@/components/Global/NavHeader'`} />

                    <CodeBlock label="Link-based (default)" code={`<NavHeader title="Settings" href="/home" />`} />

                    <CodeBlock
                        label="Callback-based"
                        code={`<NavHeader title="Edit Profile" onPrev={() => router.back()} />`}
                    />
                </DocSection.Code>
            </DocSection>

            {/* Flow usage (hideLabel + rightElement) */}
            <DocSection title="Flow Usage (hideLabel + rightElement)">
                <DocSection.Content>
                    <p className="text-body-s text-foreground-secondary">
                        Minimal header for multi-step flows. Back button on the left, optional element on the right. No
                        title -- the screen content below provides context.
                    </p>

                    {/* Live demo */}
                    <div className="space-y-2 rounded-sm border border-border-default p-3">
                        <p className="text-label-m text-foreground-secondary uppercase">
                            Live Demo (step {flowStep}/3)
                        </p>
                        <NavHeader
                            hideLabel
                            onPrev={() => setFlowStep((s) => Math.max(1, s - 1))}
                            rightElement={<span className="text-body-xs text-foreground-secondary">{flowStep}/3</span>}
                        />
                        <div className="flex items-center justify-center rounded-sm bg-background-badge-accent/20 py-8">
                            <span className="text-label-l">Step {flowStep} Content</span>
                        </div>
                        {flowStep < 3 ? (
                            <Button
                                variant="primary"
                                shadowSize="4"
                                className="w-full"
                                onClick={() => setFlowStep((s) => s + 1)}
                            >
                                Next
                            </Button>
                        ) : (
                            <Button variant="primary" shadowSize="4" className="w-full" onClick={() => setFlowStep(1)}>
                                Restart
                            </Button>
                        )}
                    </div>

                    <PropsTable
                        rows={[
                            {
                                name: 'onPrev',
                                type: '() => void',
                                default: '(none)',
                                description: 'Back button handler. If omitted, no back button shown.',
                            },
                            {
                                name: 'rightElement',
                                type: 'ReactNode',
                                default: '(none)',
                                description: 'Element rendered on the right (e.g. step indicator)',
                            },
                        ]}
                    />
                </DocSection.Content>
                <DocSection.Code>
                    <CodeBlock
                        label="Usage"
                        code={`<NavHeader
  hideLabel
  onPrev={() => setStep((s) => Math.max(1, s - 1))}
  rightElement={<span className="text-body-xs text-foreground-secondary">2/3</span>}
/>`}
                    />
                </DocSection.Code>
            </DocSection>

            <SectionDivider />

            {/* Design Notes */}
            <DocSection title="Design Rules">
                <DesignNote type="info">
                    NavHeader is the one top-nav header: title mode for standalone pages (Settings, Profile), hideLabel
                    + rightElement mode for multi-step wizards (Send, Request, Claim). FlowHeader was folded into it.
                </DesignNote>
                <DesignNote type="info">
                    The back arrow is a 40px circle button with a 44px hit area (board navigation.top.*) — the standard
                    navigation button size.
                </DesignNote>
            </DocSection>

            <ProductUsage>
                <ProductUsage.Example
                    title="Limits — standalone page header"
                    path="src/features/limits/views/LimitsPageView.tsx"
                    description="Title mode. The page is reachable from more than one place, so back is a callback (router history), not a fixed href."
                    code={`<NavHeader title={t('title')} onPrev={goBack} />`}
                >
                    <NavHeader title="Limits" onPrev={() => {}} />
                </ProductUsage.Example>

                <ProductUsage.Example
                    title="Profile — back plus an edit action"
                    path="src/components/Profile/index.tsx"
                    description="The only rightElement call site in the app: hideLabel drops the title and the top-right slot carries Edit profile, the one action worth reaching without scrolling."
                    code={`<NavHeader
  hideLabel
  onPrev={onBack}
  rightElement={
    <Button
      variant="ghost"
      href="${VERIFICATION_HREF}"
      icon="edit"
      aria-label={t('menu.personalDetails')}
      className={NAV_CIRCLE_BUTTON_CLASSES}
    />
  }
/>`}
                >
                    <NavHeader
                        hideLabel
                        onPrev={() => {}}
                        rightElement={<Button variant="ghost" icon="edit" aria-label="Edit profile" />}
                    />
                </ProductUsage.Example>
            </ProductUsage>
        </DocPage>
    )
}
