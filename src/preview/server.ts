import * as vscode from 'vscode'
import * as http from 'http'
import type { AddressInfo } from 'net'
import ws from 'ws'
import * as path from 'path'
import { lw } from '../lw'

const logger = lw.log('Server')

export {
    getPort,
    getUrl,
    setHandler,
    initialize,
    initialized
}

class WsServer extends ws.Server {
    constructor(server: http.Server) {
        super({server})
    }

    //
    // Check Origin header during WebSocket handshake.
    // - https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API/Writing_WebSocket_servers#client_handshake_request
    // - https://github.com/websockets/ws/blob/master/doc/ws.md#servershouldhandlerequest
    //
    shouldHandle(req: http.IncomingMessage): boolean {
        // Resolve the valid origin dynamically, matching checkHttpOrigin().
        // `vscode.env.asExternalUri` may forward the server to a different local
        // port later in the same session (e.g., Remote-SSH port remapping), and
        // each `getUrl()` call updates `state.validOriginUri`. Caching the origin
        // at construction time would reject WebSocket upgrades originating from
        // the remapped port.
        const validOrigin = getValidOrigin()
        if (!validOrigin.includes('127.0.0.1')) {
            return true
        }
        const reqOrigin = req.headers['origin']
        if (
            reqOrigin === undefined ||
            reqOrigin === validOrigin ||
            isLoopbackOrigin(reqOrigin) ||
            reqOrigin === getConfiguredExternalOrigin()
        ) {
            return true
        }
        logger.log(`Origin in WebSocket upgrade request is invalid: ${JSON.stringify(req.headers)}`)
        logger.log(`Valid origin: ${validOrigin}`)
        return false
    }

}

logger.log('Creating LaTeX Workshop http and websocket server.')
let initializeResolve: (() => void) | undefined = undefined
let initializedPromise: Promise<void> // assigned by initialize() below
const state: {
    httpServer: http.Server,
    wsServer?: WsServer,
    address?: AddressInfo,
    validOriginUri?: vscode.Uri,
    handlers: ((url: string) => string | undefined)[]
} = {
    httpServer: initialize(),
    handlers: []
}

lw.onDispose({ dispose: () => state.httpServer.close() })

function getPort(): number {
    const portNum = state.address?.port
    if (portNum === undefined) {
        logger.log('Server port number is undefined.')
        throw new Error('Server port number is undefined.')
    }
    return portNum
}

/**
 * Returns a promise that resolves once the server is listening and its
 * external URI has been resolved, i.e. once `getUrl` can be called.
 * Callers that run early during activation, e.g. restoring webview panels,
 * must await this before they embed the server URL.
 */
function initialized(): Promise<void> {
    return initializedPromise
}

async function getUrl(pdfUri?: vscode.Uri): Promise<{url: string, uri: vscode.Uri}> {
    // viewer/viewer.js automatically requests the file to server.ts, and server.ts decodes the encoded path of PDF file.
    const origUrl = await vscode.env.asExternalUri(vscode.Uri.parse(`http://127.0.0.1:${getPort()}`, true))
    // When running as `code serve-web` behind a reverse proxy, `asExternalUri` cannot perform port
    // forwarding and returns the localhost URL unchanged. With Remote Tunnels, it forwards the port to an
    // authenticated devtunnels URL that the webview iframe cannot sign in to. In both cases, a
    // user-configured URL prefix takes precedence so that the viewer can reach the server another way.
    const urlPrefixUri = getExternalUrlPrefix(origUrl)
    const urlPrefix = urlPrefixUri.toString().replace(/\/$/, '')
    const url = urlPrefix + (pdfUri ? ('/viewer.html?file=' + encodePathWithPrefix(pdfUri)) : '')
    return { url, uri: vscode.Uri.parse(url, true) }
}

