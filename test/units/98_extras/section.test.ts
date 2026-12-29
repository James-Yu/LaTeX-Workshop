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

        it('should stop at the next section, \\\\appendix, or \\\\end{document} on the line of the heading', () => {
            const end = ['\\section{A} Text of A. \\end{document}', 'After the document.']
            assert.strictEqual(select(end, 0, 0), '\\section{A} Text of A. ')
            assert.strictEqual(select(end, 0, 14), '\\section{A} Text of A. ')
            assert.strictEqual(select(['\\begin{document}', ...end], 1, 5), '\\section{A} Text of A. ')
            assert.strictEqual(select(['\\section{A}\\section{B}', 'Text of B.'], 0, 0), '\\section{A}')
            assert.strictEqual(select(['\\section{A} Text of A. \\appendix', 'Text.'], 0, 0), '\\section{A} Text of A. ')
        })

        it('should keep the text before \\\\end{document} on a later line', () => {
            assert.strictEqual(select(['\\section{A}', 'Text of A. \\end{document}', 'After the document.'], 1, 0), '\\section{A}\nText of A. ')
        })

        it('should not stop at a subsection, a comment, or inline verbatim on the line of the heading', () => {
            const sub = ['\\section{A} \\subsection{A1} \\verb|\\end{document}| % \\section{B}', 'Text of A1.', '\\section{B}']
            assert.strictEqual(select(sub, 0, 0), sub.slice(0, 2).join('\n'))
        })

        it('should not stop at a macro whose name starts with \\\\appendix', () => {
            const name = ['\\section{A}', '\\appendixname', 'Text of A.', '\\section{B}']
            assert.strictEqual(select(name, 0, 0), name.slice(0, 3).join('\n'))
        })

        it('should not depend on the cursor being after a backslash or inside inline verbatim', () => {
            assert.strictEqual(select(['\\section{A}', '\\% \\end{document}', 'After the document.'], 1, 1), '\\section{A}\n\\% ')
            assert.strictEqual(select(['\\section{A}', '\\verb|\\end{document}| \\end{document}', 'After the document.'], 1, 6), '\\section{A}\n\\verb|\\end{document}| ')
        })

        it('should skip a verbatim environment and stop at the section after it', () => {
            const one = ['\\section{A} \\begin{verbatim}\\section{B}\\end{verbatim} \\section{B}', 'Text of B.']
            assert.strictEqual(select(one, 0, 0), '\\section{A} \\begin{verbatim}\\section{B}\\end{verbatim} ')
            const later = ['\\section{A}', 'Text of A.', '\\begin{verbatim*}\\section{B}\\end{verbatim*} \\section{B}', 'Text of B.']
            assert.strictEqual(select(later, 1, 0), later.slice(0, 2).join('\n') + '\n\\begin{verbatim*}\\section{B}\\end{verbatim*} ')
            const multi = ['\\section{A}', '\\begin{verbatim}', '  \\section{B}\\end{verbatim} \\section{B}', 'Text of B.']
            assert.strictEqual(select(multi, 0, 0), multi.slice(0, 2).join('\n') + '\n  \\section{B}\\end{verbatim} ')
        })

        it('should not treat a percent sign inside verbatim content as a comment', () => {
            const verb = ['\\section{A}', '\\verb|%| Text. \\end{document}', 'After the document.']
            assert.strictEqual(select(verb, 1, 10), '\\section{A}\n\\verb|%| Text. ')
            const star = ['\\section{A}', '\\verb*|%| Text. \\end{document}', 'After the document.']
            assert.strictEqual(select(star, 1, 11), '\\section{A}\n\\verb*|%| Text. ')
            const env = ['\\section{A}', '\\begin{Verbatim}', '100% \\end{Verbatim} \\section{B}', 'Text of B.']
            assert.strictEqual(select(env, 0, 0), '\\section{A}\n\\begin{Verbatim}\n100% \\end{Verbatim} ')
        })

        it('should ignore verbatim commands inside comments', () => {
            const verb = ['\\section{A}', 'Text. % \\verb|', '\\section{B} |']
            assert.strictEqual(select(verb, 1, 0), verb.slice(0, 2).join('\n'))
            const env = ['\\section{A}', '% \\begin{verbatim}', '\\section{B}', '% \\end{verbatim}']
            assert.strictEqual(select(env, 0, 0), env.slice(0, 2).join('\n'))
            const star = ['\\section{A}', '\\let\\oldverb\\verb* % * \\end{document}', 'Text of A.']
            assert.strictEqual(select(star, 0, 0), star.join('\n'))
            assert.strictEqual(select(['\\section{A}', 'Text.\\\\% \\section{B}', 'Text of A.'], 0, 0), '\\section{A}\nText.\\\\% \\section{B}\nText of A.')
        })

        it('should stop at \\\\end{document} when the cursor is right after a verbatim environment', () => {
            const one = ['\\section{A} \\begin{verbatim}x\\end{verbatim} \\end{document}', 'After the document.']
            assert.strictEqual(select(one, 0, 43), '\\section{A} \\begin{verbatim}x\\end{verbatim} ')
            const later = ['\\section{A}', 'Text of A.', '\\begin{verbatim}x\\end{verbatim} \\end{document}', 'After the document.']
            assert.strictEqual(select(later, 2, 31), later.slice(0, 2).join('\n') + '\n\\begin{verbatim}x\\end{verbatim} ')
        })
    })
})
