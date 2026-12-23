import * as vscode from 'vscode'
import type { Plan } from './plan'

const once = 'Allow Once'
const session = 'Allow for This Session'

const texPrograms = new Set(['latex', 'pdflatex', 'xelatex', 'lualatex', 'latexmk'])
const bibPrograms = new Set(['bibtex', 'biber'])
const texOptions = [
    /^--?(?:file-line-error|halt-on-error|no-shell-escape)$/,
    /^--?synctex=-?[01]$/,
    /^--?interaction=(?:batchmode|nonstopmode|scrollmode|errorstopmode)$/,
    /^--?max-print-line=\d+$/
]
const latexmkEngine = /^--?(?:pdf|latex|pdflatex|xelatex|lualatex|pdfxe|pdflua)$/

// Recognize only simple arguments. The sticky match must consume every character,
// so unsupported quoting or shell syntax always falls back to confirmation.
function requiresConfirmation(program: string, options: string): boolean {
    const tex = texPrograms.has(program)
    if (!tex && !bibPrograms.has(program)) {
        return true
    }

    const token = /[ \t]*(?:"([^"]+)"|([^" \t]+))(?:[ \t]+|$)/y
    let hasInput = false
    while (token.lastIndex < options.length) {
        const match = token.exec(options)
        if (!match) {
            return true
        }
        const arg = match[1] ?? match[2]
        if (tex && texOptions.some(pattern => pattern.test(arg))) {
            continue
        }
        if (program === 'latexmk' && latexmkEngine.test(arg)) {
            continue
        }
        if (program === 'biber' && arg === '--validate-datamodel') {
            continue
        }

        // Accept one plain input path, including quoted paths with spaces.
        const input = process.platform === 'win32' ? arg.replaceAll('\\', '/') : arg
        if (hasInput || !/^(?:[A-Za-z]:\/)?[\p{L}\p{N}_./][\p{L}\p{N}\p{M}_./ -]*$/u.test(input)) {
            return true
        }
        hasInput = true
    }
    return false
}

class MagicPermissions {
    private readonly approvals = new Map<string, string>()

    reset() {
        this.approvals.clear()
    }

    async confirm(plan: Plan): Promise<boolean> {
        const commands = new Set<string>()
        for (const step of plan.steps) {
            const command = step.shellCommand
            if (command !== undefined && requiresConfirmation(step.command, step.args![0])) {
                commands.add(command)
            }
        }
        if (commands.size === 0) {
            return true
        }

        if (!plan.rootFile) {
            return false
        }

        // Repeated TeX passes share one decision. Only remember the latest
        // approved command set for each root, independent of document edits.
        const signature = JSON.stringify([plan.cwd, ...commands])
        if (this.approvals.get(plan.rootFile) === signature) {
            return true
        }

        const choice = await vscode.window.showWarningMessage(
            'Allow this document to run shell commands?',
            {
                modal: true,
                detail: `Magic comments in ${plan.rootFile} request the following shell commands in ${plan.cwd}:\n\n${[...commands].join('\n')}\n\nOnly allow this if you trust the document.`
            },
            once, session
        )
        if (choice === session) {
            this.approvals.set(plan.rootFile, signature)
        }
        return choice === once || choice === session
    }
}

export const magicPermissions = new MagicPermissions()
