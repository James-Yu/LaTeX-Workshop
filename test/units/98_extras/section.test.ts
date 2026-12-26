import * as vscode from 'vscode'
import * as path from 'path'
import * as sinon from 'sinon'
import { assert, get, mock } from '../utils'
import { section } from '../../../src/extras/section'

describe(path.basename(__filename).split('.')[0] + ':', () => {
    afterEach(() => {
        sinon.restore()
    })

    /** Runs `Select the current section` with the cursor at the given position and returns the selected text. */
    function select(lines: string[], line: number, character: number): string {
        mock.activeTextEditor(get.path('main.tex'), lines.join('\n'))
        const editor = vscode.window.activeTextEditor as vscode.TextEditor
        editor.selection = new vscode.Selection(line, character, line, character)
        section('select')
        return editor.document.getText(editor.selection)
    }

    describe('lw.extra->section', () => {
        const lines = ['\\section{A}', 'See the appendix.', 'Last line of A.', '\\section{B}', 'Text of B.', '\\appendix', '\\section{C}', 'Text of C.']

        it('should select up to the next section, including the last character', () => {
            assert.strictEqual(select(lines, 1, 4), lines.slice(0, 3).join('\n'))
        })

        it('should select the section when the cursor is at the start of its heading', () => {
            assert.strictEqual(select(lines, 0, 0), lines.slice(0, 3).join('\n'))
            assert.strictEqual(select(lines, 3, 0), lines.slice(3, 5).join('\n'))
        })

        it('should stop at \\\\appendix and at the end of the file', () => {
            assert.strictEqual(select(lines, 4, 2), lines.slice(3, 5).join('\n'))
            assert.strictEqual(select(lines, 7, 0), lines.slice(6).join('\n'))
        })
    })
})
