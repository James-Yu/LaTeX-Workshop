import * as vscode from 'vscode'
import * as path from 'path'
import * as sinon from 'sinon'
import { assert, get, mock, set } from '../utils'
import { lw } from '../../../src/lw'
import { getWorkingFolder, replaceArgumentPlaceholders, stripCommentsAndVerbatim } from '../../../src/utils/utils'

describe(path.basename(__filename).split('.')[0] + ':', () => {
    const fixture = get.fixture(__filename)

    before(() => {
        mock.init(lw)
    })

    after(() => {
        sinon.restore()
    })

    describe('lw.utils->getWorkingFolder', () => {
        let rootFile: string
        let workspaceDir: string
        let getWorkspaceFolderStub: sinon.SinonStub | undefined

        beforeEach(() => {
            workspaceDir = get.path()
            rootFile = get.path(fixture, 'main.tex')
            getWorkspaceFolderStub = undefined
        })

        afterEach(() => {
            getWorkspaceFolderStub?.restore()
        })

        it('should return the root directory when `latex.build.fromFolder` is empty', () => {
            set.config('latex.build.fromFolder', '')

            const workingFolder = getWorkingFolder(rootFile)

            assert.pathStrictEqual(workingFolder, path.dirname(rootFile))
        })

        it('should resolve `latex.build.fromFolder` from workspace directory', () => {
            const workspaceFolder: vscode.WorkspaceFolder = {
                uri: vscode.Uri.file(workspaceDir),
                name: path.basename(workspaceDir),
                index: 0
            }
            getWorkspaceFolderStub = sinon.stub(vscode.workspace, 'getWorkspaceFolder').returns(workspaceFolder)
            set.config('latex.build.fromFolder', 'test/units')

            const workingFolder = getWorkingFolder(rootFile)

            assert.pathStrictEqual(workingFolder, path.resolve(workspaceDir, 'test', 'units'))
        })

        it('should resolve `latex.build.fromFolder` from root directory when no workspace is found', () => {
            getWorkspaceFolderStub = sinon.stub(vscode.workspace, 'getWorkspaceFolder').returns(undefined)
            set.config('latex.build.fromFolder', 'build')

            const workingFolder = getWorkingFolder(rootFile)

            assert.pathStrictEqual(workingFolder, path.resolve(path.dirname(rootFile), 'build'))
        })
    })

    describe('lw.utils->replaceArgumentPlaceholders', () => {
		let workspaceDir: string
		let rootFile: string
		let tmpDir: string
		let workspaceFoldersStub: sinon.SinonStub
		let getWorkspaceFolderStub: sinon.SinonStub

		const placeholdersReplacedOnce = new Set([
			'%RELATIVE_DIR%',
			'%RELATIVE_DOC%',
			'%RELATIVE_CWD_DIR%',
			'%RELATIVE_CWD_DOC%'
		])

		function toPosix(filePath: string): string {
			return filePath.split(path.sep).join('/')
		}

		function buildExpectedValues(inputRootFile: string, inputWorkspaceDir: string, inputTmpDir: string, docker: boolean): Record<string, string> {
			const rootFileParsed = path.parse(inputRootFile)
			const docfile = rootFileParsed.name
			const docfileExt = rootFileParsed.base
			const dirW32 = path.normalize(rootFileParsed.dir)
			const dir = toPosix(dirW32)
			const docW32 = path.join(dirW32, docfile)
			const doc = toPosix(docW32)
			const docExtW32 = path.join(dirW32, docfileExt)
			const docExt = toPosix(docExtW32)
			const relativeWorkspaceDir = toPosix(path.relative(inputWorkspaceDir, dir))
			const relativeWorkspaceDoc = toPosix(path.relative(inputWorkspaceDir, doc))
			const workingFolder = path.resolve(inputWorkspaceDir, 'test', 'units')
			const relativeWorkingDir = toPosix(path.relative(workingFolder, dir))
			const relativeWorkingDoc = toPosix(path.relative(workingFolder, doc))

			const outDirW32 = path.normalize(docker ? './out' : `${dir}/out`)
			const outDir = toPosix(outDirW32)

			return {
				'%DOC%': docker ? docfile : doc,
				'%DOC_W32%': docker ? docfile : docW32,
				'%DOC_EXT%': docker ? docfileExt : docExt,
				'%DOC_EXT_W32%': docker ? docfileExt : docExtW32,
				'%DOCFILE_EXT%': docfileExt,
				'%DOCFILE%': docfile,
				'%DIR%': docker ? './' : dir,
				'%DIR_W32%': docker ? './' : dirW32,
				'%TMPDIR%': inputTmpDir,
				'%WORKSPACE_FOLDER%': docker ? './' : toPosix(inputWorkspaceDir),
				'%RELATIVE_DIR%': docker ? './' : relativeWorkspaceDir,
				'%RELATIVE_DOC%': docker ? docfile : relativeWorkspaceDoc,
				'%RELATIVE_CWD_DIR%': docker ? './' : relativeWorkingDir,
				'%RELATIVE_CWD_DOC%': docker ? docfile : relativeWorkingDoc,
				'%OUTDIR%': outDir,
				'%OUTDIR_W32%': outDirW32,
				'%AUXDIR%': `${outDir}/aux`
			}
		}

		function assertOccurrenceKinds(replacer: (arg: string) => string, placeholder: string, expectedValue: string) {
			assert.strictEqual(replacer(`${placeholder}-tail`), `${expectedValue}-tail`)
			assert.strictEqual(replacer(`head-${placeholder}-tail`), `head-${expectedValue}-tail`)
			assert.strictEqual(replacer(`head-${placeholder}`), `head-${expectedValue}`)

			const repeatedInput = `${placeholder}|${placeholder}|${placeholder}`
			const repeatedExpected = placeholdersReplacedOnce.has(placeholder)
				? `${expectedValue}|${placeholder}|${placeholder}`
				: `${expectedValue}|${expectedValue}|${expectedValue}`
			assert.strictEqual(replacer(repeatedInput), repeatedExpected)
		}

		function setupWorkspaceStubs(inputWorkspaceDir: string) {
			const workspaceFolder: vscode.WorkspaceFolder = {
				uri: vscode.Uri.file(inputWorkspaceDir),
				name: path.basename(inputWorkspaceDir),
				index: 0
			}
			const workspaceFoldersStubLocal = sinon.stub(vscode.workspace, 'workspaceFolders').value([workspaceFolder])
			const getWorkspaceFolderStubLocal = sinon.stub(vscode.workspace, 'getWorkspaceFolder').returns(workspaceFolder)

			return { workspaceFoldersStub: workspaceFoldersStubLocal, getWorkspaceFolderStub: getWorkspaceFolderStubLocal }
		}

		beforeEach(() => {
			workspaceDir = get.path()
			rootFile = get.path(fixture, 'main.tex')
			tmpDir = path.resolve(workspaceDir, 'tmp')
			;({ workspaceFoldersStub, getWorkspaceFolderStub } = setupWorkspaceStubs(workspaceDir))

			set.config('latex.build.fromFolder', 'test/units')
			set.config('latex.outDir', '%DIR%/out')
			set.config('latex.auxDir', '%OUTDIR%/aux')
		})

		afterEach(() => {
			workspaceFoldersStub.restore()
			getWorkspaceFolderStub.restore()
		})

		it('should replace each placeholder individually in non-docker mode for all occurrence kinds', () => {
			set.config('docker.enabled', false)

			const replacer = replaceArgumentPlaceholders(rootFile, tmpDir)
			const expectedValues = buildExpectedValues(rootFile, workspaceDir, tmpDir, false)

			for (const [placeholder, expected] of Object.entries(expectedValues)) {
				assertOccurrenceKinds(replacer, placeholder, expected)
			}
		})

		it('should replace each placeholder individually in docker mode for all occurrence kinds', () => {
			set.config('docker.enabled', true)

			const replacer = replaceArgumentPlaceholders(rootFile, tmpDir)
			const expectedValues = buildExpectedValues(rootFile, workspaceDir, tmpDir, true)

			for (const [placeholder, expected] of Object.entries(expectedValues)) {
				assertOccurrenceKinds(replacer, placeholder, expected)
			}
		})

		it('should replace mixed placeholders in one argument', () => {
			set.config('docker.enabled', false)

			const replacer = replaceArgumentPlaceholders(rootFile, tmpDir)
			const expectedValues = buildExpectedValues(rootFile, workspaceDir, tmpDir, false)
			const argument = [
				'ROOT=%DOCFILE_EXT%',
				'PATH=%DOC%',
				'OUT=%OUTDIR%',
				'AUX=%AUXDIR%',
				'REL=%RELATIVE_DOC%',
				'CWD=%RELATIVE_CWD_DOC%',
				'TMP=%TMPDIR%'
			].join(';')

			const replaced = replacer(argument)

			assert.strictEqual(
				replaced,
				[
					`ROOT=${expectedValues['%DOCFILE_EXT%']}`,
					`PATH=${expectedValues['%DOC%']}`,
					`OUT=${expectedValues['%OUTDIR%']}`,
					`AUX=${expectedValues['%AUXDIR%']}`,
					`REL=${expectedValues['%RELATIVE_DOC%']}`,
					`CWD=${expectedValues['%RELATIVE_CWD_DOC%']}`,
					`TMP=${expectedValues['%TMPDIR%']}`
				].join(';')
			)
		})
	})

    describe('lw.utils->stripCommentsAndVerbatim', () => {
        it('should keep the line and column of the text after verbatim content', () => {
            const text = ['a \\begin{verbatim}', '100% x', '\\end{verbatim} b % c', '\\verb|%| d', '\\begin{minted}%\\end{minted} e']
            const stripped = ['a ', '', ' '.repeat(14) + ' b ', ' '.repeat(8) + ' d', ' '.repeat(27) + ' e']
            for (const eol of ['\n', '\r\n']) {
                assert.strictEqual(stripCommentsAndVerbatim(text.join(eol)), stripped.join(eol))
            }
        })

        it('should replace uppercase and starred verbatim environments', () => {
            assert.strictEqual(stripCommentsAndVerbatim('\\begin{Verbatim}\n%\n\\end{Verbatim}a'), '\n\n' + ' '.repeat(14) + 'a')
            assert.strictEqual(stripCommentsAndVerbatim('\\begin{verbatim*}\\end{verbatim}\n\\end{verbatim*}a'), '\n' + ' '.repeat(15) + 'a')
        })

        it('should replace starred inline verbatim', () => {
            assert.strictEqual(stripCommentsAndVerbatim('\\verb*|%| a'), ' '.repeat(9) + ' a')
            assert.strictEqual(stripCommentsAndVerbatim('\\verb**%* a'), ' '.repeat(9) + ' a')
        })

        it('should not treat the star of `\\verb*` as its delimiter', () => {
            assert.strictEqual(stripCommentsAndVerbatim('\\let\\oldverb\\verb* % * \\end{document}'), '\\let\\oldverb\\verb* ')
            assert.strictEqual(stripCommentsAndVerbatim('\\verb* % * \\section{B}'), '\\verb* ')
            assert.strictEqual(stripCommentsAndVerbatim('\\def\\x{\\verb* } % * \\section{B}'), '\\def\\x{\\verb* } ')
            assert.strictEqual(stripCommentsAndVerbatim('\\verb*|unclosed % * \\section*{B}'), '\\verb*|unclosed ')
        })

        it('should ignore verbatim commands inside comments', () => {
            assert.strictEqual(stripCommentsAndVerbatim('a % \\verb|\nb | c'), 'a \nb | c')
            assert.strictEqual(stripCommentsAndVerbatim('% \\begin{verbatim}\na\n% \\end{verbatim}'), '\na\n')
        })

        it('should handle escaped backslashes and percent signs', () => {
            assert.strictEqual(stripCommentsAndVerbatim('\\% a \\\\% b'), '\\% a \\\\')
            assert.strictEqual(stripCommentsAndVerbatim('\\\\verb|%|'), '\\\\verb|')
            assert.strictEqual(stripCommentsAndVerbatim('\\\\begin{verbatim}%\n\\end{verbatim}'), '\\\\begin{verbatim}\n\\end{verbatim}')
        })

        it('should keep percent-encoded characters with uppercase hexadecimal digits only', () => {
            assert.strictEqual(stripCommentsAndVerbatim('a%20b%A0c'), 'a%20b%A0c')
            assert.strictEqual(stripCommentsAndVerbatim('a%a0b'), 'a')
        })

        it('should not treat white spaces after `\\verb` as its delimiter', () => {
            assert.strictEqual(stripCommentsAndVerbatim('\\let\\oldverb\\verb % keep \\input{a}'), '\\let\\oldverb\\verb ')
            for (const text of ['\\let\\oldverb\\verb \\newcommand{\\foo}{bar}', '\\let\\oldverb\\verb\n\\section{A}\n']) {
                assert.strictEqual(stripCommentsAndVerbatim(text), text)
            }
        })

        it('should only strip comments and inline verbatim without `latex.verbatimEnvs`', () => {
            for (const envs of [[], [''], undefined]) {
                set.config('latex.verbatimEnvs', envs)
                assert.strictEqual(stripCommentsAndVerbatim('\\section{A} \\verb|%| b % c'), '\\section{A} ' + ' '.repeat(8) + ' b ')
                assert.strictEqual(stripCommentsAndVerbatim('\\begin{}a\\end{}'), '\\begin{}a\\end{}')
            }
        })
    })
})
