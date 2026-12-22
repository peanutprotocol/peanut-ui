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

it('the Android build compiles a share plugin that forgets an open sheet on resume', () => {
    const settings = fs.readFileSync(path.join(androidDir, 'capacitor.settings.gradle'), 'utf8')
    const projectDir = settings.match(/project\(':capacitor-share'\)\.projectDir = new File\('([^']+)'\)/)[1]
    const source = fs.readFileSync(
        path.resolve(androidDir, projectDir, 'src/main/java/com/capacitorjs/plugins/share/SharePlugin.java'),
        'utf8'
    )

    const onResume = source.match(/void handleOnResume\(\) \{([^}]*)\}/)
    expect(onResume?.[1]).toContain('isPresenting = false;')
    expect(onResume?.[1]).toContain('expectedNonce = null;')
})
