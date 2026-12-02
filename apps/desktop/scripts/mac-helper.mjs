// Builds the Mac's screen text reader (native/mac/ScreenText.swift) into native/mac/bin/ScreenText,
// for both Apple silicon and Intel, when it's missing or older than its source. Elsewhere, or
// without Xcode's command line tools, it skips: the app then asks about the screen with pictures only.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'native', 'mac', 'ScreenText.swift')
const output = join(root, 'native', 'mac', 'bin', 'ScreenText')

if (process.platform !== 'darwin') process.exit(0)
if (existsSync(output) && statSync(output).mtimeMs >= statSync(source).mtimeMs) process.exit(0)

mkdirSync(dirname(output), { recursive: true })
try {
  const slices = ['arm64', 'x86_64'].map((arch) => {
    const slice = `${output}-${arch}`
    execFileSync('xcrun', ['swiftc', '-O', '-target', `${arch}-apple-macos12`, '-o', slice, source], { stdio: 'inherit' })
    return slice
  })
  execFileSync('lipo', ['-create', '-output', output, ...slices], { stdio: 'inherit' })
  console.log('Built the screen text reader:', output)
} catch (error) {
  console.warn('Couldn’t build the screen text reader (install Xcode’s command line tools); asking about the screen will use pictures only.', error.message)
}
