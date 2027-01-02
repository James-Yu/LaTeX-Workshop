import * as vscode from 'vscode'
import * as os from 'os'
import * as path from 'path'
import * as fs from 'fs'
import { lw } from '../../lw'
import { replaceArgumentPlaceholders } from '../../utils/utils'
import type { LaTeXFormatter } from '../../types'

const logger = lw.log('Format', 'latexindent')

export const latexindent: LaTeXFormatter = {
    formatDocument
}

const currentOs = [
    { name: 'win32', fileExt: '.exe', checker: 'where' },
    { name: 'linux', fileExt: '.pl', checker: 'which' },
    { name: 'darwin', fileExt: '.pl', checker: 'which' }
].find(system => system.name === os.platform())

const formatting = new Set<string>()

async function formatDocument(document: vscode.TextDocument, range?: vscode.Range): Promise<vscode.TextEdit | undefined> {
    const key = document.uri.toString()
    if (formatting.has(key)) {
        logger.log(`Formatting already in progress for ${document.fileName}.`)
        return undefined
    }
    formatting.add(key)
    try {
        const configuration = vscode.workspace.getConfiguration('latex-workshop', document.uri)
        const command = configuration.get('formatting.latexindent.path') as string
        const args = configuration.get('formatting.latexindent.args') as string[]
        const useDocker = configuration.get('docker.enabled') as boolean
        logger.log('Start formatting with latexindent.')
        const formatter = await resolveFormatter(command, useDocker)
        if (!formatter) {
            logger.log(`Can not find ${command} in PATH: ${process.env.PATH}`)
            void logger.showErrorMessage('Can not find latexindent in PATH.')
            return undefined
        }
        return await format(document, formatter, args, useDocker, range)
    } finally {
        formatting.delete(key)
    }
}

async function resolveFormatter(command: string, useDocker: boolean): Promise<string | undefined> {
    if (useDocker) {
        logger.log('Use Docker to invoke the command.')
        if (process.platform === 'win32') {
            return path.resolve(lw.extensionRoot, './scripts/latexindent.bat')
        }
        const script = path.resolve(lw.extensionRoot, './scripts/latexindent')
        fs.chmodSync(script, 0o755)
        return script
    }

    if (path.isAbsolute(command)) {
        return fs.existsSync(command) ? command : undefined
    }
    if (!currentOs) {
        logger.log('The current platform is undefined.')
        return undefined
    }

    const { checker, fileExt } = currentOs
    for (const candidate of [command, command + fileExt]) {
        logger.log(`Checking latexindent: ${checker} ${candidate}`)
        const code = await new Promise<number | null>(resolve => {
            const check = lw.external.spawn(checker, [candidate], { stdio: 'ignore' })
            check.on('error', err => {
                logger.logError(`Failed to run ${checker}`, err)
                resolve(null)
            })
            check.on('close', resolve)
        })
        if (code === 0) {
            return candidate
        }
        if (code === null) {
            break
        }
    }
    return undefined
}

function format(document: vscode.TextDocument, formatter: string, formatterArgs: string[], useDocker: boolean, range?: vscode.Range): Thenable<vscode.TextEdit | undefined> {
    return new Promise(resolve => {
        if (!vscode.window.activeTextEditor) {
            logger.log('Exit formatting. The active textEditor is undefined.')
            return resolve(undefined)
        }
        const options = vscode.window.activeTextEditor.options
        const tabSize = options.tabSize ? +options.tabSize : 4
        const useSpaces = options.insertSpaces

        const indent = useSpaces ? ' '.repeat(tabSize): '\\t'

        const documentDirectory = path.dirname(document.fileName)

        const textToFormat = document.getText(range)
        const rootFile = lw.root.file.path || document.fileName
        const replace = replaceArgumentPlaceholders(rootFile, lw.file.tmpDirPath)
        const args = formatterArgs
            // Older settings use %TMPFILE% as the input file. Drop it and any existing '-' so we can append one stdin marker last.
            .filter(arg => arg !== '%TMPFILE%' && arg !== '-')
            .map(arg => replace(arg).replace(/%INDENT%/g, indent))

        // latexindent prefixes even absolute log names with its cruft directory (default '.').
        if (!args.some(arg => /^-{1,2}(g|log|logf|logfi|logfil|logfile|c|cr|cru|cruf|cruft)(=|$)/i.test(arg))) {
            if (process.platform === 'win32' && !useDocker) {
                args.push('-g', 'NUL')
            } else {
                args.push('-c', '/dev', '-g', 'null')
            }
        }
        args.push('-')

        logger.logCommand('Formatting LaTeX.', formatter, args)
        const worker = lw.external.spawn(formatter, args, { stdio: 'pipe', cwd: documentDirectory })
        // handle stdout/stderr
        const stdoutBuffer: Buffer[] = []
        const stderrBuffer: Buffer[] = []
        worker.stdout?.on('data', (chunk: Buffer | string) => {
            stdoutBuffer.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        })
        worker.stderr?.on('data', (chunk: Buffer | string) => {
            stderrBuffer.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        })
        let failure: Error | undefined
        worker.on('error', err => { failure = err })
        worker.stdin?.on('error', err => { failure ??= err })
        worker.on('close', code => {
            if (failure || code !== 0) {
                void logger.showErrorMessage('Formatting failed. Please refer to LaTeX Workshop Output for details.')
                logger.log(failure ? `Formatting failed: ${failure.message}` : `Formatting failed with exit code ${code}`)
                logger.log(`stderr: ${Buffer.concat(stderrBuffer).toString()}`)
                return resolve(undefined)
            }
            const stdout = Buffer.concat(stdoutBuffer).toString()
            if (stdout !== '') {
                const edit = vscode.TextEdit.replace(range ?? document.validateRange(new vscode.Range(0, 0, Number.MAX_VALUE, Number.MAX_VALUE)), stdout)
                logger.log(`Formatted using ${formatter} ${document.fileName}.`)
                return resolve(edit)
            }

            return resolve(undefined)
        })
        worker.stdin?.end(textToFormat)
    })
}
