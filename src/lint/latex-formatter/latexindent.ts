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
    return new Promise((resolve, _reject) => {
        if (!vscode.window.activeTextEditor) {
            logger.log('Exit formatting. The active textEditor is undefined.')
            return resolve(undefined)
        }
        const options = vscode.window.activeTextEditor.options
        const tabSize = options.tabSize ? +options.tabSize : 4
        const useSpaces = options.insertSpaces

        const indent = useSpaces ? ' '.repeat(tabSize): '\\t'

        const documentDirectory = path.dirname(document.fileName)

        // The version of latexindent shipped with current latex distributions doesn't support piping in the data using stdin, support was
        // only added on 2018-01-13 with version 3.4 so we have to create a temporary file
        const textToFormat = document.getText(range)
        const temporaryFile = documentDirectory + path.sep + '__latexindent_temp_' + path.basename(document.fileName)
        fs.writeFileSync(temporaryFile, textToFormat)

        const removeTemporaryFiles = () => {
            try {
                fs.unlinkSync(temporaryFile)
                fs.unlinkSync(documentDirectory + path.sep + 'indent.log')
            } catch (err) {
                logger.logError('Error when removing temporary file', err)
            }
        }

        // generate command line arguments
        const rootFile = lw.root.file.path || document.fileName
        const args = formatterArgs.map(arg => { return replaceArgumentPlaceholders(rootFile, lw.file.tmpDirPath)(arg)
            // ts specific tokens
            .replace(/%TMPFILE%/g, useDocker ? path.basename(temporaryFile) : temporaryFile.split(path.sep).join('/'))
            .replace(/%INDENT%/g, indent)
        })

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
        worker.on('error', err => {
            removeTemporaryFiles()
            void logger.showErrorMessage('Formatting failed. Please refer to LaTeX Workshop Output for details.')
            logger.log(`Formatting failed: ${err.message}`)
            logger.log(`stderr: ${Buffer.concat(stderrBuffer).toString()}`)
            resolve(undefined)
        })
        worker.on('close', code => {
            removeTemporaryFiles()
            if (code !== 0) {
                void logger.showErrorMessage('Formatting failed. Please refer to LaTeX Workshop Output for details.')
                logger.log(`Formatting failed with exit code ${code}`)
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
    })
}
