import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import * as sinon from 'sinon'
import { assert, mock, set } from '../utils'
import { lw } from '../../../src/lw'
import { checkCitations } from '../../../src/extras/checkcites'

describe(path.basename(__filename).split('.')[0] + ':', () => {
    let tempDir: string
    let rootDir: string
    let rootFile: string
    let syncStub: sinon.SinonStub

    before(() => {
        mock.init(lw, 'file', 'root')
        syncStub = sinon.stub(lw.external, 'sync')
    })

    beforeEach(() => {
        syncStub.reset()
        syncStub.returns({ stdout: Buffer.from('') })
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-checkcites-'))
        rootDir = path.join(tempDir, 'project')
        fs.mkdirSync(rootDir)
        // `set.root` can change the drive letter on Windows, and `setTeXDirs` needs the exact path
        rootFile = set.root(rootDir, 'main.tex')
    })

    afterEach(() => {
        lw.file.setTeXDirs(rootFile)
        fs.rmSync(tempDir, { recursive: true, force: true })
    })

    after(() => {
        sinon.restore()
    })

    function writeAuxFile(auxFile: string) {
        fs.mkdirSync(path.dirname(auxFile), { recursive: true })
        fs.writeFileSync(auxFile, '')
    }

    function assertAuxFile(auxFile: string) {
        writeAuxFile(auxFile)
        checkCitations()
        assert.strictEqual(syncStub.callCount, 1)
        assert.pathStrictEqual((syncStub.firstCall.args[1] as string[])[1], auxFile)
    }

    describe('lw.extra->checkCitations', () => {
        it('should check the .aux file next to the root file by default', () => {
            assertAuxFile(path.join(rootDir, 'main.aux'))
        })

        it('should use the auxiliary directory of the last compilation', () => {
            lw.file.setTeXDirs(rootFile, 'out', 'aux')

            assertAuxFile(path.join(rootDir, 'aux', 'main.aux'))
        })

        it('should respect a relative `latex.outDir`', () => {
            set.config('latex.outDir', 'out')

            assertAuxFile(path.join(rootDir, 'out', 'main.aux'))
        })

        it('should respect an absolute `latex.auxDir`', () => {
            const auxDir = path.join(tempDir, 'elsewhere')
            set.config('latex.auxDir', auxDir)

            assertAuxFile(path.join(auxDir, 'main.aux'))
        })

        it('should respect `latex.jobname`', () => {
            set.config('latex.jobname', 'paper.v2')

            assertAuxFile(path.join(rootDir, 'paper.v2.aux'))
        })

        it('should return the unused citations', () => {
            writeAuxFile(path.join(rootDir, 'main.aux'))
            syncStub.returns({ stdout: Buffer.from(['Unused references: 2', '=> foo', '=> bar'].join(os.EOL)) })

            assert.listStrictEqual(checkCitations(), ['foo', 'bar'])
        })

        it('should not run if the .aux file does not exist', () => {
            assert.listStrictEqual(checkCitations(), [])
            assert.ok(!syncStub.called)
            assert.hasLog(/main\.aux not found/)
        })

        it('should not run without a root file', () => {
            lw.root.file.path = undefined

            assert.listStrictEqual(checkCitations(), [])
            assert.ok(!syncStub.called)
        })
    })
})
