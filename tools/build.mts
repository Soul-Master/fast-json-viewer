import { execFileSync } from 'node:child_process'
import { cpSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

export function build(source: string, output: string) {
    const compiler = resolve('node_modules/typescript/bin/tsc')
    execFileSync(process.execPath, [compiler, '-p', join(source, 'tsconfig.browser.json'), '--outDir', output], {
        stdio: 'inherit',
    })
    cpSync(join(source, 'index.html'), join(output, 'index.html'))
}

if (import.meta.main) {
    rmSync('_site', { recursive: true, force: true })
    build('.', '_site')
}
