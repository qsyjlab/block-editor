import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

await Promise.allSettled([
  rm(resolve(root, 'dist'), { recursive: true, force: true }),
  rm(resolve(root, 'bundle'), { recursive: true, force: true }),
])