function getExternalUrlPrefix(resolvedUri: vscode.Uri, updateValidOrigin: boolean = true): vscode.Uri {
    const configuredRaw = vscode.workspace.getConfiguration('latex-workshop').get<string>('view.pdf.internal.urlPrefix', '')
    const configured = configuredRaw.trim()
    if (configured) {
        try {
            const candidate = vscode.Uri.parse(configured, true)
            const hasValidScheme = candidate.scheme === 'http' || candidate.scheme === 'https'
            if (hasValidScheme && candidate.authority && !candidate.query && !candidate.fragment) {
                // Keep origin validation tied to the resolved URI (the loopback listen address
                // unless the port is forwarded), even when a custom URL prefix is used for URL construction.
                if (updateValidOrigin) {
                    state.validOriginUri = resolvedUri
                }
                return candidate.with({ path: candidate.path.replace(/\/$/, '') })
            } else {
                logger.log(
                    `[Server] Invalid value for "latex-workshop.view.pdf.internal.urlPrefix": "${configured}". ` +
                    'Expected an absolute http/https URL without query or fragment. ' +
                    `Falling back to resolved URI "${resolvedUri.toString(true)}".`
                )
            }
        } catch {
            logger.log(
                `[Server] Failed to parse "latex-workshop.view.pdf.internal.urlPrefix": "${configured}". ` +
                `Falling back to resolved URI "${resolvedUri.toString(true)}".`
            )
        }
    }
    // When no custom prefix is configured, also base origin validation on the
    // resolved loopback URI.
    if (updateValidOrigin) {
        state.validOriginUri = resolvedUri
    }
    return resolvedUri
}

// Returns the scheme://authority of the user-configured urlPrefix, if valid.
// Used to allow origin validation for requests arriving through a reverse proxy.
// Reuses getExternalUrlPrefix() so validation logic is not duplicated.
function getConfiguredExternalOrigin(): string | undefined {
    const loopback = vscode.Uri.parse(`http://127.0.0.1:${state.address?.port ?? 0}/`, true)
    const prefixUri = getExternalUrlPrefix(loopback, false)
    if (prefixUri === loopback) { return undefined }
    return `${prefixUri.scheme}://${prefixUri.authority}`
}

function setHandler(newHandler: (url: string) => string | undefined) {
    state.handlers.push(newHandler)
}

function getValidOrigin(): string {
    if (state.validOriginUri) {
        return `${state.validOriginUri.scheme}://${state.validOriginUri.authority}`
    } else {
        throw new Error('[Server] validOrigin is undefined')
    }
}

function isLoopbackOrigin(origin: string): boolean {
    try {
        const u = new URL(origin)
        return u.protocol === 'http:' && u.hostname === '127.0.0.1' && u.port === String(getPort())
    } catch {
        return false
    }
}

function initialize(hostname?: string): http.Server {
    if (hostname) { // We must have created one.
        state.httpServer.close()
        state.address = undefined
    }
    initializedPromise = new Promise<void>((resolve) => { initializeResolve = resolve })
    const httpServer = http.createServer((request, response) => handler(request, response))
    const configuration = vscode.workspace.getConfiguration('latex-workshop')
    const viewerPort = configuration.get('view.pdf.internal.port') as number
    httpServer.listen(viewerPort, hostname ?? '127.0.0.1', undefined, async () => {
        // Double set state to ensure the server is set
        state.httpServer = httpServer
        const address = state.httpServer.address()
        if (address && typeof address !== 'string') {
            state.address = address
            logger.log(`Server successfully started: ${JSON.stringify(address)} .`)
            if (hostname) {
                logger.log(`BE AWARE: YOU ARE PUBLIC TO ${hostname} !`)
            }
            const origUrl = `http://${hostname ?? '127.0.0.1'}:${address.port}/`
            const resolvedUri = await vscode.env.asExternalUri(vscode.Uri.parse(origUrl, true))
            getExternalUrlPrefix(resolvedUri)
            logger.log(`validOrigin is ${getValidOrigin()}`)
            initializeWsServer(httpServer)
            if (initializeResolve) {
                initializeResolve()
            }
        } else {
            logger.log(`Server failed to start. Address is invalid: ${JSON.stringify(address)}`)
        }
    })
    httpServer.on('error', (err) => {
        logger.log(`Error creating LaTeX Workshop http server: ${JSON.stringify(err)} .`)
    })
    return httpServer
}

