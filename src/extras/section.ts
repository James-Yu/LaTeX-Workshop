import * as vscode from 'vscode'
import { lw } from '../lw'
import { escapeRegExp, stripComments } from '../utils/utils'

const logger = lw.log('Section')

export {
    section
}

interface MatchSection {
    level: string,
    pos: vscode.Position,
    end: number
}

const levels: string[] = ['part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph']
const upperLevels = Object.create(null) as {[key: string]: string}
const lowerLevels = Object.create(null) as {[key: string]: string}

for (let i = 0; i < levels.length; i++) {
    const current = levels[i]
    const upper = levels[Math.max(i - 1, 0)]
    const lower = levels[Math.min(i + 1, levels.length - 1)]
    upperLevels[current] = upper
    lowerLevels[current] = lower
}

function section(action: 'promote' | 'demote' | 'select') {
    if (action === 'select') {
        selectSection()
    } else {
        shiftSection(action)
    }
}

/**
 * Shift the level sectioning in the selection by one (up or down)
 * @param change 'promote' or 'demote'
 */
function shiftSection(change: 'promote' | 'demote') {
    logger.log(`Calling shiftSectioningLevel with parameter: ${change}`)
    if (change !== 'promote' && change !== 'demote') {
        throw TypeError(
        `Invalid value of function parameter 'change' (=${change})`
        )
    }

    const editor = vscode.window.activeTextEditor
    if (editor === undefined) {
        return
    }

    const replacer = (
        _match: string,
        sectionName: string,
        asterisk: string | undefined,
        options: string | undefined,
        contents: string
    ) => {
        if (change === 'promote') {
            return '\\' + upperLevels[sectionName] + (asterisk ?? '') + (options ?? '') + contents
        } else {
            // if (change === 'demote')
            return '\\' + lowerLevels[sectionName] + (asterisk ?? '') + (options ?? '') + contents
        }
    }

    // when supported, negative lookbehind at start would be nice --- (?<!\\)
    const pattern = '\\\\(' + levels.join('|') + ')(\\*)?(\\[.+?\\])?(\\{.*?\\})'
    const regex = new RegExp(pattern, 'g')

    function getLastLineLength(someText: string) {
        const lines = someText.split(/\n/)
        return lines.slice(lines.length - 1, lines.length)[0].length
    }

    const document = editor.document
    const selections = editor.selections
    const newSelections: vscode.Selection[] = []

    const edit = new vscode.WorkspaceEdit()

    for (let selection of selections) {
        let mode: 'selection' | 'cursor' = 'selection'
        let oldSelection: vscode.Selection | null = null
        if (selection.isEmpty) {
            mode = 'cursor'
            oldSelection = selection
            const line = document.lineAt(selection.anchor)
            selection = new vscode.Selection(line.range.start, line.range.end)
        }

        const selectionText = document.getText(selection)
        const newText = selectionText.replace(regex, replacer)
        edit.replace(document.uri, selection, newText)

        const changeInEndCharacterPosition = getLastLineLength(newText) - getLastLineLength(selectionText)
        if (mode === 'selection') {
            newSelections.push(
                new vscode.Selection(selection.start,
                    new vscode.Position(selection.end.line,
                        selection.end.character + changeInEndCharacterPosition
                    )
                )
            )
        } else if (oldSelection) { // mode === 'cursor'
            const anchorPosition = oldSelection.anchor.character + changeInEndCharacterPosition
            const activePosition = oldSelection.active.character + changeInEndCharacterPosition
            newSelections.push(
                new vscode.Selection(
                    new vscode.Position(oldSelection.anchor.line, anchorPosition < 0 ? 0 : anchorPosition),
                    new vscode.Position(oldSelection.active.line, activePosition < 0 ? 0 : activePosition)
                )
            )
        }
    }

    void vscode.workspace.applyEdit(edit).then(success => {
        if (success) {
            editor.selections = newSelections
        }
    })
}

/**
 * Find the first sectioning macro above the current position
 *
 * @param pos the current position in the document
 * @param content the lines of the document without comments and verbatim content
 */
function searchLevelUp(pos: vscode.Position, content: string[]): MatchSection | undefined {
    const pattern = '\\\\(' + levels.join('|') + ')\\*?(?:\\[.+?\\])?\\{.*?\\}'
    const regex = new RegExp(pattern)
    for (let i = pos.line; i >= 0; i -= 1) {
        const res = regex.exec(content[i])
        if (res) {
            return {level: res[1], pos: new vscode.Position(i, 0), end: res.index + res[0].length}
        }
    }
    return
}


/**
 * Find the first sectioning macro below the current position.
 * Stop at \appendix or \end{document}
 *
 * @param levels the list of sectioning macros
 * @param begin the macro that starts the section
 * @param pos the current position in the document
 * @param content the lines of the document without comments and verbatim content
 * @param doc the text document
 */
function searchLevelDown(remainlevels: string[], begin: MatchSection, pos: vscode.Position, content: string[], doc: vscode.TextDocument): vscode.Position {
    const pattern = '\\\\(?:(' + remainlevels.join('|') + ')\\*?(?:\\[.+?\\])?\\{.*?\\}|appendix(?![a-zA-Z])|end{document})'
    const regex = new RegExp(pattern, 'g')
    for (let i = pos.line; i < content.length; i += 1) {
        // Search after the cursor, which can be in front of the macro that starts the section
        regex.lastIndex = i === pos.line ? pos.character : 0
        if (i === begin.pos.line) {
            regex.lastIndex = Math.max(regex.lastIndex, begin.end)
        }
        const res = regex.exec(content[i])
        if (res) {
            if (i > begin.pos.line && doc.lineAt(i).text.slice(0, res.index).trim() === '') {
                return doc.lineAt(i - 1).range.end
            }
            return new vscode.Position(i, res.index)
        }
    }
    // Return the end of file position
    return doc.lineAt(doc.lineCount - 1).range.end
}

/**
 * Remove comments and replace verbatim content by white spaces.
 * Unlike `stripCommentsAndVerbatim`, which removes verbatim environments,
 * every character that is kept stays on the same line and column.
 *
 * @param text the content of the document
 */
function blankCommentsAndVerbatim(text: string): string {
    let content = stripComments(text)
    content = content.replace(/\\verb\*?([^a-zA-Z0-9]).*?\1/g, m => ' '.repeat(m.length))
    const verbatimEnvs = (vscode.workspace.getConfiguration('latex-workshop').get('latex.verbatimEnvs') as string[] | undefined) ?? []
    if (verbatimEnvs.length > 0) {
        const envPatterns = verbatimEnvs.map(env => `${escapeRegExp(env)}\\*?`).join('|')
        const regex = new RegExp(`\\\\begin{(${envPatterns})}.*?\\\\end{\\1}`, 'gmsi')
        content = content.replace(regex, m => m.replace(/[^\r\n]/g, ' '))
    }
    return content
}

function selectSection() {
    logger.log('Calling selectSection.')

    const editor = vscode.window.activeTextEditor
    if (editor === undefined) {
        return
    }
    const content = blankCommentsAndVerbatim(editor.document.getText()).split('\n')
    const beginLevel = searchLevelUp(editor.selection.anchor, content)
    if (!beginLevel) {
        logger.log('Cannot find any section macro above current line.')
        return
    }
    const levelIndex = levels.indexOf(beginLevel.level)
    const endPosition = searchLevelDown(levels.slice(0, levelIndex + 1), beginLevel, editor.selection.end, content, editor.document)
    editor.selection = new vscode.Selection(beginLevel.pos, endPosition)
}
