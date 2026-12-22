import fs from 'node:fs/promises'
import path from 'node:path'

/** Where original statement files are kept: WALLET_UPLOADS_DIR, or ./uploads. */
export const uploadsDir = () => process.env.WALLET_UPLOADS_DIR || path.resolve(process.cwd(), 'uploads')

/**
 * Saves an uploaded file as "<name>-original<ext>" (the naming the app has always used), adding
 * -1, -2… if that name is taken. Returns the name it was saved under.
 */
export async function saveUpload(originalName: string, data: Buffer): Promise<string> {
  const dir = uploadsDir()
  await fs.mkdir(dir, { recursive: true })
  // Only the file's own name, never a path from the browser.
  const safe = path.basename(originalName).replace(/[/\\\0]/g, '') || 'upload'
  const ext = path.extname(safe)
  const base = safe.slice(0, safe.length - ext.length) || 'upload'
  for (let n = 0; ; n += 1) {
    const filename = `${base}-original${n ? `-${n}` : ''}${ext}`
    try {
      await fs.writeFile(path.join(dir, filename), data, { flag: 'wx' })
      return filename
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

/** The text of a saved upload, or null if the file is gone. */
export async function readUpload(filename: string): Promise<string | null> {
  try {
    return await fs.readFile(path.join(/*turbopackIgnore: true*/ uploadsDir(), path.basename(filename)), 'utf8')
  } catch {
    return null
  }
}

/** Removes a saved upload; a file that is already gone is fine. */
export async function deleteUpload(filename: string) {
  // The folder is only known at runtime; tell the bundler not to trace the whole project for it.
  await fs.rm(path.join(/*turbopackIgnore: true*/ uploadsDir(), path.basename(filename)), { force: true })
}
