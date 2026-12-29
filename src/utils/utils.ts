import * as vscode from 'vscode'
import * as path from 'path'
import { glob } from 'glob'
import { lw } from '../lw'

export function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms))
}

export function escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
}

export function escapeRegExp(str: string) {
    return str.replace(/[-[\]/{}()*+?.\\^$|]/g, '\\$&')
}

/**
 * Strip text and comments from LaTeX, leaving only macros and environments.
 *
 * @param raw The raw LaTeX content as a string
 * @returns The stripped LaTeX macro barebone
 */
export function stripText(raw: string): string {
    const text = stripComments(raw)
    // We first create an array of empty strings, each of which corresponds to
    // one line in the original document.
    const result = Array(text.split('\n').length).fill('')
    // The following regex defines a LaTeX macro.
    // We also consider a special case of verbatim "label={something}"
    const macroReg = /(\\(?:[^a-zA-Z@]|[a-zA-Z@]+[*=']?)\s*)|(label={[^{}]+})/gm
    let match
    while ((match = macroReg.exec(text)) !== null) {
        // Stores the complete macro, including arguments.
        let matchedText = match[0]
        // match[1]: macro, null on "label={something}"
        // There is an (optional) argument after the macro. They can be many.
        while (['{', '['].includes(text[macroReg.lastIndex])) {
            const isCurly = text[macroReg.lastIndex] === '{'
            const balanceStr = getLongestBalancedString(text.substring(macroReg.lastIndex), isCurly ? undefined : 'square')
            if (balanceStr === undefined) { // \in[1, 2]
                break
            }
            matchedText += isCurly ? `{${balanceStr}}` : `[${balanceStr}]`
            macroReg.lastIndex += balanceStr.length + 2
            // It's possible to have spaces between arguments. If so, skip them.
            while (text[macroReg.lastIndex] === ' ' || text[macroReg.lastIndex] === '\t') {
                macroReg.lastIndex++
            }
        }
        const line = text.substring(0, match.index).split('\n').length - 1
        // Append each line in the macro to the array.
        matchedText.split('\n').forEach((content, index) => result[line+index] += content)
    }
    return result.join('\n')
}

/**
 * Remove comments
 *
 * @param text A string in which comments get removed.
 * @return the input text with comments removed.
 * Note the number lines of the output matches the input
 */
export function stripComments(text: string): string {
    const reg = /(^|[^\\]|(?:(?<!\\)(?:\\\\)+))%(?![2-9A-F][0-9A-F]).*$/gm
    return text.replace(reg, '$1')
}

/**
 * Remove some verbatim-like environments.
 * Note the number of lines of the output matches the input.
 * Verbatim content is replaced by empty lines.
 *
 * @param text A string representing the content of a TeX file
 * @param envs An array of environments to be removed
 */
export function stripEnvironments(text: string, envs: string[]): string {
    if (envs.length === 0) {
        return text
    }

    // Build alternation of environment names, each with optional star
    const envPatterns = envs.map(env => `${env}\\*?`).join('|')
    const pattern = `\\\\begin{(${envPatterns})}.*?\\\\end{\\1}`
    const reg = new RegExp(pattern, 'gmsi')

    return text.replace(reg, (match, ..._args) => {
        const len = Math.max(match.split('\n').length, 1)
        return '\n'.repeat(len - 1)
    })
}

/**
 * Remove comments and verbatim content.
 * Note that the positions are preserved between the input and the output:
 *  - verbatim environments are replaced by as many empty lines, with white
 *    spaces on the last line so that the text after `\end{...}` keeps its column
 *  - inline verbatim content is replaced by as many white spaces
 *
 * Both are found in one pass from left to right, so that a `%` in verbatim
 * content does not start a comment and a comment does not start verbatim content.
 *
 * @param text A multiline string to be stripped
 * @return the input text with comments and verbatim content removed.
 */
export function stripCommentsAndVerbatim(text: string): string {
    const configuration = vscode.workspace.getConfiguration('latex-workshop')
    const verbatimEnvs = (configuration.get('latex.verbatimEnvs') as string[] | undefined) ?? []
    // The names are not case sensitive, but the hexadecimal digits after `%` are
    const envs = verbatimEnvs
        .filter(env => env.length > 0)
        .map(env => escapeRegExp(env).replace(/[a-z]/gi, c => `[${c.toLowerCase()}${c.toUpperCase()}]`))
    const reg = new RegExp([
        '\\\\verb(?:\\*|(?!\\*))([^a-zA-Z0-9\\s]).*?\\1',
        ...envs.length > 0 ? [`\\\\begin{((?:${envs.join('|')})\\*?)}[^]*?\\\\end{\\2}`] : [],
        '\\\\[^]', // Other macros and escaped characters, such as `\\` and `\%`
        '%(?![2-9A-F][0-9A-F]).*'
    ].join('|'), 'g')
    return text.replace(reg, match => {
        if (match.startsWith('%')) {
            return ''
        }
        // Only `\` and the character after it are matched outside verbatim content
        return match.length > 2 ? match.replace(/^[^\r\n]+(?=\r?\n)/gm, '').replace(/[^\r\n]/g, ' ') : match
    })
}

/**
 * Trim leading and ending spaces on every line
 * See https://blog.stevenlevithan.com/archives/faster-trim-javascript for
 * possible ways of implementing trimming
 *
 * @param text a multiline string
 */
export function trimMultiLineString(text: string): string {
    return text.replace(/^\s\s*/gm, '').replace(/\s\s*$/gm, '')
}

/**
 * Find the longest substring containing balanced curly braces {...}
 * The string `s` can either start on the opening `{` or at the next character
 *
 * @param s A string to be searched.
 */
export function getLongestBalancedString(s: string, bracket: 'curly' | 'square'='curly'): string | undefined {
    const bracketStack: ('{' | '[' | '(')[] = []

    const opener = bracket === 'curly' ? '{' : '['
    if (s[0] !== opener) {
        bracketStack.push(opener)
    }

    for (let i = 0; i < s.length; ++i) {
        const char = s[i]
        if (char === '{' || char === '[' || char === '(') {
            bracketStack.push(char)
        } else if (char === '}') {
            const openPos = bracketStack.lastIndexOf('{')
            if (openPos > -1) {
                bracketStack.splice(openPos, 1)
            }
        } else if (char === ']') {
            const openPos = bracketStack.lastIndexOf('[')
            if (openPos > -1) {
                bracketStack.splice(openPos, 1)
            }
        } else if (char === ')') {
            const lastBracket = bracketStack[bracketStack.length - 1]
            if (lastBracket === '(' || lastBracket === '[') {
                bracketStack.pop()
            }
        }

        if (bracketStack.lastIndexOf(opener) < 0) {
            return s.substring(s[0] === opener ? 1 : 0, i)
        }
    }
    return undefined
}

/**
 * If the current position is inside macro{...}, return the range of macro{...} and its argument. Otherwise return undefined
 *
 * @param macro the macro name, with or without the leading '\\'
 * @param position the current position in the document
 * @param document a TextDocument
 */
export function getSurroundingMacroRange(macro: string, position: vscode.Position, document: vscode.TextDocument): {range: vscode.Range, arg: string} | undefined {
    if (!macro.startsWith('\\')) {
        macro = '\\' + macro
    }
    const line = document.lineAt(position.line).text
    const regex = new RegExp('\\' + macro + '{', 'g')
    while (true) {
        const match = regex.exec(line)
        if (!match) {
            break
        }
        const matchPos = match.index
        const openingBracePos = matchPos + macro.length + 1
        const arg = getLongestBalancedString(line.slice(openingBracePos))
        if (arg !== undefined && position.character >= openingBracePos && position.character <= openingBracePos + arg.length + 1) {
            const start = new vscode.Position(position.line, matchPos)
            const end = new vscode.Position(position.line, openingBracePos + arg.length + 1)
            return {range: new vscode.Range(start, end), arg}
        }
    }
    return
}


// export type MacroArgument = {
//     arg: string, // The argument we are looking for
//     index: number // the starting position of the argument
// }

/**
 * @param text a string starting with a macro call
 * @param nth the index of the argument to return
 */
// export function getNthArgument(text: string, nth: number): MacroArgument | undefined {
//     let arg: string = ''
//     let index: number = 0 // start of the nth argument
//     let offset: number = 0 // current offset of the new text to consider
//     for (let i=0; i<nth; i++) {
//         text = text.slice(offset)
//         index += offset
//         const start = text.indexOf('{')
//         if (start === -1) {
//             return
//         }
//         text = text.slice(start)
//         index += start
//         arg = getLongestBalancedString(text)
//         offset = arg.length + 2 // 2 counts '{' and '}'
//     }
//     return {arg, index}
// }

/**
 * Resolve a relative file path to an absolute path using the prefixes `dirs`.
 *
 * @param dirs An array of the paths of directories. They are used as prefixes for `inputFile`.
 * @param inputFile The path of a input file to be resolved.
 * @param suffix The suffix of the input file
 * @return an absolute path or undefined if the file does not exist
 */
export async function resolveFile(dirs: string[], inputFile: string, suffix: string = '.tex'): Promise<string | undefined> {
    if (inputFile.startsWith('/')) {
        dirs.unshift('')
    }
    for (const d of dirs) {
        let inputFilePath = path.resolve(d, inputFile)
        if (path.extname(inputFilePath) === '') {
            inputFilePath += suffix
        }
        if (!await lw.file.exists(inputFilePath) && await lw.file.exists(inputFilePath + suffix)) {
            inputFilePath += suffix
        }
        if (await lw.file.exists(inputFilePath)) {
            return inputFilePath
        }
    }
    return
}

export function resolveFileGlob(dirs: string[], inputGlob: string, suffix: string = '.tex'): string[] {
    if (inputGlob.startsWith('/')) {
        dirs.unshift('')
    }
    for (const d of dirs) {
        let inputFileGlob = path.resolve(d, inputGlob)
        if (path.extname(inputFileGlob) === '') {
            inputFileGlob += suffix
        }
        const paths = glob.sync(inputFileGlob.replaceAll(path.sep, '/'))
        if (paths.length > 0) {
            return paths
        }
    }
    return []
}

/**
 * Return the working folder for a given root file, considering the
 * `latex.build.fromFolder` configuration setting.
 * @param rootFile The path of the root file.
 * @returns The absolute path of the working folder.
 */
export function getWorkingFolder(rootFile: string): string {
    const rootFileUri = lw.file.toUri(rootFile)
    const rootDir = path.dirname(rootFileUri.fsPath)
    let workingFolder: string = rootDir
    const configuration = vscode.workspace.getConfiguration('latex-workshop', rootFileUri)
    const buildFromFolder = configuration.get('latex.build.fromFolder', '')
    if (buildFromFolder) {
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(rootFileUri)
        workingFolder = workspaceFolder ? path.resolve(workspaceFolder.uri.fsPath, buildFromFolder) : path.resolve(rootDir, buildFromFolder)
    }
    return workingFolder
}

/**
 * Return a function replacing placeholders of LaTeX recipes.
 *
 * @param rootFile The path of the root file.
 * @param tmpDir The path of a temporary directory.
 * @returns A function replacing placeholders.
 */
export function replaceArgumentPlaceholders(rootFile: string, tmpDir: string): (arg: string) => string {
    return (arg: string) => {
        const configuration = vscode.workspace.getConfiguration('latex-workshop', lw.file.toUri(rootFile))
        const docker = configuration.get('docker.enabled')

        const workspaceFolder = vscode.workspace.workspaceFolders?.[0]
        const workspaceDir = workspaceFolder?.uri.fsPath.split(path.sep).join('/') || ''
        const rootFileParsed = path.parse(rootFile)
        const docfile = rootFileParsed.name
        const docfileExt = rootFileParsed.base
        const dirW32 = path.normalize(rootFileParsed.dir)
        const dir = dirW32.split(path.sep).join('/')
        const docW32 = path.join(dirW32, docfile)
        const doc = docW32.split(path.sep).join('/')
        const docExtW32 = path.join(dirW32, docfileExt)
        const docExt = docExtW32.split(path.sep).join('/')
        const relativeWorkspaceDir = path.relative(workspaceDir, dir).split(path.sep).join('/')
        const relativeWorkspaceDoc = path.relative(workspaceDir, doc).split(path.sep).join('/')
        const workingFolder = getWorkingFolder(rootFile)
        const relativeWorkingDir = path.relative(workingFolder, dir).split(path.sep).join('/')
        const relativeWorkingDoc = path.relative(workingFolder, doc).split(path.sep).join('/')

        const expandPlaceHolders = (a: string): string => {
            return a.replace(/%DOC%/g, docker ? docfile : doc)
                    .replace(/%DOC_W32%/g, docker ? docfile : docW32)
                    .replace(/%DOC_EXT%/g, docker ? docfileExt : docExt)
                    .replace(/%DOC_EXT_W32%/g, docker ? docfileExt : docExtW32)
                    .replace(/%DOCFILE_EXT%/g, docfileExt)
                    .replace(/%DOCFILE%/g, docfile)
                    .replace(/%DIR%/g, docker ? './' : dir)
                    .replace(/%DIR_W32%/g, docker ? './' : dirW32)
                    .replace(/%TMPDIR%/g, tmpDir)
                    .replace(/%WORKSPACE_FOLDER%/g, docker ? './' : workspaceDir)
                    .replace(/%RELATIVE_DIR%/, docker ? './' : relativeWorkspaceDir)
                    .replace(/%RELATIVE_DOC%/, docker ? docfile : relativeWorkspaceDoc)
                    .replace(/%RELATIVE_CWD_DIR%/, docker ? './' : relativeWorkingDir)
                    .replace(/%RELATIVE_CWD_DOC%/, docker ? docfile : relativeWorkingDoc)

        }
        const outDirW32 = path.normalize(expandPlaceHolders(configuration.get('latex.outDir') as string))
        const outDir = outDirW32.split(path.sep).join('/')
        const auxDir = path.normalize(expandPlaceHolders(configuration.get('latex.auxDir') as string)).split(path.sep).join('/')
        // Replace %AUXDIR% first as its default value is %OUTDIR%
        return expandPlaceHolders(arg).replace(/%AUXDIR%/g, auxDir).replace(/%OUTDIR%/g, outDir).replace(/%OUTDIR_W32%/g, outDirW32)
    }
}
