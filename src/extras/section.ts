import * as vscode from 'vscode'
import { lw } from '../lw'
import { stripCommentsAndVerbatim } from '../utils/utils'

const logger = lw.log('Section')

export {
    section
}

interface MatchSection {
    level: string,
    pos: vscode.Position,
    end: vscode.Position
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
 * @param doc the text document
 */
function searchLevelUp(pos: vscode.Position, doc: vscode.TextDocument): MatchSection | undefined {
    const range = new vscode.Range(new vscode.Position(0, 0), pos.with(undefined, doc.lineAt(pos.line).range.end.character))
    const content = stripCommentsAndVerbatim(doc.getText(range)).split('\n')
    const pattern = '\\\\(' + levels.join('|') + ')\\*?(?:\\[.+?\\])?\\{.*?\\}'
    const regex = new RegExp(pattern)
    for (let i = pos.line; i >= 0; i -= 1) {
        const res = regex.exec(content[i])
        if (res) {
            return {level: res[1], pos: new vscode.Position(i, 0), end: new vscode.Position(i, res.index + res[0].length)}
        }
    }
    return
}


/**
 * Find the first sectioning macro below the current position.
 * Stop at \appendix or \end{document}
 *
 * @param levels the list of sectioning macros
 * @param pos the current position in the document
 * @param doc the text document
 */
function searchLevelDown(remainlevels: string[], pos: vscode.Position, doc: vscode.TextDocument): vscode.Position {
    const range = new vscode.Range(pos, new vscode.Position(doc.lineCount, 0))
    const content = stripCommentsAndVerbatim(doc.getText(range)).split('\n')
    const pattern = '\\\\(?:(' + remainlevels.join('|') + ')\\*?(?:\\[.+?\\])?\\{.*?\\})|\\\\appendix|\\\\end{document}'
    const regex = new RegExp(pattern)
    for (let i = 0; i < content.length; i += 1) {
        const res = content[i].match(regex)
        if (res) {
            // A match on the line of the cursor (`i === 0`) ends the section right there, as the previous line is before the cursor.
            // For a match further down, stop at the end of the line before it.
            return i === 0 ? pos.translate(0, res.index) : doc.lineAt(i + pos.line - 1).range.end
        }
    }
    // Return the end of file position
    return doc.lineAt(doc.lineCount - 1).range.end
}

function selectSection() {
    logger.log('Calling selectSection.')

    const editor = vscode.window.activeTextEditor
    if (editor === undefined) {
        return
    }
    const beginLevel = searchLevelUp(editor.selection.anchor, editor.document)
    if (!beginLevel) {
        logger.log('Cannot find any section macro above current line.')
        return
    }
    const levelIndex = levels.indexOf(beginLevel.level)
    // Skip the heading of the current section when the cursor is in front of it or inside it
    const start = editor.selection.end.isBefore(beginLevel.end) ? beginLevel.end : editor.selection.end
    const endPosition = searchLevelDown(levels.slice(0, levelIndex + 1), start, editor.document)
    editor.selection = new vscode.Selection(beginLevel.pos, endPosition)
}
