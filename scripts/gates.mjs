import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const apiDir = path.join(root, 'api')
const webDir = path.join(root, 'web')

const violations = []
const seen = new Set()
const childEnv = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', CI: '1' }

function toPosix(p) {
  return p.split(path.sep).join('/')
}

function rel(abs) {
  return toPosix(path.relative(root, abs))
}

function add(id, file, detail = '') {
  const normalized = path.isAbsolute(file) ? rel(file) : toPosix(file).replace(/^\.\//, '')
  const key = `${id}|${normalized}|${detail}`
  if (seen.has(key)) return
  seen.add(key)
  violations.push({ id, file: normalized, detail })
}

function run(script, args, cwd = root) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: childEnv,
  })
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'balcao-gates-'))
}

// ---------------------------------------------------------------------------
// G1: tsc --noEmit --pretty false em api e web
// ---------------------------------------------------------------------------
function checkTypes() {
  const targets = [
    { cwd: apiDir, prefix: 'api' },
    { cwd: webDir, prefix: 'web' },
  ]
  for (const { cwd, prefix } of targets) {
    const tscBin = path.join(cwd, 'node_modules/typescript/bin/tsc')
    if (!fs.existsSync(tscBin)) {
      add('G1', `${prefix}/tsconfig.json`, 'typescript ausente')
      continue
    }
    const res = run(tscBin, ['--noEmit', '--pretty', 'false'], cwd)
    const output = `${res.stdout || ''}\n${res.stderr || ''}`
    let found = false
    for (const line of output.split(/\r?\n/)) {
      const m = line.match(/^(.+?)\(\d+,\d+\): error TS\d+:/)
      if (!m) continue
      found = true
      const raw = m[1].replace(/\\/g, '/')
      const file = path.isAbsolute(m[1]) ? rel(m[1]) : raw.startsWith(`${prefix}/`) ? raw : `${prefix}/${raw.replace(/^\.\//, '')}`
      add('G1', file)
    }
    if (res.status !== 0 && !found) {
      const extra = output.trim().split(/\r?\n/).slice(0, 1).join(' ')
      add('G1', `${prefix}/tsconfig.json`, extra ? 'erro no tsc' : '')
    }
  }
}

// ---------------------------------------------------------------------------
// G2: ESLint (typescript-eslint) em api/src e web/src
// ---------------------------------------------------------------------------
function checkLint() {
  const eslintBin = path.join(root, 'node_modules/eslint/bin/eslint.js')
  if (!fs.existsSync(eslintBin)) {
    add('G2', 'eslint.config.mjs', 'eslint ausente')
    return
  }
  const res = run(eslintBin, ['--max-warnings', '0', '--format', 'json', 'api/src', 'web/src'])
  let results
  try {
    results = JSON.parse(res.stdout || '[]')
  } catch {
    add('G2', 'eslint.config.mjs', 'saida invalida')
    return
  }
  for (const item of results) {
    if (Array.isArray(item.messages) && item.messages.length > 0) {
      add('G2', item.filePath)
    }
  }
}

// ---------------------------------------------------------------------------
// G3: testes unitarios da API (Vitest)
// ---------------------------------------------------------------------------
function checkTests() {
  const vitestBin = path.join(apiDir, 'node_modules/vitest/vitest.mjs')
  if (!fs.existsSync(vitestBin)) {
    add('G3', 'api/vitest.config.mts', 'vitest ausente')
    return
  }
  const dir = tempDir()
  const reportFile = path.join(dir, 'vitest.json')
  try {
    const res = run(vitestBin, ['run', '--reporter=json', `--outputFile=${reportFile}`], apiDir)
    if (fs.existsSync(reportFile)) {
      let report
      try {
        report = JSON.parse(fs.readFileSync(reportFile, 'utf8'))
      } catch {
        report = null
      }
      if (report && Array.isArray(report.testResults)) {
        for (const tr of report.testResults) {
          const failedTests = Array.isArray(tr.assertionResults)
            ? tr.assertionResults.some((a) => a.status === 'failed')
            : false
          if (tr.status === 'failed' || failedTests) {
            const file = tr.name || ''
            add('G3', path.isAbsolute(file) ? rel(file) : toPosix(file))
          }
        }
        return
      }
    }
    if (res.status !== 0) {
      const out = `${res.stdout || ''}\n${res.stderr || ''}`
      const failed = [...out.matchAll(/FAIL\s+(\S+\.test\.ts)/g)].map((m) => m[1])
      if (failed.length > 0) {
        for (const f of failed) add('G3', `api/${f.replace(/\\/g, '/')}`)
      } else {
        add('G3', 'api/vitest.config.mts', 'vitest falhou')
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------
// Varredura de imports com a API do TypeScript (G4-G8, G11, G12)
// ---------------------------------------------------------------------------
const SCAN_EXTS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'])

function walk(dir, exts = SCAN_EXTS) {
  const out = []
  if (!fs.existsSync(dir)) return out
  const stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop()
    let entries
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git' || entry.name === '.balcao') {
        continue
      }
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(full)
      } else if (entry.isFile() && exts.has(path.extname(entry.name))) {
        out.push(full)
      }
    }
  }
  return out
}