function initializeWsServer(httpServer: http.Server) {
    if (state.wsServer) {
        state.wsServer.close()
    }
    state.wsServer = new WsServer(httpServer)
    state.wsServer.on('connection', (websocket) => {
        websocket.on('message', (msg: string) => lw.viewer.handler(websocket, msg))
        websocket.on('error', (err) => logger.log(`Error on WebSocket connection. ${JSON.stringify(err)}`))
    })
}

//
// We reject cross-origin requests. The specification says "In case a server does not wish to participate in the CORS protocol,
// ... The server is encouraged to use the 403 status in such HTTP responses."
// - https://fetch.spec.whatwg.org/#http-requests
// - https://fetch.spec.whatwg.org/#http-responses
//
function checkHttpOrigin(req: http.IncomingMessage, response: http.ServerResponse): boolean {
    const validOrigin = getValidOrigin()
    if (!validOrigin.includes('127.0.0.1')) {
        return true
    }
    const reqOrigin = req.headers['origin']
    if (
        reqOrigin === undefined ||
        reqOrigin === validOrigin ||
        reqOrigin.startsWith('vscode-webview:') ||
        isLoopbackOrigin(reqOrigin) ||
        reqOrigin === getConfiguredExternalOrigin()
    ) {
        return true
    }
    logger.log(`Origin in http request is invalid: ${JSON.stringify(req.headers)}`)
    logger.log(`Valid origin: ${validOrigin}`)
    response.writeHead(403)
    response.end()
    return false
}

function sendOkResponse(response: http.ServerResponse, content: Buffer, contentType: string, cors: boolean = true) {
    //
    // Headers to enable site isolation.
    // - https://fetch.spec.whatwg.org/#cross-origin-resource-policy-header
    // - https://www.w3.org/TR/post-spectre-webdev/#documents-isolated
    //
    const sameOriginPolicyHeaders = {
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff'
    }
    response.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': content.length,
        ...(cors ? sameOriginPolicyHeaders : {'Access-Control-Allow-Origin': '*'})
    })
    response.end(content)
}

