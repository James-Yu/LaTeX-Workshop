import { EOL } from 'os'
import * as path from 'path'
import * as sinon from 'sinon'
import { assert, mock, set } from '../utils'
import { lw } from '../../../src/lw'
import { checkCitations } from '../../../src/extras/checkcites'

describe(path.basename(__filename).split('.')[0] + ':', () => {
    const rootDir = path.resolve(process.cwd(), 'project')
    let rootFile: string
    let syncStub: sinon.SinonStub

    before(() => {
        mock.init(lw, 'file', 'root')
        syncStub = sinon.stub(lw.external, 'sync')
    })

    beforeEach(() => {
        syncStub.reset()
        syncStub.returns({ stdout: Buffer.from('') })
        // `set.root` can change the drive letter on Windows, and `setTeXDirs` needs the exact path
        rootFile = set.root(rootDir, 'main.tex')
    })

    afterEach(() => {
        lw.file.setTeXDirs(rootFile)
    })

    after(() => {
        sinon.restore()
    })

    function getAuxFile(): string {
        checkCitations()
        assert.strictEqual(syncStub.callCount, 1)
        return (syncStub.firstCall.args[1] as string[])[1]
    }

    describe('lw.extra->checkCitations', () => {
        it('should check the .aux file next to the root file by default', () => {
            assert.pathStrictEqual(getAuxFile(), path.join(rootDir, 'main.aux'))
        })

        it('should use the auxiliary directory of the last compilation', () => {
            lw.file.setTeXDirs(rootFile, 'out', 'aux')

            assert.pathStrictEqual(getAuxFile(), path.join(rootDir, 'aux', 'main.aux'))
        })

        it('should respect a relative `latex.outDir`', () => {
            set.config('latex.outDir', 'out')

            assert.pathStrictEqual(getAuxFile(), path.join(rootDir, 'out', 'main.aux'))
        })

        it('should respect an absolute `latex.auxDir`', () => {
            const auxDir = path.resolve(process.cwd(), 'elsewhere')
            set.config('latex.auxDir', auxDir)

            assert.pathStrictEqual(getAuxFile(), path.join(auxDir, 'main.aux'))
        })

        it('should respect `latex.jobname`', () => {
            set.config('latex.jobname', 'paper.v2')

            assert.pathStrictEqual(getAuxFile(), path.join(rootDir, 'paper.v2.aux'))
        })

        it('should return the unused citations', () => {
            syncStub.returns({ stdout: Buffer.from(['Unused references: 2', '=> foo', '=> bar'].join(EOL)) })

            assert.listStrictEqual(checkCitations(), ['foo', 'bar'])
        })

        it('should not run without a root file', () => {
            lw.root.file.path = undefined

            assert.listStrictEqual(checkCitations(), [])
            assert.ok(!syncStub.called)
        })
    })
})