function scriptKind(file) {
  const ext = path.extname(file)
  if (ext === '.tsx') return ts.ScriptKind.TSX
  if (ext === '.jsx') return ts.ScriptKind.JSX
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

function isStringLiteralLike(node) {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
}

function collectImports(sourceFile) {
  const imports = []
  function addImport(specifier, typeOnly = false) {
    imports.push({ specifier, typeOnly })
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) && isStringLiteralLike(node.moduleSpecifier)) {
      addImport(node.moduleSpecifier.text, Boolean(node.importClause && node.importClause.isTypeOnly))
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && isStringLiteralLike(node.moduleSpecifier)) {
      addImport(node.moduleSpecifier.text, node.isTypeOnly)
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      isStringLiteralLike(node.moduleReference.expression)
    ) {
      addImport(node.moduleReference.expression.text, node.isTypeOnly)
    } else if (ts.isImportTypeNode(node)) {
      if (ts.isLiteralTypeNode(node.argument) && isStringLiteralLike(node.argument.literal)) {
        addImport(node.argument.literal.text, true)
      }
    } else if (ts.isCallExpression(node)) {
      const arg = node.arguments[0]
      if (arg && isStringLiteralLike(arg)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          addImport(arg.text)
        } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
          addImport(arg.text)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return imports
}

function packageName(specifier) {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('#')) return null
  if (specifier.startsWith('@')) return specifier.split('/').slice(0, 2).join('/')
  return specifier.split('/')[0]
}

const RESOLVE_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.d.ts']

function resolveRelative(fromFile, specifier) {
  const base = specifier.startsWith('/')
    ? path.join(root, specifier)
    : path.resolve(path.dirname(fromFile), specifier)
  const candidates = [base]
  const ext = path.extname(base)
  if (ext && ['.js', '.jsx', '.mjs', '.cjs'].includes(ext)) {
    const stem = base.slice(0, -ext.length)
    for (const e of ['.ts', '.tsx', '.mts', '.cts', '.d.ts']) candidates.push(stem + e)
  } else if (!ext) {
    for (const e of RESOLVE_EXTS) candidates.push(base + e)
    for (const e of RESOLVE_EXTS) candidates.push(path.join(base, `index${e}`))
  }
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
    } catch {
      // segue para o proximo candidato
    }
  }
  return base
}

function isProcessExpression(node) {
  if (!node) return false
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node)) {
    return isProcessExpression(node.expression)
  }
  if (ts.isIdentifier(node) && node.text === 'process') return true
  if (ts.isPropertyAccessExpression(node) && node.name.text === 'process') return true
  return false
}

function isImportMeta(node) {
  return (
    ts.isMetaProperty(node) &&
    node.keywordToken === ts.SyntaxKind.ImportKeyword &&
    node.name.text === 'meta'
  )
}

