import { createHash } from 'crypto'
import * as vscode from 'vscode'
import { lw } from '../lw'
import type { Plan } from './plan'

const key = 'latex-workshop.magicPermissions'
const once = 'Allow Once'
const always = 'Always Allow for This File'

export class MagicPermissions {
    constructor(public state?: vscode.Memento) {}

    reset() {
        return this.state?.update(key, undefined)
    }

    async confirm(plan: Plan): Promise<boolean> {
        const commands = new Set<string>()
        for (const step of plan.steps) {
            const command = step.shellCommand
            if (command !== undefined) {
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
        const file = lw.file.toUri(plan.rootFile).toString()
        const fingerprint = createHash('sha256').update(JSON.stringify([plan.cwd, ...commands])).digest('hex')
        const approvals = this.state?.get<Record<string, string>>(key) ?? {}
        if (approvals[file] === fingerprint) {
            return true
        }

        const choice = await vscode.window.showWarningMessage(
            'Allow this document to run shell commands?',
            {
                modal: true,
                detail: `Magic comments in ${plan.rootFile} request the following shell commands in ${plan.cwd}:\n\n${[...commands].join('\n')}\n\nOnly allow this if you trust the document.`
            },
            once, always
        )
        if (choice === always) {
            await this.state?.update(key, {...approvals, [file]: fingerprint})
        }
        return choice === once || choice === always
    }
}

export const magicPermissions = new MagicPermissions()
