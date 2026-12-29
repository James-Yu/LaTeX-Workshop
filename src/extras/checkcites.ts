import { EOL } from 'os'
import { lw } from '../lw'
import * as fs from 'fs'
import * as path from 'path'

const logger = lw.log('Citations', 'Linter')

export function checkCitations() {
  logger.log('Checking citations.')
  const rootPath = lw.root.file.path
  if (!rootPath) {
    logger.log('No root file found.')
    return []
  }
  const auxFile = path.resolve(path.dirname(rootPath), lw.file.getAuxDir(rootPath), path.basename(`${lw.file.getJobname(rootPath)}.aux`))
  if (!fs.existsSync(auxFile)) {
    logger.log(`File ${auxFile} not found.`)
    return []
  }

  const {stdout, error} = lw.external.sync('checkcites', ['-u', auxFile], {
    cwd: lw.root.dir.path,
  })
  if (error) {
    logger.logError('Error checking citations.', error)
    return []
  }

  const result = stdout
    .toString()
    .split(EOL)
    .filter(l => l.startsWith('=>'))
    .map(l => l.slice(2).trim())

  logger.log(`Found ${result.length} unused citation(s).`)
  return result
}
