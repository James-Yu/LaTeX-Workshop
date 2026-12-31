import * as vscode from 'vscode'
import os from 'os'
import * as path from 'path'
import * as sinon from 'sinon'
import * as utils from '../../../src/utils/utils'
import { assert, get, mock, set } from '../utils'
import { lw } from '../../../src/lw'
import { initialize } from '../../../src/core/file'

describe(path.basename(__filename).split('.')[0] + ':', () => {
    const fixture = get.fixture(__filename)

    before(() => {
        mock.init(lw)
    })

    after(() => {
        sinon.restore()
    })

    describe('lw.file.createTmpDir', () => {
        it('should create temporary directories', () => {
            assert.ok(path.isAbsolute(lw.file.tmpDirPath), lw.file.tmpDirPath)
        })

        it('should create different temporary directories', () => {
            const tmpDir1 = lw.file.tmpDirPath
            initialize()

            assert.notStrictEqual(tmpDir1, lw.file.tmpDirPath)
        })

        function forbiddenTemp(chars: string[], expectedMessage: string) {
            const tmpNames = ['TMP', 'TEMP', 'TMPDIR']
            const originalValues = new Map(tmpNames.map(name => [name, process.env[name]]))
            chars.forEach(char => {
                const showErrorStub = sinon.stub(vscode.window, 'showErrorMessage').resolves(undefined)
                tmpNames.forEach(envvar => process.env[envvar] = `\\Test ${char}`)
                try {
                    assert.throws(() => initialize(), Error)
                    sinon.assert.calledWith(showErrorStub, sinon.match(expectedMessage))
                } finally {
                    showErrorStub.restore()
                    tmpNames.forEach(envvar => {
                        const original = originalValues.get(envvar)
                        if (original === undefined) {
                            delete process.env[envvar]
                        } else {
                            process.env[envvar] = original
                        }
                    })
                }
            })
        }

        it('should alert temporary directory name with quotes', () => {
            forbiddenTemp(['\'', '"'], 'The path of tmpdir cannot include single quotes and double quotes')
        })

        it('should alert temporary directory name with forbidden characters', () => {
            forbiddenTemp(['/'], 'Error during making tmpdir to build TeX files')
        })
    })

    describe('lw.file.getAuxDir', () => {
        it('should get aux directory from root', () => {
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(), lw.root.dir.path)
        })

        it('should get aux directory without root or input latex', () => {
            assert.pathStrictEqual(lw.file.getAuxDir(), './')
        })

        it('should get aux directory with an input latex', () => {
            const rootDir = get.path(fixture)
            const texPath = get.path(fixture, 'main.tex')

            assert.pathStrictEqual(lw.file.getAuxDir(texPath), rootDir)
        })

        it('should get aux directory with an input latex over the root', () => {
            const rootDir = get.path(fixture)
            const texPath = get.path(fixture, 'main.tex')

            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(texPath), rootDir)
        })

        it('should get aux directory with absolute `latex.outDir` and root', () => {
            set.config('latex.auxDir', '%OUTDIR%')
            set.config('latex.outDir', '/aux')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(), '/aux')
        })

        it('should get different aux and out directories', () => {
            set.config('latex.auxDir', './aux')
            set.config('latex.outDir', '/out')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(), 'aux')
        })


        it('should get aux directory with relative `latex.auxDir` and root', () => {
            set.config('latex.auxDir', 'aux')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(), 'aux')
        })

        it('should get aux directory with relative `latex.auxDir` with leading `./` and root', () => {
            set.config('latex.auxDir', './aux')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(), 'aux')
        })

        it('should get aux directory with relative `latex.auxDir`, root, and an input latex', () => {
            const texPath = get.path(fixture, 'main.tex')

            set.config('latex.auxDir', 'aux')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(texPath), 'aux')
        })

        it('should get aux directory with placeholder in `latex.auxDir` and root', () => {
            set.config('latex.auxDir', '%DIR%')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(), lw.root.dir.path)
        })

        it('should get aux directory with placeholder in `latex.auxDir`, root, and an input latex', () => {
            const rootDir = get.path(fixture)
            const texPath = get.path(fixture, 'main.tex')

            set.config('latex.auxDir', '%DIR%')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(texPath), rootDir)
        })

        it('should get aux directory from last compilation if `latex.auxDir` is `%OUTDIR%`', () => {
            set.config('latex.auxDir', '%OUTDIR%')
            set.root(fixture, 'main.tex')
            lw.file.setTeXDirs(lw.root.file.path ?? '', undefined, '/aux')
            assert.pathStrictEqual(lw.file.getAuxDir(), '/aux')
        })

        it('should ignore aux directory from last compilation if `latex.auxDir` is not `%OUTDIR%`', () => {
            set.config('latex.auxDir', '/aux')
            set.root(fixture, 'main.tex')
            lw.file.setTeXDirs(lw.root.file.path ?? '', undefined, '/trap')
            assert.pathStrictEqual(lw.file.getAuxDir(), '/aux')
        })

        it('should ignore aux directory from last compilation if no `auxdir` is recorded', () => {
            set.config('latex.auxDir', '%OUTDIR%')
            set.root(fixture, 'main.tex')
            lw.file.setTeXDirs(lw.root.file.path ?? '')
            assert.pathStrictEqual(lw.file.getAuxDir(), lw.root.dir.path)
        })

        it('should handle empty `latex.auxDir` correctly', () => {
            set.config('latex.auxDir', '')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(), './')
        })

        it('should handle absolute `latex.auxDir` with trailing slashes correctly', () => {
            set.config('latex.auxDir', '/aux/')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(), '/aux')
        })

        it('should handle relative `latex.auxDir` with trailing slashes correctly', () => {
            set.config('latex.auxDir', 'aux/')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getAuxDir(), 'aux')
        })

        it('should normalize aux directory paths correctly on Windows', () => {
            if (os.platform() === 'win32') {
                assert.pathStrictEqual(lw.file.getAuxDir('c:\\path\\to\\file.tex'), 'c:/path/to')
            }
        })

    })

    describe('lw.file.setTeXDirs', () => {
        it('should append the .tex extension before recording build directories', () => {
            const texPathWithoutExt = get.path(fixture, 'generated')
            set.config('latex.outDir', '%DIR%')

            lw.file.setTeXDirs(texPathWithoutExt, '/generated-output')

            assert.pathStrictEqual(lw.file.getOutDir(`${texPathWithoutExt}.tex`), '/generated-output')
        })
    })

    describe('lw.file.getOutDir', () => {
        it('should get output directory from root', () => {
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(), lw.root.dir.path)
        })

        it('should get output directory without root or input latex', () => {
            assert.pathStrictEqual(lw.file.getOutDir(), './')
        })

        it('should get output directory with an input latex', () => {
            const rootDir = get.path(fixture)
            const texPath = get.path(fixture, 'main.tex')

            assert.pathStrictEqual(lw.file.getOutDir(texPath), rootDir)
        })

        it('should get output directory with an input latex over the root', () => {
            const rootDir = get.path(fixture)
            const texPath = get.path(fixture, 'main.tex')

            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(texPath), rootDir)
        })

        it('should get output directory with absolute `latex.outDir` and root', () => {
            set.config('latex.outDir', '/output')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(), '/output')
        })

        it('should get output directory with relative `latex.outDir` and root', () => {
            set.config('latex.outDir', 'output')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(), 'output')
        })

        it('should get output directory with relative `latex.outDir` with leading `./` and root', () => {
            set.config('latex.outDir', './output')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(), 'output')
        })

        it('should get output directory with relative `latex.outDir`, root, and an input latex', () => {
            const texPath = get.path(fixture, 'main.tex')

            set.config('latex.outDir', 'output')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(texPath), 'output')
        })

        it('should get output directory with placeholder in `latex.outDir` and root', () => {
            set.config('latex.outDir', '%DIR%')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(), lw.root.dir.path)
        })

        it('should get output directory with placeholder in `latex.outDir`, root, and an input latex', () => {
            const rootDir = get.path(fixture)
            const texPath = get.path(fixture, 'main.tex')

            set.config('latex.outDir', '%DIR%')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(texPath), rootDir)
        })

        it('should get output directory from last compilation if `latex.outDir` is `%DIR%`', () => {
            set.config('latex.outDir', '%DIR%')
            set.root(fixture, 'main.tex')
            lw.file.setTeXDirs(lw.root.file.path ?? '', '/output')
            assert.pathStrictEqual(lw.file.getOutDir(), '/output')
        })

        it('should ignore output directory from last compilation if `latex.outDir` is not `%DIR%`', () => {
            set.config('latex.outDir', '/output')
            set.root(fixture, 'main.tex')
            lw.file.setTeXDirs(lw.root.file.path ?? '', '/trap')
            assert.pathStrictEqual(lw.file.getOutDir(), '/output')
        })

        it('should ignore output directory from last compilation if no `outdir` is recorded', () => {
            set.config('latex.outDir', '%DIR%')
            set.root(fixture, 'main.tex')
            lw.file.setTeXDirs(lw.root.file.path ?? '')
            assert.pathStrictEqual(lw.file.getOutDir(), lw.root.dir.path)
        })

        it('should handle empty `latex.outDir` correctly', () => {
            set.config('latex.outDir', '')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(), './')
        })

        it('should handle absolute `latex.outDir` with trailing slashes correctly', () => {
            set.config('latex.outDir', '/output/')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(), '/output')
        })

        it('should handle relative `latex.outDir` with trailing slashes correctly', () => {
            set.config('latex.outDir', 'output/')
            set.root(fixture, 'main.tex')
            assert.pathStrictEqual(lw.file.getOutDir(), 'output')
        })

        it('should normalize output directory paths correctly on Windows', () => {
            if (os.platform() === 'win32') {
                assert.pathStrictEqual(lw.file.getOutDir('c:\\path\\to\\file.tex'), 'c:/path/to')
            }
        })

    })

    describe('lw.file.getFlsPath', () => {
        it('should return the correct path when .fls exists in the output directory', async () => {
            const texPath = get.path(fixture, 'main.tex')
            const flsPath = get.path(fixture, 'main.fls')

            assert.pathStrictEqual(await lw.file.getFlsPath(texPath), flsPath)
        })

        it('should return undefined when .fls does not exist in the output directory', async () => {
            const nonPath = get.path(fixture, 'nonexistent.tex')

            assert.pathStrictEqual(await lw.file.getFlsPath(nonPath), undefined)
        })

        it('should respect custom output directory when config is set', async () => {
            const texPath = get.path(fixture, 'main.tex')
            const flsPath = get.path(fixture, 'output', 'main.fls')

            set.config('latex.outDir', 'output')
            assert.pathStrictEqual(await lw.file.getFlsPath(texPath), flsPath)
        })

        it('should handle when `auxdir` is available in last compilation', async () => {
            const texPathAnother = get.path(fixture, 'another.tex')
            const flsPath = get.path(fixture, 'auxfiles', 'another.fls')

            set.root(fixture, 'another.tex')
            lw.file.setTeXDirs(lw.root.file.path ?? '', undefined, 'auxfiles')
            assert.pathStrictEqual(await lw.file.getFlsPath(texPathAnother), flsPath)
        })

        it('should handle when `auxdir` is missing in last compilation', async () => {
            const texPath = get.path(fixture, 'main.tex')
            const flsPath = get.path(fixture, 'output', 'main.fls')

            set.root(fixture, 'main.tex')
            lw.file.setTeXDirs(lw.root.file.path ?? '', './output')
            assert.pathStrictEqual(await lw.file.getFlsPath(texPath), flsPath)
        })

        it('should handle when `auxdir` is available in last compilation, but another .fls file in the output folder has higher priority', async () => {
            const texPath = get.path(fixture, 'main.tex')
            const flsPath = get.path(fixture, 'main.fls')

            set.root(fixture, 'main.tex')
            lw.file.setTeXDirs(lw.root.file.path ?? '', undefined, 'auxfiles')
            assert.pathStrictEqual(await lw.file.getFlsPath(texPath), flsPath)
        })

        it('should keep the dots in the file name', async () => {
            const texPath = get.path(fixture, 'paper.v2.tex')
            const flsPath = get.path(fixture, 'paper.v2.fls')

            assert.pathStrictEqual(await lw.file.getFlsPath(texPath), flsPath)
        })

        it('should keep the dots in `latex.jobname`', async () => {
            const texPath = get.path(fixture, 'main.tex')
            const flsPath = get.path(fixture, 'output', 'paper.v3.fls')

            set.config('latex.jobname', 'paper.v3')
            set.config('latex.outDir', 'output')
            assert.pathStrictEqual(await lw.file.getFlsPath(texPath), flsPath)
        })
    })

    describe('lw.file.getBibPath', () => {
        it('should correctly find BibTeX files', async () => {
            set.root(fixture, 'main.tex')
            const rootDir = lw.root.dir.path ?? ''
            const result = await lw.file.getBibPath('main.bib', rootDir, rootDir)
            assert.listStrictEqual(result, [
                path.resolve(lw.root.dir.path ?? '', 'main.bib')
            ])
        })

        it('should correctly find BibTeX files in basedir', async () => {
            set.root(fixture, 'main.tex')
            const rootDir = lw.root.dir.path ?? ''
            const result = await lw.file.getBibPath('sub.bib', rootDir, path.resolve(rootDir, 'subdir'))
            assert.listStrictEqual(result, [
                path.resolve(lw.root.dir.path ?? '', 'subdir', 'sub.bib')
            ])
        })

        it('should correctly find BibTeX files in `latex.bibDirs`', async () => {
            set.root(fixture, 'main.tex')
            set.config('latex.bibDirs', [ path.resolve(lw.root.dir.path ?? '', 'subdir') ])
            const rootDir = lw.root.dir.path ?? ''
            const result = await lw.file.getBibPath('sub.bib', rootDir, rootDir)
            assert.listStrictEqual(result, [
                path.resolve(lw.root.dir.path ?? '', 'subdir', 'sub.bib')
            ])
        })

        it('should search the explicit owner root before the source base and configured directories', async () => {
            set.root(fixture, 'main.tex')
            set.config('latex.bibDirs', ['/configured/bibliography'])
            const resolveStub = sinon.stub(utils, 'resolveFile').resolves('/owner/references.bib')

            const result = await lw.file.getBibPath('references', '/owner', '/source')
            resolveStub.restore()

            sinon.assert.calledOnceWithExactly(
                resolveStub,
                ['/owner', '/source', '/configured/bibliography'],
                'references',
                '.bib'
            )
            assert.deepStrictEqual(result, ['/owner/references.bib'])
        })

        it('should return an empty array when no BibTeX file is found', async () => {
            set.root(fixture, 'main.tex')
            set.config('latex.bibDirs', [ path.resolve(lw.root.dir.path ?? '', 'subdir') ])
            const rootDir = lw.root.dir.path ?? ''
            const result = await lw.file.getBibPath('nonexistent.bib', rootDir, path.resolve(rootDir, 'output'))
            assert.listStrictEqual(result, [ ])
        })

        it('should correctly handle wildcard in BibTeX file name', async () => {
            set.root(fixture, 'main.tex')
            const rootDir = lw.root.dir.path ?? ''
            const result = await lw.file.getBibPath('*.bib', rootDir, rootDir)
            assert.listStrictEqual(result, [
                path.resolve(lw.root.dir.path ?? '', 'main.bib'),
                path.resolve(lw.root.dir.path ?? '', 'another.bib')
            ])
        })

        it('should handle case when kpsewhich is disabled and BibTeX file not found', async () => {
            const stub = sinon.stub(lw.external, 'sync').returns({ pid: 0, status: 0, stdout: get.path(fixture, 'nonexistent.bib'), output: [''], stderr: '', signal: 'SIGTERM' })
            set.config('kpsewhich.bibtex.enabled', false)
            set.root(fixture, 'main.tex')
            const rootDir = lw.root.dir.path ?? ''
            const result = await lw.file.getBibPath('nonexistent.bib', rootDir, rootDir)
            stub.restore()
            assert.listStrictEqual(result, [ ])
        })

        it('should handle case when kpsewhich is enabled and BibTeX file not found', async () => {
            const nonPath = get.path(fixture, 'nonexistent.bib')

            const stub = sinon.stub(lw.external, 'sync').returns({ pid: 0, status: 0, stdout: get.path(fixture, 'nonexistent.bib'), output: [''], stderr: '', signal: 'SIGTERM' })
            set.config('kpsewhich.bibtex.enabled', true)
            set.root(fixture, 'main.tex')
            const rootDir = lw.root.dir.path ?? ''
            const result = await lw.file.getBibPath('nonexistent.bib', rootDir, rootDir)
            stub.restore()
            assert.listStrictEqual(result, [ nonPath ])
        })

        it('should return an empty array when kpsewhich is enabled but file is not found', async () => {
            const stub = sinon.stub(lw.external, 'sync').returns({ pid: 0, status: 0, stdout: '', output: [''], stderr: '', signal: 'SIGTERM' })
            set.config('kpsewhich.bibtex.enabled', true)
            set.root(fixture, 'main.tex')
            const rootDir = lw.root.dir.path ?? ''
            const result = await lw.file.getBibPath('another-nonexistent.bib', rootDir, rootDir)
            stub.restore()
            assert.listStrictEqual(result, [ ])
        })

        it('should run the kpsewhich fallback from the explicit owner root', async () => {
            set.root(fixture, 'main.tex')
            set.config('kpsewhich.bibtex.enabled', true)
            const ownerRoot = path.resolve('/owner')
            const sourceBase = path.resolve('/source')
            const resolveStub = sinon.stub(utils, 'resolveFile').resolves(undefined)
            const syncStub = sinon.stub(lw.external, 'sync').returns({
                pid: 0,
                status: 0,
                stdout: 'explicit-owner.bib',
                output: [''],
                stderr: '',
                signal: 'SIGTERM'
            })

            const result = await lw.file.getBibPath('explicit-owner', ownerRoot, sourceBase)
            resolveStub.restore()
            syncStub.restore()

            sinon.assert.calledOnceWithExactly(
                syncStub,
                sinon.match.string,
                ['-format=.bib', 'explicit-owner'],
                {cwd: ownerRoot}
            )
            assert.deepStrictEqual(result, [path.resolve(ownerRoot, 'explicit-owner.bib')])
        })
    })

    describe('lw.file.getLangId', () => {
        it('should return "latex" for .tex files', () => {
            assert.strictEqual(lw.file.getLangId('example.tex'), 'latex')
        })

        it('should return "pweave" for Pweave extensions', () => {
            assert.strictEqual(lw.file.getLangId('example.pnw'), 'pweave')
            assert.strictEqual(lw.file.getLangId('example.ptexw'), 'pweave')
        })

        it('should return "jlweave" for JLweave extensions', () => {
            assert.strictEqual(lw.file.getLangId('example.jnw'), 'jlweave')
            assert.strictEqual(lw.file.getLangId('example.jtexw'), 'jlweave')
        })

        it('should return "rsweave" for RSweave extensions', () => {
            assert.strictEqual(lw.file.getLangId('example.rnw'), 'rsweave')
            assert.strictEqual(lw.file.getLangId('example.Rnw'), 'rsweave')
            assert.strictEqual(lw.file.getLangId('example.rtex'), 'rsweave')
            assert.strictEqual(lw.file.getLangId('example.Rtex'), 'rsweave')
            assert.strictEqual(lw.file.getLangId('example.snw'), 'rsweave')
            assert.strictEqual(lw.file.getLangId('example.Snw'), 'rsweave')
        })

        it('should return "doctex" for .dtx files', () => {
            assert.strictEqual(lw.file.getLangId('example.dtx'), 'doctex')
        })

        it('should return undefined for unknown file extensions', () => {
            assert.strictEqual(lw.file.getLangId('example.unknown'), undefined)
        })

        it('should handle mixed case file extensions correctly', () => {
            assert.strictEqual(lw.file.getLangId('example.TeX'), 'latex')
        })

        it('should handle paths with folders correctly', () => {
            assert.strictEqual(lw.file.getLangId('folder/example.tex'), 'latex')
        })
    })

    describe('lw.file.getJobname', () => {
        it('should return the jobname if present in configuration', () => {
            const texPath = get.path(fixture, 'main.tex')

            set.config('latex.jobname', 'myJob')
            assert.strictEqual(lw.file.getJobname(texPath), 'myJob')
        })

        it('should return the name of the input texPath if jobname is empty', () => {
            const texPath = get.path(fixture, 'main.tex')

            set.config('latex.jobname', '')
            const expectedJobname = path.parse(texPath).name
            assert.strictEqual(lw.file.getJobname(texPath), expectedJobname)
        })

        it('should return the name of the input texPath if configuration is not set', () => {
            const texPath = get.path(fixture, 'main.tex')

            set.config('latex.jobname', undefined) // Ensuring the jobname is not set
            const expectedJobname = path.parse(texPath).name
            assert.strictEqual(lw.file.getJobname(texPath), expectedJobname)
        })
    })

    describe('lw.file.getPdfPath', () => {
        it('should return the correct PDF path when outDir is empty', () => {
            set.config('latex.outDir', '')
            set.root(fixture, 'main.tex')
            const texpath = lw.root.file.path ?? ''
            assert.pathStrictEqual(lw.file.getPdfPath(texpath), texpath.replaceAll('.tex', '.pdf'))
        })

        it('should return the correct PDF path when outDir is specified', () => {
            set.config('latex.outDir', 'output')
            set.root(fixture, 'main.tex')
            const texpath = lw.root.file.path ?? ''
            assert.pathStrictEqual(lw.file.getPdfPath(texpath), texpath.replaceAll('main.tex', 'output/main.pdf'))
        })

        it('should handle spaces in file paths correctly', () => {
            set.root(fixture, 'document with spaces.tex')
            const texpath = lw.root.file.path ?? ''
            assert.pathStrictEqual(lw.file.getPdfPath(texpath), texpath.replaceAll('.tex', '.pdf'))
        })

        it('should handle special characters in file names correctly', () => {
            set.root(fixture, 'special_!@#$%^&*()-_=+[ ]{}\'`~,.<>?.tex')
            const texpath = lw.root.file.path ?? ''
            assert.pathStrictEqual(lw.file.getPdfPath(texpath), texpath.replaceAll('.tex', '.pdf'))
        })
    })

    describe('lw.file.hasTeXExt', () => {
        it('should return true for supported TeX extensions', () => {
            assert.ok(lw.file.hasTeXExt('.tex'))
            assert.ok(lw.file.hasTeXExt('.rnw'))
            assert.ok(lw.file.hasTeXExt('.jnw'))
            assert.ok(lw.file.hasTeXExt('.pnw'))
        })

        it('should return false for unsupported extensions', () => {
            assert.ok(!lw.file.hasTeXExt('.cls'))
            assert.ok(!lw.file.hasTeXExt('.sty'))
            assert.ok(!lw.file.hasTeXExt('.txt'))
        })

        it('should return true for extensions defined in `latex.extraExts`', async () => {
            await set.codeConfig('latex.extraExts', ['.txt'])
            assert.ok(lw.file.hasTeXExt('.txt'))
        })

        it('should respond to changes to `latex.extraExts` on-the-fly', async () => {
            assert.ok(!lw.file.hasTeXExt('.txt'))
            assert.ok(!lw.file.hasTeXExt('.md'))

            await set.codeConfig('latex.extraExts', ['.txt'])
            assert.ok(lw.file.hasTeXExt('.txt'))
            assert.ok(!lw.file.hasTeXExt('.md'))

            await set.codeConfig('latex.extraExts', ['.txt', '.md'])
            assert.ok(lw.file.hasTeXExt('.txt'))
            assert.ok(lw.file.hasTeXExt('.md'))

            await set.codeConfig('latex.extraExts', [])
            assert.ok(!lw.file.hasTeXExt('.txt'))
            assert.ok(!lw.file.hasTeXExt('.md'))
        })
    })

    describe('lw.file.hasAlwaysRootExt', () => {
        it('should identify extensions that are always root files', () => {
            assert.ok(lw.file.hasAlwaysRootExt('.dtx'))
            assert.ok(!lw.file.hasAlwaysRootExt('.tex'))
        })
    })

    describe('lw.file.hasBinaryExt', () => {
        it('should return true for non-TeX source extensions', () => {
            assert.ok(lw.file.hasBinaryExt('.pdf'))
            assert.ok(lw.file.hasBinaryExt('.png'))
            assert.ok(lw.file.hasBinaryExt('.txt'))
        })

        it('should return false for TeX source extensions', () => {
            assert.ok(!lw.file.hasBinaryExt('.tex'))
            assert.ok(!lw.file.hasBinaryExt('.cls'))
            assert.ok(!lw.file.hasBinaryExt('.rnw'))
            assert.ok(!lw.file.hasBinaryExt('.jnw'))
            assert.ok(!lw.file.hasBinaryExt('.pnw'))
        })

        it('should return false for extensions defined in `latex.extraExts`', async () => {
            await set.codeConfig('latex.extraExts', ['.txt'])
            assert.ok(!lw.file.hasBinaryExt('.txt'))
        })

        it('should respond to changes to `latex.extraExts` on-the-fly', async () => {
            assert.ok(lw.file.hasBinaryExt('.txt'))
            assert.ok(lw.file.hasBinaryExt('.md'))

            await set.codeConfig('latex.extraExts', ['.txt'])
            assert.ok(!lw.file.hasBinaryExt('.txt'))
            assert.ok(lw.file.hasBinaryExt('.md'))

            await set.codeConfig('latex.extraExts', ['.txt', '.md'])
            assert.ok(!lw.file.hasBinaryExt('.txt'))
            assert.ok(!lw.file.hasBinaryExt('.md'))

            await set.codeConfig('latex.extraExts', [])
            assert.ok(lw.file.hasBinaryExt('.txt'))
            assert.ok(lw.file.hasBinaryExt('.md'))
        })
    })

    describe('lw.file.hasLaTeXLangId', () => {
        it('should return true for supported LaTeX languages', () => {
            assert.ok(lw.file.hasLaTeXLangId('latex'))
            assert.ok(lw.file.hasLaTeXLangId('latex-expl3'))
            assert.ok(lw.file.hasLaTeXLangId('pweave'))
            assert.ok(lw.file.hasLaTeXLangId('jlweave'))
            assert.ok(lw.file.hasLaTeXLangId('rsweave'))
        })

        it('should return false for unsupported languages', () => {
            assert.ok(!lw.file.hasLaTeXLangId('markdown'))
            assert.ok(!lw.file.hasLaTeXLangId('python'))
            assert.ok(!lw.file.hasLaTeXLangId('html'))
        })
    })

    describe('lw.file.hasLaTeXClassPackageLangId', () => {
        it('should identify LaTeX class and package language IDs', () => {
            assert.ok(lw.file.hasLaTeXClassPackageLangId('latex-class'))
            assert.ok(lw.file.hasLaTeXClassPackageLangId('latex-package'))
            assert.ok(!lw.file.hasLaTeXClassPackageLangId('latex'))
        })
    })

    describe('lw.file.hasTeXLangId', () => {
        it('should return true for supported TeX languages', () => {
            assert.ok(lw.file.hasTeXLangId('tex'))
            assert.ok(lw.file.hasTeXLangId('doctex-installer'))
        })

        it('should return false for unsupported TeX languages', () => {
            assert.ok(!lw.file.hasTeXLangId('latex'))
        })
    })

    describe('lw.file.hasLaTeXWorkshopLangId', () => {
        it('should identify every language handled by LaTeX Workshop', () => {
            assert.ok(lw.file.hasLaTeXWorkshopLangId('latex'))
            assert.ok(lw.file.hasLaTeXWorkshopLangId('latex-class'))
            assert.ok(lw.file.hasLaTeXWorkshopLangId('tex'))
            assert.ok(lw.file.hasLaTeXWorkshopLangId('bibtex'))
            assert.ok(lw.file.hasLaTeXWorkshopLangId('doctex'))
            assert.ok(!lw.file.hasLaTeXWorkshopLangId('markdown'))
        })
    })

    describe('lw.file.hasBibLangId', () => {
        it('should return true for BibTeX language', () => {
            assert.ok(lw.file.hasBibLangId('bibtex'))
        })

        it('should return false for non-BibTeX languages', () => {
            assert.ok(!lw.file.hasBibLangId('latex'))
            assert.ok(!lw.file.hasBibLangId('tex'))
            assert.ok(!lw.file.hasBibLangId('markdown'))
        })
    })

    describe('lw.file.hasDtxLangId', () => {
        it('should return true for Doctex language', () => {
            assert.ok(lw.file.hasDtxLangId('doctex'))
        })

        it('should return false for non-Doctex languages', () => {
            assert.ok(!lw.file.hasDtxLangId('latex'))
            assert.ok(!lw.file.hasDtxLangId('tex'))
            assert.ok(!lw.file.hasDtxLangId('markdown'))
        })
    })

    describe('lw.file.read', () => {
        it('should read the content of an existing file', async () => {
            set.root(fixture, 'main.tex')
            const content = await lw.file.read(lw.root.file.path ?? '')
            assert.strictEqual(content, '\\documentclass{article}\n\\begin{document}\nabc\n\\end{document}\n')
        })

        it('should read the content of an existing file URI', async () => {
            const fileUri = vscode.Uri.file(get.path(fixture, 'main.tex'))
            const content = await lw.file.read(fileUri)

            assert.strictEqual(content, '\\documentclass{article}\n\\begin{document}\nabc\n\\end{document}\n')
        })

        it('should return undefined when file does not exist and raise is false', async () => {
            set.root(fixture, 'main.tex')
            const content = await lw.file.read(lw.root.file.path?.replaceAll('main.tex', 'nonexistent.tex') ?? '', false)
            assert.strictEqual(content, undefined)
        })

        it('should throw error when file does not exist and raise is true', async () => {
            set.root(fixture, 'main.tex')
            try {
                await lw.file.read(lw.root.file.path?.replaceAll('main.tex', 'nonexistent.tex') ?? '', true)
                assert.fail('Expected an error to be thrown')
            } catch (error: any) {
                assert.strictEqual(error.code, 'FileNotFound')
            }
        })
    })

    describe('lw.file.exists', () => {
        it('should return true for an existing file URI', async () => {
            set.root(fixture, 'main.tex')
            assert.ok(await lw.file.exists(lw.root.file.path ?? ''))
        })

        it('should return false for a non-existing file URI', async () => {
            set.root(fixture, 'main.tex')
            assert.ok(!await lw.file.exists(lw.root.file.path?.replaceAll('main.tex', 'nonexistent.tex') ?? ''))
        })

        it('should handle non-file URIs', async () => {
            const stub = sinon.stub(lw.external, 'stat').resolves({type: 0, ctime: 0, mtime: 0, size: 0})
            const result = await lw.file.exists(vscode.Uri.parse('https://code.visualstudio.com/'))
            stub.restore()
            assert.ok(result)
        })

        it('should handle non-existing non-file URIs', async () => {
            assert.ok(!await lw.file.exists(vscode.Uri.parse('untitled:/Untitled-1')))
        })
    })

    describe('kpsewhich', () => {
        it('should call kpsewhich with correct arguments', () => {
            set.config('kpsewhich.path', 'kpse')
            const stub = sinon.stub(lw.external, 'sync').returns({ pid: 0, status: 0, stdout: '', output: [''], stderr: '', signal: 'SIGTERM' })
            lw.file.kpsewhich('article.cls')
            stub.restore()
            sinon.assert.calledWith(stub, 'kpse', ['article.cls'], sinon.match.any)
        })

        it('should handle isBib flag correctly', () => {
            set.config('kpsewhich.path', 'kpse')
            const stub = sinon.stub(lw.external, 'sync').returns({ pid: 0, status: 0, stdout: '', output: [''], stderr: '', signal: 'SIGTERM' })
            lw.file.kpsewhich('reference.bib', true)
            stub.restore()
            sinon.assert.calledWith(stub, 'kpse', ['-format=.bib', 'reference.bib'], sinon.match.any)
        })

        it('should return undefined if kpsewhich returns non-zero status', () => {
            const stub = sinon.stub(lw.external, 'sync').returns({ pid: 0, status: 1, stdout: '', output: [''], stderr: '', signal: 'SIGTERM' })
            const result = lw.file.kpsewhich('article.cls')
            stub.restore()
            assert.strictEqual(result, undefined)
        })

        it('should cache resolved path and hit', () => {
            const stub = sinon.stub(lw.external, 'sync').returns({ pid: 0, status: 0, stdout: get.path(fixture, 'article.cls'), output: [''], stderr: '', signal: 'SIGTERM' })
            const result1 = lw.file.kpsewhich('article.cls')
            const result2 = lw.file.kpsewhich('article.cls')
            stub.restore()
            assert.strictEqual(stub.callCount, 1)
            assert.strictEqual(result1, result2)
        })

        it('should resolve relative output against the root directory', () => {
            set.root(fixture, 'main.tex')
            const stub = sinon.stub(lw.external, 'sync').returns({ pid: 0, status: 0, stdout: 'relative.cls', output: [''], stderr: '', signal: 'SIGTERM' })

            const result = lw.file.kpsewhich('relative.cls')
            stub.restore()

            assert.pathStrictEqual(result, get.path(fixture, 'relative.cls'))
        })

        it('should not cache on non-zero return', () => {
            const stub = sinon.stub(lw.external, 'sync').returns({ pid: 0, status: 1, stdout: get.path(fixture, 'article.cls'), output: [''], stderr: '', signal: 'SIGTERM' })
            lw.file.kpsewhich('another-article.cls')
            lw.file.kpsewhich('another-article.cls')
            stub.restore()
            assert.strictEqual(stub.callCount, 2)
        })

        it('should handle kpsewhich call failure gracefully', () => {
            const stub = sinon.stub(lw.external, 'sync').throws(new Error('kpsewhich failed'))
            const result = lw.file.kpsewhich('yet-another-article.cls')
            stub.restore()
            assert.strictEqual(result, undefined)
        })
    })

    describe('lw.file Windows and Live Share paths', () => {
        it('should normalize the drive letter of BibTeX paths on Windows', async () => {
            const platformStub = sinon.stub(os, 'platform').returns('win32')
            const resolveStub = sinon.stub(utils, 'resolveFile').resolves('C:\\Project\\References.bib')

            const result = await lw.file.getBibPath('references', 'C:\\Project', 'C:\\Project')
            platformStub.restore()
            resolveStub.restore()

            assert.listStrictEqual(result, ['c:\\Project\\References.bib'])
        })

        it('should remove a Windows drive letter from Live Share guest paths', () => {
            const platformStub = sinon.stub(os, 'platform').returns('win32')
            const guestStub = (lw.extra.liveshare.isGuest as sinon.SinonStub).returns(true)
            const workspaceStub = sinon.stub(vscode.workspace, 'workspaceFolders').value([])

            const uri = lw.file.toUri('C:\\Project\\main.tex')
            platformStub.restore()
            workspaceStub.restore()
            guestStub.reset()

            assert.strictEqual(uri.scheme, 'vsls')
            assert.ok(!uri.path.startsWith('/C:'))
        })
    })
})
