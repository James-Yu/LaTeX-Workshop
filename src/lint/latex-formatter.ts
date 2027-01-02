import * as vscode from 'vscode'
import { lw } from '../lw'
import { LaTeXFormatter } from '../types'
import { latexindent } from './latex-formatter/latexindent'
import { texfmt } from './latex-formatter/tex-fmt'
import { badness } from './latex-formatter/badness'
import { fixQuotes, applyQuoteFixer } from '../extras/quote-fixer'
import { fixMath, applyMathFixer } from '../extras/math-fixer'

const logger = lw.log('Format', 'LaTeX')

export {
    formattingProvider as formatter
}

class FormattingProvider implements vscode.DocumentFormattingEditProvider, vscode.DocumentRangeFormattingEditProvider {
    private get formatter(): LaTeXFormatter | undefined {
        const config = vscode.workspace.getConfiguration('latex-workshop')
        const program = config.get('formatting.latex') as string
        let errorMsg: string
        if (program === 'latexindent') {
            return latexindent
        } else if (program === 'tex-fmt') {
            return texfmt
        } else if (program === 'badness') {
            return badness
        } else if (program === 'none') {
            errorMsg = 'Please set your LaTeX formatter in `latex-workshop.formatting.latex`.'
        } else {
            errorMsg = `Unknown LaTeX formatter by \`formatting.latex\`: ${program} .`
        }
        logger.log(errorMsg)
        void logger.showErrorMessage(errorMsg)
        return undefined
    }

    public async provideDocumentFormattingEdits(document: vscode.TextDocument, options: vscode.FormattingOptions, _token: vscode.CancellationToken): Promise<vscode.TextEdit[]> {
        const edits: vscode.TextEdit[] = []
        const formatEdit = await this.formatter?.formatDocument(document, undefined, options)
        if (formatEdit) {
            // Apply fixers to the formatter output to avoid overlapping ranges.
            formatEdit.newText = applyMathFixer(document, applyQuoteFixer(document, formatEdit.newText))
            edits.push(formatEdit)
        } else if (formatEdit === undefined) {
            edits.push(...fixQuotes(document, undefined))
            edits.push(...fixMath(document, undefined))
        }
        return edits
    }

    public async provideDocumentRangeFormattingEdits(document: vscode.TextDocument, range: vscode.Range, options: vscode.FormattingOptions, _token: vscode.CancellationToken): Promise<vscode.TextEdit[]> {
        const edits: vscode.TextEdit[] = []
        const formatEdit = await this.formatter?.formatDocument(document, range, options)
        if (formatEdit) {
            const useSpaces = options.insertSpaces
            const firstLine = document.lineAt(range.start.line)
            // Replace all new line characters with new line and spaces, so that
            // the indentations are added from the second line.
            formatEdit.newText = formatEdit.newText.replaceAll('\n', '\n' + (useSpaces ? ' ' : '\t').repeat(firstLine.firstNonWhitespaceCharacterIndex))
            if (firstLine.firstNonWhitespaceCharacterIndex > range.start.character) {
                // \s\s\s|\sf(x)=ax+b
                // In this case, the first line need some leading whitespaces.
                formatEdit.newText = ' '.repeat(firstLine.firstNonWhitespaceCharacterIndex - range.start.character) + formatEdit.newText
            }
            // Apply fixers to the formatter output to avoid overlapping ranges.
            formatEdit.newText = applyMathFixer(document, applyQuoteFixer(document, formatEdit.newText))
            edits.push(formatEdit)
        } else if (formatEdit === undefined) {
            edits.push(...fixQuotes(document, range))
            edits.push(...fixMath(document, range))
        }
        return edits
    }
}

const formattingProvider = new FormattingProvider()
