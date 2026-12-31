import * as path from 'path'
import * as sinon from 'sinon'
import { lw } from '../../../src/lw'
import { assert, get, mock, set } from '../utils'
import { parser } from '../../../src/parse/parser'
import { bibtexLogParser } from '../../../src/parse/parser/bibtexlog'
import { biberLogParser } from '../../../src/parse/parser/biberlog'
import { latexLogParser } from '../../../src/parse/parser/latexlog'
import { dvipdfmxLogParser } from '../../../src/parse/parser/dvipdfmxlog'

describe(path.basename(__filename).split('.')[0] + ':', () => {
    before(() => {
        mock.init(lw, 'parser')
    })

    after(() => {
        sinon.restore()
    })

    describe('lw.parser->log', () => {
        let bibtexParserSpy: sinon.SinonSpy
        let biberParserSpy: sinon.SinonSpy
        let latexParserSpy: sinon.SinonSpy

        before(() => {
            bibtexParserSpy = sinon.spy(bibtexLogParser, 'parse')
            biberParserSpy = sinon.spy(biberLogParser, 'parse')
            latexParserSpy = sinon.spy(latexLogParser, 'parse')
        })

        after(() => {
            bibtexParserSpy.restore()
            biberParserSpy.restore()
            latexParserSpy.restore()
        })

        function resetSpies() {
            bibtexParserSpy.resetHistory()
            biberParserSpy.resetHistory()
            latexParserSpy.resetHistory()
        }

        it('should parse bibtex log', () => {
            const log = `This is BibTeX, Version 0.99d (MiKTeX 2.9)
The top-level auxiliary file: main.aux
The style file: plain.bst
Database file #1: main.bib
Warning--I didn't find a database entry for "test"
(There was 1 warning)
`

            resetSpies()
            parser.log(log, 'main.tex')

            assert.ok(bibtexParserSpy.calledOnce)
            assert.ok(biberParserSpy.notCalled)
            assert.ok(latexParserSpy.notCalled)
        })

        it('should parse biber log', () => {
            const log = `INFO - This is Biber 2.14
INFO - Logfile is 'test.blg'
INFO - Reading 'test.bcf'
INFO - Using all citekeys in bib section 0
INFO - Processing section 0
INFO - Globbing data source 'test.bib'
INFO - Globbed data source 'test.bib' to test.bib
INFO - Looking for bibtex format file 'test.bib' for section 0
INFO - LaTeX decoding ...
INFO - Found BibTeX data source 'test.bib'
`

            resetSpies()
            parser.log(log, 'main.tex')

            assert.ok(bibtexParserSpy.notCalled)
            assert.ok(biberParserSpy.calledOnce)
            assert.ok(latexParserSpy.notCalled)
        })

        it('should parse bibtex log in its alternative format', () => {
            const log = `Reason: Input/output error
The 8-bit codepage and sorting file: 88591lat.csf
The top-level auxiliary file: test.aux
I couldn't open style file noexist.bst
---line 2 of file test.aux
    : \\bibstyle{noexist
    :                  }
I'm skipping whatever remains of this command
I found no style file---while reading file test.aux
(There were 2 error messages)`

            resetSpies()
            parser.log(log, 'main.tex')

            assert.ok(bibtexParserSpy.calledOnce)
            assert.ok(biberParserSpy.notCalled)
            assert.ok(latexParserSpy.notCalled)
        })

        it('should trim and parse the last steps of latexmk log', () => {
            const log = `Rule 'pdflatex':
------------
Run number 1 of rule 'pdflatex'
------------
Latexmk: applying rule 'pdflatex'...
Output written on ./main.pdf (1 page, 10 bytes).
LATEXMK LOG
Rule 'bibtex main':
------------
Run number 1 of rule 'bibtex main'
------------
Latexmk: applying rule 'bibtex main'...
------------
Running 'bibtex  "main"'
------------
This is BibTeX, Version 0.99d (MiKTeX 2.9)
LATEXMK LOG
Rule 'pdflatex':
------------
Run number 2 of rule 'pdflatex'
------------
Latexmk: applying rule 'pdflatex'...
Output written on ./main.pdf (2 page, 20 bytes).
LATEXMK LOG
`

            resetSpies()
            parser.log(log, 'main.tex')

            assert.ok(bibtexParserSpy.calledOnce)
            assert.ok((bibtexParserSpy.firstCall.args[0] as string).includes('This is BibTeX'))

            assert.ok(latexParserSpy.calledOnce)
            assert.ok((latexParserSpy.firstCall.args[0] as string).includes('(2 page, 20 bytes)'))
        })

        it('should trim and parse the last steps of texify log', () => {
            const log = `running pdflatex
Output written on ./main.pdf (1 page, 10 bytes).
TEXIFY LOG
running miktex-bibtex
This is BibTeX, Version 0.99d (MiKTeX 2.9)
TEXIFY LOG
running pdflatex
Output written on ./main.pdf (2 page, 20 bytes).
TEXIFY LOG
`

            resetSpies()
            parser.log(log, 'main.tex')

            assert.ok(bibtexParserSpy.calledOnce)
            assert.ok((bibtexParserSpy.firstCall.args[0] as string).includes('This is BibTeX'))

            assert.ok(latexParserSpy.calledOnce)
            assert.ok((latexParserSpy.firstCall.args[0] as string).includes('(2 page, 20 bytes)'))
        })

        it('should parse latex log with fatal error', () => {
            const log = 'Fatal error occurred, no output PDF file produced!'

            resetSpies()
            parser.log(log, 'main.tex')

            assert.ok(bibtexParserSpy.notCalled)
            assert.ok(biberParserSpy.notCalled)
            assert.ok(latexParserSpy.calledOnce)
        })

        it('should return skipped `true` if latexmk is skipped', () => {
            const log = 'Latexmk: All targets (test) are up-to-date'

            resetSpies()
            assert.ok(parser.log(log, 'main.tex'))
        })

        it('should not restore older BibTeX errors after a LaTeX-only build (#5050)', () => {
            const bibtex = sinon.spy(bibtexLogParser, 'showLog')
            const latex = sinon.spy(latexLogParser, 'showLog')
            try {
                parser.clearLog()
                parser.log('This is BibTeX, Version 0.99d\nI found no \\citation commands---while reading file main.aux', 'main.tex')
                assert.ok(bibtex.calledOnce)

                parser.clearLog()
                parser.log('Output written on main.pdf (1 page, 123 bytes).', 'main.tex')
                assert.ok(latex.calledOnce)

                for (let i = 0; i < 2; i++) {
                    parser.clearLog()
                    latex.resetHistory()
                    assert.ok(parser.log('Latexmk: All targets (main.pdf) are up-to-date', 'main.tex'))
                    assert.ok(latex.calledOnce)
                    assert.ok(bibtex.calledOnce)
                }
            } finally {
                bibtex.restore()
                latex.restore()
            }
        })

        it('should replay the latest recipe steps only for the matching root', () => {
            const bibtex = sinon.spy(bibtexLogParser, 'showLog')
            try {
                parser.clearLog()
                parser.log('This is BibTeX, Version 0.99d', 'main.tex')
                parser.log('Output written on main.pdf (1 page, 123 bytes).', 'main.tex')
                bibtex.resetHistory()
                parser.clearLog()
                parser.log('Latexmk: All targets (main.pdf) are up-to-date', 'main.tex')
                assert.ok(bibtex.calledOnce)
                parser.clearLog()
                parser.log('Latexmk: All targets (other.pdf) are up-to-date', 'other.tex')
                assert.ok(bibtex.calledOnce)
                parser.clearLog()
                parser.log('Latexmk: All targets (main.pdf) are up-to-date', 'main.tex')
                assert.ok(bibtex.calledTwice)
            } finally {
                bibtex.restore()
            }
        })

        it('should not carry logs through a skip followed by an actual build for another root', () => {
            const dvipdfmx = sinon.spy(dvipdfmxLogParser, 'showLog')
            try {
                parser.clearLog()
                parser.log('main.dvi -> main.pdf', 'main.tex')
                assert.ok(dvipdfmx.calledOnce)
                parser.clearLog()
                parser.log('Latexmk: All targets (other.pdf) are up-to-date', 'other.tex')
                parser.log('Output written on other.pdf (1 page, 123 bytes).', 'other.tex')
                parser.clearLog()
                parser.log('Latexmk: All targets (main.pdf) are up-to-date', 'main.tex')
                assert.ok(dvipdfmx.calledOnce)
            } finally {
                dvipdfmx.restore()
            }
        })

        it('should match implicit and explicit roots when replaying external builds', () => {
            const latex = sinon.spy(latexLogParser, 'showLog')
            try {
                const root = set.root('main.tex')
                parser.clearLog()
                parser.log('Output written on main.pdf (1 page, 123 bytes).')
                parser.clearLog()
                parser.log('Latexmk: All targets (main.pdf) are up-to-date', root)
                assert.ok(latex.calledTwice)

                set.root('other.tex')
                parser.clearLog()
                parser.log('Latexmk: All targets (other.pdf) are up-to-date')
                assert.ok(latex.calledTwice)
            } finally {
                latex.restore()
            }
        })

        it('should return skipped `false` if latexmk is skipped, but is after some steps', () => {
            const log = "Latexmk: applying rule 'pdflatex'...\nLatexmk: All targets (test) are up-to-date"

            resetSpies()
            assert.ok(!parser.log(log, 'main.tex'))
        })

        it('should not mark a wrapped latexmk build as skipped (#4981)', () => {
            const log = [
                "Latexmk: applying rule 'pdflatex'...",
                'This is pdfTeX, Version 3.141592653-2.6-1.40.28 (TeX Live 2025)',
                'Output written on .output/preview-refresh-reproduction-with-a-deliberately-long',
                '-document-name.pdf (1 page, 14248 bytes).',
                'Latexmk: All targets (.output/preview-refresh-reproduction-with-a-deliberately-long-document-name.pdf) are up-to-date'
            ].join('\n')

            resetSpies()
            assert.ok(!parser.log(log, 'main.tex'))
        })
    })

    describe('lw.parser->latex', () => {
        beforeEach(() => {
            set.config('message.badbox.show', 'both')
        })

        it('should parse general LaTeX errors', () => {
            const errorLogs = [
                'main.tex:12: Undefined control sequence',
                'document.cls:45: Package geometry Error: Invalid margin value',
                'main.tex:7: LaTeX Error: Missing $ inserted',
                'report.tex:102: File `input.tex\' not found',
                '! LaTeX Error: This is an error message',
                '! Package pdftex.def Error: File image.png not found',
                '! Undefined control sequence (in main.tex)',
                '! LaTeX Error: Too many }\'s',
                'main.tex:12: Package amsmath Error: Missing }',
                'document.cls:45: Class article Error: Missing mandatory argument',
                'report.tex:15: LaTeX Error: Overfull \\hbox',
                '! File `image.png\' not found',
                '! Missing $ inserted',
                '! Too many }\'s',
            ]

            for (const log of errorLogs) {
                const error = latexLogParser.parse(log, get.path('main.tex'))?.[0]
                assert.strictEqual(error?.type, 'error', log)
            }
        })

        it('should finish parsing a LaTeX error on empty line', () => {
            const errors = latexLogParser.parse('main.tex:12: Undefined control sequence\n\ndocument.cls:45: Package geometry Error: Invalid margin value', get.path('main.tex'))

            assert.strictEqual(errors.length, 2)
        })

        it('should handle multi-line LaTeX errors with line number', () => {
            const log = `! Undefined control sequence.
l.4         \\draw
                [->-=0.5] (0,0) -- (3,-2);
            `

            const error = latexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(error?.errorPosText, '        \\draw')
        })

        it('should handle multi-line LaTeX errors without line number', () => {
            const log = `! Undefined control sequence.
Test message`

            const error = latexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(error?.text, 'Undefined control sequence.\nTest message')
        })

        const badboxLogs = [
            'Overfull \\hbox (some text) in paragraph at lines 10--20',
            'Overfull \\vbox (more text) in paragraph at lines 5--15',
            'Overfull \\hbox (some text) detected at line 12',
            'Overfull \\vbox (more text) detected at line 7',
            'Overfull \\hbox (some text) has occurred while \\output is active',
            'Overfull \\vbox (more text) has occurred while \\output is active [5]',
            'Underfull \\hbox (some text) in paragraph at lines 8--18',
            'Underfull \\vbox (more text) in paragraph at lines 3--13',
            'Underfull \\hbox (some text) detected at line 11',
            'Underfull \\vbox (more text) detected at line 6',
            'Underfull \\hbox (some text) has occurred while \\output is active',
            'Underfull \\vbox (more text) has occurred while \\output is active [8]'
        ]

        it('should parse over/underfull hbox/vbox warnings', () => {
            for (const log of badboxLogs) {
                const warning = latexLogParser.parse(log, get.path('main.tex'))?.[0]
                assert.strictEqual(warning?.type, 'typesetting', log)
            }
        })

        it('should not parse bad box warnings if disabled', () => {
            set.config('message.badbox.show', 'none')

            for (const log of badboxLogs) {
                const warning = latexLogParser.parse(log, get.path('main.tex'))?.[0]
                assert.strictEqual(warning, undefined)
            }
        })

        it('should only parse overfull box warnings if set', () => {
            set.config('message.badbox.show', 'overfull')

            for (const log of badboxLogs.slice(0, badboxLogs.length / 2)) {
                const warning = latexLogParser.parse(log, get.path('main.tex'))?.[0]
                assert.strictEqual(warning?.type, 'typesetting')
            }

            for (const log of badboxLogs.slice(badboxLogs.length / 2)) {
                const warning = latexLogParser.parse(log, get.path('main.tex'))?.[0]
                assert.strictEqual(warning, undefined)
            }
        })

        it('should only parse underfull box warnings if set', () => {
            set.config('message.badbox.show', 'underfull')

            for (const log of badboxLogs.slice(0, badboxLogs.length / 2)) {
                const warning = latexLogParser.parse(log, get.path('main.tex'))?.[0]
                assert.strictEqual(warning, undefined)
            }

            for (const log of badboxLogs.slice(badboxLogs.length / 2)) {
                const warning = latexLogParser.parse(log, get.path('main.tex'))?.[0]
                assert.strictEqual(warning?.type, 'typesetting')
            }
        })

        it('should parse the line number of bad box if provided', () => {
            assert.strictEqual(latexLogParser.parse(badboxLogs[0], get.path('main.tex'))?.[0]?.line, 10)
            assert.strictEqual(latexLogParser.parse(badboxLogs[1], get.path('main.tex'))?.[0]?.line, 5)
            assert.strictEqual(latexLogParser.parse(badboxLogs[2], get.path('main.tex'))?.[0]?.line, 12)
            assert.strictEqual(latexLogParser.parse(badboxLogs[3], get.path('main.tex'))?.[0]?.line, 7)
            assert.strictEqual(latexLogParser.parse(badboxLogs[4], get.path('main.tex'))?.[0]?.line, 1)
            assert.strictEqual(latexLogParser.parse(badboxLogs[5], get.path('main.tex'))?.[0]?.line, 1)
            assert.strictEqual(latexLogParser.parse(badboxLogs[6], get.path('main.tex'))?.[0]?.line, 8)
            assert.strictEqual(latexLogParser.parse(badboxLogs[7], get.path('main.tex'))?.[0]?.line, 3)
            assert.strictEqual(latexLogParser.parse(badboxLogs[8], get.path('main.tex'))?.[0]?.line, 11)
            assert.strictEqual(latexLogParser.parse(badboxLogs[9], get.path('main.tex'))?.[0]?.line, 6)
            assert.strictEqual(latexLogParser.parse(badboxLogs[10], get.path('main.tex'))?.[0]?.line, 1)
            assert.strictEqual(latexLogParser.parse(badboxLogs[11], get.path('main.tex'))?.[0]?.line, 1)
        })

        it('should parse the page number of bad box if provided', () => {
            assert.strictEqual(latexLogParser.parse(badboxLogs[0], get.path('main.tex'))?.[0]?.text, 'Overfull \\hbox (some text)')
            assert.strictEqual(latexLogParser.parse(badboxLogs[5], get.path('main.tex'))?.[0]?.text, 'Overfull \\vbox (more text) in page 5')
            assert.strictEqual(latexLogParser.parse(badboxLogs[11], get.path('main.tex'))?.[0]?.text, 'Underfull \\vbox (more text) in page 8')
        })

        it('should go on parsing after the bad box warning even without line break', () => {
            const log = badboxLogs[5] + badboxLogs[1]
            const warnings = latexLogParser.parse(log, get.path('main.tex'))

            assert.strictEqual(warnings.length, 2)
        })

        it('should skip the first line after bad box warning', () => {
            const log = badboxLogs[0] + '\n' + badboxLogs[1]
            const warnings = latexLogParser.parse(log, get.path('main.tex'))

            assert.strictEqual(warnings.length, 1)
        })

        describe('file of a message after quoted document text', () => {
            function filesOf(lines: string[]) {
                return latexLogParser.parse(['(./main.tex (./chapter.tex', ...lines, ''].join('\n'), get.path('main.tex'))
                    .filter(entry => entry.text.startsWith('Cannot find reference'))
                    .map(entry => path.basename(entry.file))
            }
            const inChapter = 'LaTeX Warning: Reference `a\' on page 1 undefined on input line 9.'
            const inMain = 'LaTeX Warning: Reference `b\' on page 1 undefined on input line 9.'

            it('should ignore parentheses in the source line of an error', () => {
                const error = ['! Undefined control sequence.', 'l.3 The value (see \\undefinedmacro', '                                  ) is small.']
                assert.deepStrictEqual(filesOf([...error, '', inChapter, '', ')', inMain]), ['chapter.tex', 'main.tex'])
            })

            it('should ignore parentheses in the source line after a macro argument', () => {
                const error = ['./chapter.tex:3: Undefined control sequence.', '<argument> \\badmacro ', '                      ', 'l.3 \\textbf{\\badmacro}', '                      ) (a']
                assert.deepStrictEqual(filesOf([...error, '', inChapter, '', ')', inMain]), ['chapter.tex', 'main.tex'])
            })

            it('should ignore parentheses in the source line after the help text', () => {
                const error = ['! LaTeX Error: Environment foo undefined.', '', 'See the LaTeX manual or LaTeX Companion for explanation.', 'Type  H <return>  for immediate help.', ' ...                                              ', '                                                  ', 'l.3 \\begin{foo}', '               x)']
                assert.deepStrictEqual(filesOf([...error, '', inChapter, '', ')', inMain]), ['chapter.tex', 'main.tex'])
            })

            const hbox = ['Underfull \\hbox (badness 10000) in paragraph at lines 5--5', '[]\\OT1/cmr/m/n/10 An (un-break-able-', '']

            it('should ignore parentheses in the content of a box', () => {
                for (const show of ['both', 'overfull', 'underfull', 'none']) {
                    set.config('message.badbox.show', show)
                    assert.deepStrictEqual(filesOf([...hbox, inChapter, '', ')', inMain]), ['chapter.tex', 'main.tex'], show)
                }
            })

            it('should ignore parentheses in the content of an excluded box', () => {
                set.config('message.latexlog.exclude', ['^Underfull'])
                assert.deepStrictEqual(filesOf([...hbox, inChapter, '', ')', inMain]), ['chapter.tex', 'main.tex'])
            })

            it('should ignore parentheses in the content of a box reported by the output routine', () => {
                const box = ['Overfull \\hbox (50.0pt too wide) has occurred while \\output is active', '\\OT1/cmr/m/n/10 (averylonghead', '']
                for (const show of ['both', 'none']) {
                    set.config('message.badbox.show', show)
                    assert.deepStrictEqual(filesOf([...box, inChapter, '', ')', inMain]), ['chapter.tex', 'main.tex'], show)
                }
            })

            it('should ignore parentheses in a runaway argument', () => {
                const error = ['Runaway argument?', '(see a more ', '! Forbidden control sequence found while scanning use of \\q.', '<inserted text> ', '                \\par ', 'l.4 more \\outm', '               b;']
                assert.deepStrictEqual(filesOf([...error, '', inChapter, '', ')', inMain]), ['chapter.tex', 'main.tex'])
            })

            it('should parse the error after an empty runaway argument', () => {
                for (const error of ['! Paragraph ended before \\q was complete.', './main.tex:4: Paragraph ended before \\q was complete.']) {
                    const entries = latexLogParser.parse(`Runaway argument?\n${error}\n`, get.path('main.tex'))
                    assert.deepStrictEqual(entries.map(entry => entry.type), ['error'], error)
                }
            })

            it('should parse the line after document output that looks like a source line', () => {
                const entries = latexLogParser.parse('l.5 done\n! Undefined control sequence.\nl.2 \\foo\n        \n', get.path('main.tex'))
                assert.deepStrictEqual(entries.map(entry => entry.type), ['error'])
            })

            it('should parse the line after a vertical box', () => {
                for (const show of ['both', 'none']) {
                    set.config('message.badbox.show', show)
                    assert.deepStrictEqual(filesOf([inChapter, '', 'Underfull \\vbox (badness 10000) detected at line 1', ')', inMain]), ['chapter.tex', 'main.tex'], show)
                }
            })
        })

        it('should parse class/package/module/LaTeX3 warnings/infos', () => {
            const warningLogs = [
                'Class MyClass Warning: This is a warning message on input line 42.',
                'Module MyModule Warning: Something went wrong.',
                'LaTeX3 Warning: Deprecated feature used on line 10.',
            ]
            const infoLogs = [
                'Package MyPackage Info: All systems operational.',
                'LaTeX Info: Compilation successful.',
                'LaTeX3 Info: No issues found.',
            ]

            for (const log of warningLogs) {
                const warning = latexLogParser.parse(log, get.path('main.tex'))?.[0]
                assert.strictEqual(warning?.type, 'warning')
            }

            for (const log of infoLogs) {
                const info = latexLogParser.parse(log, get.path('main.tex'))?.[0]
                assert.strictEqual(info?.type, 'information')
            }
        })

        it('should parse line number of class/package/module/LaTeX3 warnings/infos', () => {
            assert.strictEqual(latexLogParser.parse('Class MyClass Warning: This is a warning message on input line 42.', get.path('main.tex'))?.[0].line, 42)
            assert.strictEqual(latexLogParser.parse('Module MyModule Warning: Something went wrong.', get.path('main.tex'))?.[0].line, 1)
        })

        it('should parse line number of class/package/module/LaTeX3 warnings/infos if appeared in the next line', () => {
            assert.strictEqual(latexLogParser.parse('Package hyperref Warning: Token not allowed in a PDF string (PDFDocEncoding):\n(hyperref)                removing `math shift\' on input line 42.', get.path('main.tex'))?.[0].line, 42)
        })

        it('should keep the line number of a package message if more lines follow', () => {
            const nextLine = 'Package hyperref Warning: Token not allowed in a PDF string (PDFDocEncoding):\n(hyperref)                removing `math shift\' on input line 42.\n(hyperref)                See the documentation.\n'
            const firstLine = 'Package caption Warning: Unused \\captionsetup[figure] on input line 42.\n(caption)                See the caption package documentation for explanation.\n'
            const error = './main.tex:42: Package keyval Error: foo undefined.\n(keyval)                See the keyval package documentation.\n'

            for (const log of [nextLine, firstLine, error]) {
                assert.strictEqual(latexLogParser.parse(log, get.path('main.tex'))?.[0].line, 42, log)
            }
        })

        it('should parse missing character warnings', () => {
            const log = 'Missing character: There is no ⫫ (U+2AEB) in font [latinmodern-math.otf]:mode=base;script=math;language=dflt;mathfontdimen=xetex;!'
            const warning = latexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(warning?.type, 'warning')
        })

        it('should report no pages of output with its message', () => {
            const log = 'No pages of output.\nTranscript written on main.log.'
            const error = latexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(error?.type, 'error')
            assert.strictEqual(error?.text, log)
        })

        it('should not throw if the log ends with no pages of output', () => {
            const log = 'No pages of output.'
            const errors = latexLogParser.parse(log, get.path('main.tex'))
            assert.strictEqual(errors.length, 1)
            assert.strictEqual(errors[0].text, log)
        })

        it('should ignore empty bibliography env warning', () => {
            const log = 'Empty `thebibliography\' environment'
            const warnings = latexLogParser.parse(log, get.path('main.tex'))
            assert.strictEqual(warnings.length, 0)
        })

        it('should parse bib entry not found warning', () => {
            const log = 'Biber warning: WARN - I didn\'t find a database entry for \'nonexisting\' (section 0)'
            const warning = latexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(warning?.type, 'warning')
            assert.strictEqual(warning?.text, 'No bib entry found for \'nonexisting\'')
        })
    })

    describe('lw.parser->bibtex', () => {
        it('should parse multi-line bibtex warning', () => {
            const log = 'Warning--duplicate entry\n--line 45 of file sample.bib'
            const warning = bibtexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(warning?.type, 'warning')
        })

        it('should parse single line bibtex warning', () => {
            const stub = lw.completion.citation.getItem as sinon.SinonStub
            stub.returns({ file: 'main.bib', position: { line: 1 } })
            const log = 'Warning--empty field in article1.bib'
            const warning = bibtexLogParser.parse(log, get.path('main.tex'))?.[0]
            stub.reset()
            assert.strictEqual(warning?.type, 'warning')
            assert.strictEqual(warning?.line, 2)
        })

        it('should parse multi-line bibtex error', () => {
            const log = 'Error---line 23 of file references.bib\nThere\'s a problem with the syntax\nI\'m skipping whatever remains of this entry'
            const error = bibtexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(error?.type, 'error')
        })

        it('should parse bad cross-reference error', () => {
            const log = 'A bad cross reference---entry "article1"\nrefers to entry "article2", which doesn\'t exist'
            const error = bibtexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(error?.type, 'error')
        })

        it('should parse multi-line macro error', () => {
            const log = 'Macro definition error\n---line 37 of file macros.bib\nUndefined macro \\cite\nI\'m skipping whatever remains of this command'
            const error = bibtexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(error?.type, 'error')
            assert.strictEqual(error?.line, 37)
        })

        it('should parse `.aux` file error', () => {
            const log = 'Error in the bibliography file---while reading file citations.aux'
            const error = bibtexLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(error?.type, 'error')
        })
    })

    describe('lw.parser->biber', () => {
        it('should log the bibtex file discovered', () => {
            const log = 'INFO - Found BibTeX data source \'ref.bib\''
            biberLogParser.parse(log, get.path('main.tex'))
            assert.hasLog('Found BibTeX file ref.bib')
        })

        it('should parse biber line error', () => {
            const log = 'ERROR - BibTeX subsystem encountered an unexpected token, line 42, missing closing brace'
            const error = biberLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(error?.type, 'error')
            assert.strictEqual(error?.line, 42)
        })

        it('should parse entry not found warning', () => {
            const log = 'WARN - I didn\'t find a database entry for \'article123\'.'
            const warning = biberLogParser.parse(log, get.path('main.tex'))?.[0]
            assert.strictEqual(warning?.type, 'warning')
        })

        it('should parse other line error', () => {
            const stub = lw.completion.citation.getItem as sinon.SinonStub
            stub.returns({ file: 'main.bib', position: { line: 1 } })
            const log = 'WARN - Duplicate entry \'article456\' found in the database.'
            const warning = biberLogParser.parse(log, get.path('main.tex'))?.[0]
            stub.reset()
            assert.strictEqual(warning?.type, 'warning')
            assert.strictEqual(warning?.line, 2)
        })
    })

    describe('lw.parser->dvipdfmx backend', () => {
        it('reads an incompatible backend from the public compile state', () => {
            const backend = sinon.stub(lw.compile, 'backend').get(() => 'pdftex')

            try {
                const entries = dvipdfmxLogParser.parse('main.dvi -> main.pdf', get.path('main.tex'))
                assert.ok(entries.some(entry => entry.text.includes('Detected l3backend driver: `pdftex')))
            } finally {
                backend.restore()
            }
        })

        it('does not report compatible public compile backends', () => {
            const backend = sinon.stub(lw.compile, 'backend').get(() => 'dvipdfmx')

            try {
                const entries = dvipdfmxLogParser.parse('main.dvi -> main.pdf', get.path('main.tex'))
                assert.ok(entries.every(entry => !entry.text.includes('Detected l3backend driver')))
            } finally {
                backend.restore()
            }
        })
    })
})
