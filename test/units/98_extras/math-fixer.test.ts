import * as path from 'path'
import { assert } from '../utils'
import { MathFixer } from '../../../src/extras/math-fixer'
import { applyEditsToString } from '../../../src/extras/quote-fixer'

describe(path.basename(__filename).split('.')[0] + ':', () => {
    describe('MathFixer', () => {
        const fixer = new MathFixer()

        it('should replace inline math $...$', () => {
            const text = 'Hello $x^2$ world'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 2)
            assert.strictEqual(edits[0].newText, '\\(')
            assert.strictEqual(edits[1].newText, '\\)')
        })

        it('should replace display math $$...$$', () => {
            const text = 'Hello $$x^2$$ world'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 2)
            assert.strictEqual(edits[0].newText, '\\[')
            assert.strictEqual(edits[1].newText, '\\]')
        })

        it('should ignore escaped dollar signs', () => {
            const text = 'Cost is \\$10'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 0)
        })

        it('should handle mixed inline and display math', () => {
            const text = 'Inline $a$ and display $$b$$'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 4)
            assert.strictEqual(edits[0].newText, '\\(')
            assert.strictEqual(edits[1].newText, '\\)')
            assert.strictEqual(edits[2].newText, '\\[')
            assert.strictEqual(edits[3].newText, '\\]')
        })

        it('should ignore math in verbatim environment', () => {
            const text = '\\begin{verbatim}\n$x$\n\\end{verbatim}'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 0)
        })

        it('should ignore math in Verbatim environment (uppercase)', () => {
            const text = '\\begin{Verbatim}\n$x$\n\\end{Verbatim}'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 0)
        })

        it('should ignore math in lstlisting environment', () => {
            const text = '\\begin{lstlisting}\n$x$\n\\end{lstlisting}'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 0)
        })

        it('should ignore math in verb command', () => {
            const text = '\\verb|$x$|'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 0)
        })

        it('should ignore math in comments', () => {
            const text = 'Normal $x$ % comment $y$'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 2)
            assert.strictEqual(edits[0].newText, '\\(')
            assert.strictEqual(edits[1].newText, '\\)')
        })

        it('should handle multi-line content', () => {
            const text = 'Line 1 $x$\nLine 2 $$y$$'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 4)
            assert.strictEqual(edits[0].newText, '\\(')
            assert.strictEqual(edits[1].newText, '\\)')
            assert.strictEqual(edits[2].newText, '\\[')
            assert.strictEqual(edits[3].newText, '\\]')
        })

        it('should handle multiple inline math on same line', () => {
            const text = 'Math $a$ then $b$ and $c$'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 6)
        })

        it('should correctly identify positions', () => {
            const text = 'Start $x$ end'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits[0].range.start.line, 0)
            assert.strictEqual(edits[0].range.start.character, 6)
            assert.strictEqual(edits[1].range.start.line, 0)
            assert.strictEqual(edits[1].range.start.character, 8)
        })

        it('should handle consecutive dollar signs as inline math', () => {
            // Two consecutive $ are treated as opening and closing inline math
            const text = 'Empty $$ delimiters'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 2)
            assert.strictEqual(edits[0].newText, '\\(')
            assert.strictEqual(edits[1].newText, '\\)')
        })

        it('should handle actual display math', () => {
            const text = 'Display $$x^2$$ math'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 2)
            assert.strictEqual(edits[0].newText, '\\[')
            assert.strictEqual(edits[1].newText, '\\]')
        })

        function fix(text: string): string {
            return applyEditsToString(text, fixer.getEdits(text))
        }

        it('should replace display math that spans several lines', () => {
            assert.strictEqual(fix('Text\n$$\nx^2\n$$\nmore $y$'), 'Text\n\\[\nx^2\n\\]\nmore \\(y\\)')
            assert.strictEqual(fix('$$ x\n+ \\text{if $y$}\n+ z $$'), '\\[ x\n+ \\text{if \\(y\\)}\n+ z \\]')
        })

        it('should find the end of display math after a comment line', () => {
            assert.strictEqual(fix('$$\n% note $$\nx\n$$'), '\\[\n% note $$\nx\n\\]')
        })

        it('should not search for the end of display math after a blank line', () => {
            assert.strictEqual(fix('Empty $$ delimiters\n\n$$x$$'), 'Empty \\(\\) delimiters\n\n\\[x\\]')
        })

        it('should not pair an empty `$$` with display math on a later line', () => {
            assert.strictEqual(fix('Empty $$\n$$a$$\n$$b$$'), 'Empty \\(\\)\n\\[a\\]\n\\[b\\]')
            assert.strictEqual(fix('Empty $$\n\\$$x$'), 'Empty \\(\\)\n\\$\\(x\\)')
        })

        it('should not end display math inside expl3 syntax blocks', () => {
            const expl = '\\ExplSyntaxOn\n\\tl_set:Nn \\l_tmpa_tl {$$}\n\\ExplSyntaxOff'
            assert.strictEqual(fix(`Empty $$\n${expl}\n$$y$$`), `Empty \\(\\)\n${expl}\n\\[y\\]`)
        })

        it('should handle adjacent inline math before display math', () => {
            assert.strictEqual(fix('$a$$b$\n$$c$$'), '\\(a\\)\\(b\\)\n\\[c\\]')
        })

        it('should ignore dollar signs inside expl3 syntax blocks (#4906)', () => {
            const text = '\\ExplSyntaxOn\n\\sys_get_shell:nnN {echo~$HOME}{} \\home\n\\ExplSyntaxOff'
            const edits = fixer.getEdits(text)
            assert.strictEqual(edits.length, 0)
        })
    })
})