function hasEnvAccess(sourceFile, kind) {
  let found = false
  function visit(node) {
    if (found) return
    if (kind === 'process') {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'env' && isProcessExpression(node.expression)) {
        found = true
        return
      }
      if (ts.isElementAccessExpression(node) && isProcessExpression(node.expression)) {
        const arg = node.argumentExpression
        if (arg && isStringLiteralLike(arg) && arg.text === 'env') {
          found = true
          return
        }
      }
    } else if (kind === 'importMeta') {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'env' && isImportMeta(node.expression)) {
        found = true
        return
      }
      if (ts.isElementAccessExpression(node) && isImportMeta(node.expression)) {
        const arg = node.argumentExpression
        if (arg && isStringLiteralLike(arg) && arg.text === 'env') {
          found = true
          return
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return found
}

const G12_PATTERNS = [
  /\blocalhost\b/i,
  /\b127\.0\.0\.1\b/,
  /\/tmp\/balcao/i,
  /\b5432\b/,
  /:(?:4000|5173)\b/,
]

function hasHardcodedInstanceLiteral(sourceFile) {
  let found = false
  function visit(node) {
    if (found) return
    const pieces = []
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) pieces.push(node.text)
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) pieces.push(node.text)
    else if (ts.isJsxText(node)) pieces.push(node.text)
    for (const piece of pieces) {
      if (G12_PATTERNS.some((rx) => rx.test(piece))) {
        found = true
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return found
}

function isUnder(file, prefix) {
  const clean = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix
  return file === clean || file.startsWith(`${clean}/`)
}

function checkArchitecture() {
  const apiFiles = walk(path.join(root, 'api/src'))
  const webFiles = walk(path.join(root, 'web'))

  for (const file of apiFiles) {
    const sourceFile = ts.createSourceFile(
      file,
      fs.readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      scriptKind(file),
    )
    const imports = collectImports(sourceFile)
    const relFile = rel(file)

    for (const { specifier } of imports) {
      const pkg = packageName(specifier)
      const relative = specifier.startsWith('.') || specifier.startsWith('/')
      const resolved = relative ? rel(resolveRelative(file, specifier)) : null

      // G4: nada em api/src/http/ importa @prisma/client ou repositories
      if (isUnder(relFile, 'api/src/http/')) {
        if (pkg === '@prisma/client' || (resolved !== null && isUnder(resolved, 'api/src/repositories'))) {
          add('G4', relFile)
        }
      }

      // G6: nada em api/src/services/ importa express, multer ou http
      if (isUnder(relFile, 'api/src/services/')) {
        if (
          pkg === 'express' ||
          pkg === 'multer' ||
          (resolved !== null && isUnder(resolved, 'api/src/http'))
        ) {
          add('G6', relFile)
        }
      }

      // G7: openai so em api/src/integrations/
      if (pkg === 'openai' && !isUnder(relFile, 'api/src/integrations/')) {
        add('G7', relFile)
      }

      // G11: @prisma/client so em api/src/repositories/
      if (pkg === '@prisma/client' && !isUnder(relFile, 'api/src/repositories/')) {
        add('G11', relFile)
      }
    }

    // G5 (api): process.env so em api/src/config/
    if (!isUnder(relFile, 'api/src/config/') && hasEnvAccess(sourceFile, 'process')) {
      add('G5', relFile)
    }

    // G12: literais de instancia proibidos
    if (hasHardcodedInstanceLiteral(sourceFile)) {
      add('G12', relFile)
    }
  }

  for (const file of webFiles) {
    const sourceFile = ts.createSourceFile(
      file,
      fs.readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      scriptKind(file),
    )
    const imports = collectImports(sourceFile)
    const relFile = rel(file)

    for (const { specifier } of imports) {
      if (specifier.startsWith('.') || specifier.startsWith('/')) {
        const resolved = rel(resolveRelative(file, specifier))
        // G8: nada em web/ importa arquivos de api/
        if (isUnder(resolved, 'api/')) {
          add('G8', relFile)
        }
      }
    }

    // G5 (web): import.meta.env so em web/src/config/
    if (isUnder(relFile, 'web/src/') && !isUnder(relFile, 'web/src/config/')) {
      if (hasEnvAccess(sourceFile, 'importMeta')) {
        add('G5', relFile)
      }
    }

    // G12: literais de instancia proibidos
    if (isUnder(relFile, 'web/src/') && hasHardcodedInstanceLiteral(sourceFile)) {
      add('G12', relFile)
    }
  }
}

// ---------------------------------------------------------------------------
// G9: ciclos com Madge em api/src e web/src
// ---------------------------------------------------------------------------
function checkCycles() {
  const madgeBin = path.join(root, 'node_modules/madge/bin/cli.js')
  if (!fs.existsSync(madgeBin)) {
    add('G9', 'api/src', 'madge ausente')
    return
  }
  const targets = [
    { dir: 'api/src', prefix: 'api/src' },
    { dir: 'web/src', prefix: 'web/src' },
  ]
  for (const { dir, prefix } of targets) {
    const res = run(madgeBin, ['--circular', '--extensions', 'ts,tsx', '--json', dir])
    const stdout = res.stdout || ''
    let cycles
    try {
      cycles = JSON.parse(stdout)
    } catch {
      const start = stdout.indexOf('[')
      const end = stdout.lastIndexOf(']')
      if (start >= 0 && end > start) {
        try {
          cycles = JSON.parse(stdout.slice(start, end + 1))
        } catch {
          cycles = null
        }
      } else {
        cycles = null
      }
    }
    if (!Array.isArray(cycles)) continue
    for (const cycle of cycles) {
      if (!Array.isArray(cycle)) continue
      for (const item of cycle) {
        const entry = typeof item === 'object' && item !== null ? item.name || '' : String(item)
        if (!entry) continue
        const clean = toPosix(entry).replace(/^\.\//, '')
        const file = clean.startsWith(`${prefix}/`) ? clean : `${prefix}/${clean}`
        add('G9', file)
      }
    }
  }
}

// ---------------------------------------------------------------------------
// G10: Knip (arquivos, exports, tipos e dependencias sem uso) em api e web
// ---------------------------------------------------------------------------
function checkDeadCode() {
  const knipBin = path.join(root, 'node_modules/knip/bin/knip.js')
  if (!fs.existsSync(knipBin)) {
    add('G10', 'knip.json', 'knip ausente')
    return
  }
  const res = run(knipBin, ['--no-progress', '--reporter', 'json', '--workspace', 'api', '--workspace', 'web'])
  let report
  try {
    report = JSON.parse(res.stdout || '{}')
  } catch {
    add('G10', 'knip.json', 'saida invalida')
    return
  }

  for (const file of Array.isArray(report.files) ? report.files : []) {
    if (typeof file === 'string' && (isUnder(file, 'api/') || isUnder(file, 'web/'))) {
      add('G10', file)
    }
  }

  for (const issue of Array.isArray(report.issues) ? report.issues : []) {
    if (!issue || typeof issue.file !== 'string') continue
    const file = issue.file
    if (!isUnder(file, 'api/') && !isUnder(file, 'web/')) continue

    for (const depKey of ['dependencies', 'devDependencies', 'optionalPeerDependencies']) {
      const list = issue[depKey]
      if (!Array.isArray(list)) continue
      for (const dep of list) {
        const name = typeof dep === 'string' ? dep : dep && dep.name
        if (name) add('G10', file, name)
      }
    }

    for (const exportKey of ['exports', 'types', 'nsExports', 'nsTypes']) {
      const list = issue[exportKey]
      if (Array.isArray(list) && list.length > 0) add('G10', file)
    }
  }
}

const checks = [
  ['G1', checkTypes],
  ['G2', checkLint],
  ['G3', checkTests],
  ['G4-G8/G11/G12', checkArchitecture],
  ['G9', checkCycles],
  ['G10', checkDeadCode],
]

for (const [, fn] of checks) {
  try {
    fn()
  } catch (err) {
    process.stderr.write(`erro interno no gate: ${err && err.stack ? err.stack : String(err)}\n`)
    process.exitCode = 2
  }
}

function idNumber(id) {
  return Number(id.replace(/^G/, '')) || 0
}

violations.sort((a, b) => {
  const byId = idNumber(a.id) - idNumber(b.id)
  if (byId !== 0) return byId
  const byFile = a.file.localeCompare(b.file, 'en')
  if (byFile !== 0) return byFile
  return a.detail.localeCompare(b.detail, 'en')
})

if (violations.length > 0) {
  for (const v of violations) {
    process.stdout.write(`${v.id} ${v.file}${v.detail ? ` ${v.detail}` : ''}\n`)
  }
  if (process.exitCode === undefined || process.exitCode === 0) process.exitCode = 1
} else {
  process.stdout.write('gates: ok\n')
}
