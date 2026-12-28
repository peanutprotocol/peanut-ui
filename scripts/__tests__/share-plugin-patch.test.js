/**
 * @jest-environment node
 *
 * patches/@capacitor__share.patch is Java, so no jest run executes it. This
 * checks what Gradle will compile: the source behind the committed
 * `:capacitor-share` project path has to carry the resume reset (TASK-23507).
 */
const fs = require('fs')
const path = require('path')

const androidDir = path.resolve(__dirname, '../../android')

it('the Android build compiles a share plugin that cancels an unanswered share on resume', () => {
    const settings = fs.readFileSync(path.join(androidDir, 'capacitor.settings.gradle'), 'utf8')
    const projectDir = settings.match(/project\(':capacitor-share'\)\.projectDir = new File\('([^']+)'\)/)[1]
    const source = fs.readFileSync(
        path.resolve(androidDir, projectDir, 'src/main/java/com/capacitorjs/plugins/share/SharePlugin.java'),
        'utf8'
    )

    // the launch is a main-thread step like onResume, and starts from a resumed activity only, so
    // a resume can meet neither a half-started share nor a sheet that is still opening
    const launch = source.match(/executeOnMainThread\(\(\) -> \{([\s\S]*?)\n {12}\}\);/)?.[1]
    expect(launch).toMatch(
        /isAtLeast\(Lifecycle\.State\.RESUMED\)\) \{[^}]*call\.reject\("Share canceled"\);\s*return;/
    )
    expect(launch).toMatch(/presentingCall = call;\s*startActivityForResult\(call, chooser, "activityResult"\);/)

    const onResume = source.match(/void handleOnResume\(\) \{([^}]*)\}/)?.[1]
    expect(onResume).toContain('if (presentingCall == null) return;')
    // the app's share callers treat exactly this message as a dismissed sheet
    expect(onResume).toContain('presentingCall.reject("Share canceled");')
    const onResult = source.match(/void activityResult\([\s\S]*?\n {4}\}/)?.[0]
    for (const answered of [onResume, onResult]) {
        expect(answered).toContain('presentingCall = null;')
        expect(answered).toContain('isPresenting = false;')
        expect(answered).toContain('expectedNonce = null;')
    }
})
