import * as vscode from 'vscode'
import * as path from 'path'
import * as ws from 'ws'
import * as sinon from 'sinon'
import fetch from 'node-fetch'
import { lw } from '../../../src/lw'
import { assert, get, mock, set, sleep } from '../utils'
import type { ClientRequest, PdfViewerParams } from '../../../types/latex-workshop-protocol-types'

describe(path.basename(__filename).split('.')[0] + ':', () => {
    const fixture = get.fixture(__filename)
    let handlerStub: sinon.SinonStub
    let websocket: ws.WebSocket

    before(async () => {
        mock.init(lw, 'server')
        handlerStub = lw.viewer.handler as sinon.SinonStub
        await connectWs()
    })

    after(() => {
        sinon.restore()
    })

    async function connectWs() {
        const serverPath = `ws://127.0.0.1:${lw.server.getPort()}`
        websocket = new ws.WebSocket(serverPath)

        await new Promise((resolve) => {
            websocket.on('open', resolve)
        })
    }

    describe('lw.server->WsServer', () => {
        it('should handle websocket messages', async () => {
            handlerStub.resetHistory()
            websocket.send(JSON.stringify({ type: 'ping' }))
            let elapsed = 0
            while (true) {
                if (
                    handlerStub.called &&
                    (JSON.parse((handlerStub.lastCall.args?.[1] as Uint8Array)?.toString()) as ClientRequest).type === 'ping'
                ) {
                    break
                }
                await sleep(10)
                elapsed += 10
                if (elapsed >= 1000) {
                    assert.fail('Timed out waiting for message "ping"')
                }
            }
        })

        it('should accept the exact loopback origin', async () => {
            const serverPath = `ws://127.0.0.1:${lw.server.getPort()}`
            const exactWebsocket = new ws.WebSocket(serverPath, {
                origin: `http://127.0.0.1:${lw.server.getPort()}`
            })

            await new Promise<void>((resolve, reject) => {
                exactWebsocket.once('open', () => {
                    exactWebsocket.close()
                    resolve()
                })
                exactWebsocket.once('error', reject)
            })
        })

        it('should reject invalid loopback websocket origins', async () => {
            const serverPath = `ws://127.0.0.1:${lw.server.getPort()}`
            const invalidOrigins = [
                'https://127.0.0.1:' + lw.server.getPort(),
                'http://127.0.0.1:' + (lw.server.getPort() + 1),
                'http://127.0.0.1.attacker.example'
            ]

            for (const origin of invalidOrigins) {
                const maliciousWebsocket = new ws.WebSocket(serverPath, {origin})
                const statusCode = await new Promise<number>((resolve, reject) => {
                    maliciousWebsocket.once('unexpected-response', (_request, response) => {
                        response.resume()
                        resolve(response.statusCode ?? 0)
                    })
                    maliciousWebsocket.once('open', () => {
                        maliciousWebsocket.close()
                        reject(new Error(`Unexpectedly accepted Origin ${origin}`))
                    })
                    maliciousWebsocket.once('error', reject)
                })

                assert.strictEqual(statusCode, 400, origin)
            }
        })

        it('should accept http and websocket requests from the remapped origin after asExternalUri changes the port', async () => {
            // Simulate Remote-SSH remapping the forwarded port mid-session:
            // getUrl() resolves asExternalUri to a different local port and updates
            // state.validOriginUri. Both the http origin check and the WebSocket
            // handshake must accept the remapped origin instead of the one resolved
            // at server startup. Requests still arrive at the local listen port.
            const localPort = lw.server.getPort()
            const remappedPort = localPort + 1
            const remappedOrigin = `http://127.0.0.1:${remappedPort}`
            const asExternalUriStub = sinon.stub(vscode.env, 'asExternalUri').callsFake(
                (uri: vscode.Uri) => Promise.resolve(vscode.Uri.parse(`http://127.0.0.1:${remappedPort}${uri.path}`, true))
            )
            try {
                await lw.server.getUrl()
                const res = await fetch(`http://127.0.0.1:${localPort}/latexworkshop.css`, {
                    headers: {origin: remappedOrigin}
                })
                assert.strictEqual(res.status, 200, 'http origin check rejected the remapped origin')
                const remappedWebsocket = new ws.WebSocket(`ws://127.0.0.1:${localPort}`, {origin: remappedOrigin})
                await new Promise<void>((resolve, reject) => {
                    remappedWebsocket.once('open', () => {
                        remappedWebsocket.close()
                        resolve()
                    })
                    remappedWebsocket.once('error', reject)
                })
            } finally {
                asExternalUriStub.restore()
                // Reset state.validOriginUri to the loopback origin for subsequent tests.
                await lw.server.getUrl()
            }
        })
    })

    describe('lw.server->initialize', () => {
        async function waitInitialize(hostname?: string, newPort?: number, timeout = 1000) {
            const originalPort = lw.server.getPort()
            if (newPort === undefined || newPort === originalPort) {
                newPort = (newPort ?? originalPort) + 1
            }
            set.config('view.pdf.internal.port', newPort)
            lw.server.initialize(hostname)

            let elapsed = 0
            while(true) {
                try {
                    const port = lw.server.getPort()
                    if (port !== undefined && port !== originalPort) {
                        break
                    }
                } catch {}
                await sleep(10)
                elapsed += 10
                if (elapsed >= timeout) {
                    assert.fail('Timed out waiting for server initialization.')
                }
            }
        }

        it('should create a server at port defined by `view.pdf.internal.port` ', async () => {
            const newPort = 34567 !== lw.server.getPort() ? 34567 : 45678
            await waitInitialize(undefined, newPort)

            assert.strictEqual(lw.server.getPort(), newPort)
        })

        it('should warn in log that a hostname is set', async () => {
            await waitInitialize('::1')

            assert.hasLog('BE AWARE: YOU ARE PUBLIC TO ::1 !')
        })

        it('should resolve `initialized()` once the new server is ready', async () => {
            const newPort = 34568 !== lw.server.getPort() ? 34568 : 45679
            set.config('view.pdf.internal.port', newPort)
            lw.server.initialize()

            await Promise.race([
                lw.server.initialized(),
                sleep(1000).then(() => assert.fail('Timed out waiting for `initialized()`.'))
            ])
            assert.strictEqual(lw.server.getPort(), newPort)
        })

        after(async () => {
            await waitInitialize()
            await connectWs()
        })
    })

    describe('lw.server->handler', () => {
        it('should be set up to the http server', async () => {
            const url = await lw.server.getUrl()
            const res = await fetch(url.url + '/non-existent-file.html')
            assert.ok(res.status === 404 || res.status === 500)
        })

        it('should accept the exact loopback origin', async () => {
            const url = await lw.server.getUrl()
            const res = await fetch(url.url + '/latexworkshop.css', {
                headers: {origin: `http://127.0.0.1:${lw.server.getPort()}`}
            })

            assert.strictEqual(res.status, 200)
        })

        it('should reject invalid loopback origins', async () => {
            const url = await lw.server.getUrl()
            const invalidOrigins = [
                'https://127.0.0.1:' + lw.server.getPort(),
                'http://127.0.0.1:' + (lw.server.getPort() + 1),
                'http://127.0.0.1.attacker.example'
            ]

            for (const origin of invalidOrigins) {
                const res = await fetch(url.url + '/latexworkshop.css', {headers: {origin}})

                assert.strictEqual(res.status, 403, origin)
            }
        })

        it('should retrieve and return PDF content', async () => {
            const stub = lw.viewer.isViewing as sinon.SinonStub
            stub.returns(true)
            const url = await lw.server.getUrl(vscode.Uri.file(get.path(fixture, 'main.pdf')))
            const res = await fetch(url.url.replaceAll('viewer.html?file=', ''))
            stub.resetBehavior()

            assert.strictEqual(res.headers.get('Content-Type'), 'application/pdf', JSON.stringify(res))
        })

        it('should 404 if the retrieved PDF is not curently viewed', async () => {
            const stub = lw.viewer.isViewing as sinon.SinonStub
            stub.returns(false)
            const url = await lw.server.getUrl(vscode.Uri.file(get.path(fixture, 'main.pdf')))
            const res = await fetch(url.url.replaceAll('viewer.html?file=', ''))
            stub.resetBehavior()

            assert.strictEqual(res.status, 404, JSON.stringify(res))
        })

        it('should 404 if the retrieved PDF cannot be read', async () => {
            const stub = lw.viewer.isViewing as sinon.SinonStub
            stub.returns(true)
            const url = await lw.server.getUrl(vscode.Uri.file(get.path(fixture, 'non-existent.pdf')))
            const res = await fetch(url.url.replaceAll('viewer.html?file=', ''))
            stub.resetBehavior()

            assert.strictEqual(res.status, 404, JSON.stringify(res))
        })

        it('should return the default config on /config.json', async () => {
            const stub = lw.viewer.getParams as sinon.SinonStub
            stub.restore()
            const viewerConfig = lw.viewer.getParams()

            const url = await lw.server.getUrl()
            const res = await fetch(url.url + '/config.json')
            const config = await res.json() as PdfViewerParams
            sinon.stub(lw.viewer, 'getParams')

            assert.deepStrictEqual(config, viewerConfig)
        })

        it('should get pdf.js files under /build', async () => {
            const url = await lw.server.getUrl()
            const res = await fetch(url.url + '/build/pdf.min.mjs')

            assert.strictEqual(res.status, 200)
        })

        it('should get pdf.js files under /cmaps', async () => {
            const url = await lw.server.getUrl()
            const res = await fetch(url.url + '/cmaps/Adobe-CNS1-0.bcmap')

            assert.strictEqual(res.status, 200)
        })

        it('should get pdf.js files under /standard_fonts', async () => {
            const url = await lw.server.getUrl()
            const res = await fetch(url.url + '/standard_fonts/LiberationSans-Regular.ttf')

            assert.strictEqual(res.status, 200)
        })

        it('should get viewer files', async () => {
            const url = await lw.server.getUrl()
            let res = await fetch(url.url + '/viewer/latexworkshop.css')
            assert.strictEqual(res.status, 200)

            res = await fetch(url.url + '/latexworkshop.css')
            assert.strictEqual(res.status, 200)
        })

        describe('urlPrefix configuration', () => {
            let asExternalUriStub: sinon.SinonStub

            before(() => {
                asExternalUriStub = sinon.stub(vscode.env, 'asExternalUri')
            })

            beforeEach(() => {
                asExternalUriStub.reset()
                set.config('view.pdf.internal.urlPrefix', 'https://myproxy.example.com/latex-workshop-pdf')
            })

            after(() => {
                asExternalUriStub.restore()
                set.config('view.pdf.internal.urlPrefix', '')
            })

            it('should use configured urlPrefix when asExternalUri returns localhost', async () => {
                asExternalUriStub.callsFake((uri: vscode.Uri) => Promise.resolve(uri))

                const url = await lw.server.getUrl(vscode.Uri.file(get.path(fixture, 'main.pdf')))
                assert.ok(url.url.startsWith('https://myproxy.example.com/latex-workshop-pdf'),
                    `Expected URL to start with configured prefix, got: ${url.url}`)
                assert.ok(url.url.includes('viewer.html'),
                    `Expected URL to contain viewer.html, got: ${url.url}`)
            })

            it('should use configured urlPrefix when asExternalUri returns non-localhost', async () => {
                asExternalUriStub.callsFake((uri: vscode.Uri) => {
                    return Promise.resolve(vscode.Uri.parse(`https://external.example.com:8443${uri.path}`))
                })

                const url = await lw.server.getUrl(vscode.Uri.file(get.path(fixture, 'main.pdf')))
                assert.ok(url.url.startsWith('https://myproxy.example.com/latex-workshop-pdf'),
                    `Expected URL to start with configured prefix, got: ${url.url}`)
                assert.ok(!url.url.startsWith('https://external.example.com:8443'),
                    `Expected URL to not use asExternalUri result, got: ${url.url}`)
            })

            it('should use asExternalUri result when urlPrefix is not configured', async () => {
                set.config('view.pdf.internal.urlPrefix', '')
                asExternalUriStub.callsFake((uri: vscode.Uri) => {
                    return Promise.resolve(vscode.Uri.parse(`https://external.example.com:8443${uri.path}`))
                })

                const url = await lw.server.getUrl(vscode.Uri.file(get.path(fixture, 'main.pdf')))
                assert.ok(url.url.startsWith('https://external.example.com:8443'),
                    `Expected URL to use asExternalUri result, got: ${url.url}`)
            })
        })

        it('should prevent directory traversal attack', async () => {
            const url = await lw.server.getUrl()
            let res = await fetch(url.url + '/build/../../sinon/package.json')
            assert.strictEqual(res.status, 404)

            res = await fetch(url.url + '/build/%2e%2e/%2e%2e/sinon/package.json')
            assert.strictEqual(res.status, 404)
        })
    })
})