async function handler(request: http.IncomingMessage, response: http.ServerResponse) {
    if (await lw.extra.liveshare.handle.server.request(request, response)) {
        return
    }

    if (!request.url) {
        return
    }
    const isValidOrigin = checkHttpOrigin(request, response)
    if (!isValidOrigin) {
        return
    }
    if (hasPrefix(request.url) && !request.url.includes('viewer.html')) {
        const s = request.url.replace('/', '')
        let fileUri = decodePathWithPrefix(s)
        const isVsls = (fileUri.scheme === 'vsls') && (lw.extra.liveshare.isHost())
        if (isVsls) {
            fileUri = lw.extra.liveshare.getApi()?.convertSharedUriToLocal(fileUri) ?? fileUri
        }
        if (!lw.viewer.isViewing(fileUri) && !isVsls) {
            logger.log(`Invalid PDF request: ${fileUri.toString(true)}`)
            response.writeHead(404)
            response.end()
            return
        }
        try {
            const content = await vscode.workspace.fs.readFile(fileUri)
            sendOkResponse(response, Buffer.from(content), 'application/pdf')
            logger.log(`Preview PDF file: ${fileUri.toString(true)}`)
        } catch (e) {
            logger.logError(`Error reading PDF ${fileUri.toString(true)}`, e)
            response.writeHead(404)
            response.end()
        }
        return
    }
    if (request.url.endsWith('/config.json')) {
        const params = lw.viewer.getParams()
        sendOkResponse(response, Buffer.from(JSON.stringify(params)), 'application/json')
        return
    }
    let root: string
    if (request.url.startsWith('/build/')) {
        root = path.resolve(lw.extensionRoot, 'node_modules', 'pdfjs-dist', 'legacy')
    } else if (request.url.startsWith('/cmaps/') || request.url.startsWith('/standard_fonts/') || request.url.startsWith('/wasm/')) {
        root = path.resolve(lw.extensionRoot, 'node_modules', 'pdfjs-dist')
    } else if (request.url.startsWith('/out/viewer/') || request.url.startsWith('/viewer/')) {
        // For requests to /out/viewer/*.js and requests to /viewer/*.ts.
        // The latter is for debugging with sourcemap.
        root = path.resolve(lw.extensionRoot)
    } else {
        root = path.resolve(lw.extensionRoot, 'viewer')
    }
    for (const overrideHandler of state.handlers) {
        const overrideRoot = overrideHandler(request.url)
        if (overrideRoot !== undefined) {
            root = overrideRoot
            break
        }
    }
    //
    // Prevent directory traversal attack.
    // - https://en.wikipedia.org/wiki/Directory_traversal_attack
    //
    const reqFileName = path.posix.resolve('/', request.url.split('?')[0])
    const fileName = path.resolve(root, '.' + reqFileName)
    let contentType: string
    switch (path.extname(fileName)) {
        case '.html': {
            contentType = 'text/html'
            break
        }
        case '.mjs':
        case '.js': {
            contentType = 'text/javascript'
            break
        }
        case '.css': {
            contentType = 'text/css'
            break
        }
        case '.json': {
            contentType = 'application/json'
            break
        }
        case '.png': {
            contentType = 'image/png'
            break
        }
        case '.jpg': {
            contentType = 'image/jpg'
            break
        }
        case '.gif': {
            contentType = 'image/gif'
            break
        }
        case '.svg': {
            contentType = 'image/svg+xml'
            break
        }
        case '.ico': {
            contentType = 'image/x-icon'
            break
        }
        default: {
            contentType = 'application/octet-stream'
            break
        }
    }
    try {
        const content = await vscode.workspace.fs.readFile(lw.file.toUri(fileName))
        sendOkResponse(response, Buffer.from(content), contentType, false)
    } catch (err) {
        if (typeof (err as any).code === 'string' && (err as any).code === 'FileNotFound') {
            response.writeHead(404)
        } else {
            response.writeHead(500)
        }
        response.end()
    }
}

/**
 * We encode the path with base64url after calling encodeURIComponent.
 * The reason not using base64url directly is that we are not sure that
 * encodeURIComponent, unescape, and btoa trick is valid on node.js.
 * - https://en.wikipedia.org/wiki/Base64#URL_applications
 * - https://developer.mozilla.org/en-US/docs/Web/API/WindowOrWorkerGlobalScope/btoa#Unicode_strings
 */
function encodePath(url: string) {
    const s = encodeURIComponent(url)
    const b64 = Buffer.from(s).toString('base64')
    const b64url = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
    return b64url
}

function decodePath(b64url: string) {
    const tmp = b64url + '='.repeat((4 - b64url.length % 4) % 4)
    const b64 = tmp.replace(/-/g, '+').replace(/_/g, '/')
    const s = Buffer.from(b64, 'base64').toString()
    return decodeURIComponent(s)
}

function hasPrefix(url: string) {
    return url.includes(lw.constant.PDF_PREFIX)
}

function encodePathWithPrefix(pdfFilePath: vscode.Uri) {
    return lw.constant.PDF_PREFIX + encodePath(pdfFilePath.toString(true))
}

function decodePathWithPrefix(b64urlWithPrefix: string): vscode.Uri {
    const s = b64urlWithPrefix.replace(lw.constant.PDF_PREFIX, '')
    const uriString = decodePath(s)
    return vscode.Uri.parse(uriString, true)
}
