import * as vscode from 'vscode'
import * as path from 'path'
import * as sinon from 'sinon'
import { assert, get, mock } from '../utils'
import { section } from '../../../src/extras/section'

describe(path.basename(__filename).split('.')[0] + ':', () => {
    afterEach(() => {
        sinon.restore()
    })

    function select(lines: string[], line: number, character: number): string {
        mock.activeTextEditor(get.path('main.tex'), lines.join('\n'))
        const editor = vscode.window.activeTextEditor as vscode.TextEditor
        editor.selection = new vscode.Selection(line, character, line, character)
        section('select')
        return editor.document.getText(editor.selection)
    }

    describe('lw.extra->section', () => {
        it('should select the current section when the cursor is at the start of its heading', () => {
            const lines = ['\\section{A}', 'See the appendix.', '\\section{B}', 'Text of B.', '']
            assert.strictEqual(select(lines, 0, 0), lines.slice(0, 2).join('\n'))
            assert.strictEqual(select(lines, 1, 0), lines.slice(0, 2).join('\n'))
            assert.strictEqual(select(lines, 2, 0), lines.slice(2).join('\n'))
        })

        it('should stop at the end of the section on the line of the cursor', () => {
            const lines = ['\\section{A} Text. \\end{document}', 'After the document.']
            assert.strictEqual(select(lines, 0, 0), '\\section{A} Text. ')
            assert.strictEqual(select(lines, 0, 14), '\\section{A} Text. ')
        })

        it('should not treat a percent sign inside `\\verb` as a comment', () => {
            const lines = ['\\section{A}', '\\verb|%| Text. \\end{document}', 'After the document.']
            assert.strictEqual(select(lines, 1, 0), '\\section{A}\n\\verb|%| Text. ')
            assert.strictEqual(select(lines, 1, 9), '\\section{A}\n\\verb|%| Text. ')
        })
    })
})
