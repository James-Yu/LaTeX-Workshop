import * as vscode from 'vscode'
import type { Plan } from './plan'

const once = 'Allow Once'
const session = 'Allow for This Session'

class MagicPermissions {
    private readonly approvals = new Map<string, string>()

    reset() {
        this.approvals.clear()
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
