import fs from 'node:fs'
import path from 'node:path'

export const fixturesDir = path.resolve(import.meta.dirname, '..', 'fixtures')

/** A made-up bank export from tests/fixtures/statements. */
export const readStatement = (name: string) => fs.readFileSync(path.join(fixturesDir, 'statements', name), 'utf8')
