import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const packageRoot = resolve(import.meta.dirname, '..')
const repoRoot = resolve(packageRoot, '..', '..')
const artifactsRoot = resolve(repoRoot, 'artifacts')
const libArtifactRoot = resolve(artifactsRoot, 'lib')
const npmArtifactRoot = resolve(artifactsRoot, 'npm')

await rm(libArtifactRoot, { recursive: true, force: true })
await mkdir(libArtifactRoot, { recursive: true })
await mkdir(npmArtifactRoot, { recursive: true })

await cp(resolve(packageRoot, 'bundle'), libArtifactRoot, { recursive: true })
await cp(resolve(packageRoot, 'dist'), resolve(libArtifactRoot, 'types'), { recursive: true })

const packageJson = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'))

const manifest = {
  name: packageJson.name,
  version: packageJson.version,
  generatedAt: new Date().toISOString(),
  npmArtifact: {
    packageRoot: 'packages/editor',
    packCommand: 'pnpm --filter @block-editor/editor pack:npm',
  },
  libArtifact: {
    directory: 'artifacts/lib',
    entry: 'block-editor.es.js',
    umd: 'block-editor.umd.js',
    css: 'block-editor.css',
    typesDirectory: 'types',
  },
}

await writeFile(resolve(artifactsRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
