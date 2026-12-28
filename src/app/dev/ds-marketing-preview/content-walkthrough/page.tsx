import { AppWalkthrough } from '@/components/Marketing/AppWalkthrough/AppWalkthrough'

/** The three app walkthroughs content pages can embed. */
export default function ContentWalkthroughPreview() {
    return (
        <main className="overflow-x-clip bg-background-page py-10">
            <AppWalkthrough flow="qr-argentina" />
            <AppWalkthrough flow="pix-brazil" />
            <AppWalkthrough flow="bank-accounts" />
        </main>
    )
}
