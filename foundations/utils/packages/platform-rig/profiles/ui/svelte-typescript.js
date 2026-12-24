// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// TypeScript step for Svelte 5, used together with svelte-preprocess.
// TypeScript drops an import that the script itself does not use. The components here often use an
// import only in the markup or as a $store. svelte-preprocess kept those imports up to Svelte 4 and
// asks for `verbatimModuleSyntax` since Svelte 5, which would need `import type` in every component.
// This step keeps an import when its name also appears in the markup or as $name.

const marker = '"svelte-typescript";'
const word = (name) => name.replace(/\$/g, '\\$')

const script = (ts) => ({ content, markup, filename, attributes }) => {
  if (attributes.lang !== 'ts') return
  const names = []
  const file = ts.createSourceFile('component.ts', content, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
  for (const node of file.statements) {
    const clause = ts.isImportDeclaration(node) ? node.importClause : undefined
    if (clause === undefined || clause.isTypeOnly) continue
    if (clause.name !== undefined) names.push(clause.name.text)
    const bindings = clause.namedBindings
    if (bindings === undefined) continue
    if (ts.isNamespaceImport(bindings)) names.push(bindings.name.text)
    else names.push(...bindings.elements.filter((it) => !it.isTypeOnly).map((it) => it.name.text))
  }
  const html = markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<script[\s\S]*?<\/script>/g, '')
  const kept = names.filter(
    (name) =>
      new RegExp(`(^|[^\\w$.])\\$?${word(name)}(?![\\w$])`).test(html) ||
      new RegExp(`(^|[^\\w$])\\$${word(name)}(?![\\w$])`).test(markup)
  )
  const result = ts.transpileModule(`${content}\n;${marker}\n[${kept.join(', ')}]`, {
    fileName: `${filename ?? 'component.svelte'}.ts`,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2021,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      sourceMap: true
    }
  })
  const failed = (result.diagnostics ?? []).filter((it) => it.category === ts.DiagnosticCategory.Error)
  if (failed.length > 0) {
    throw new Error(`${filename}: ${ts.flattenDiagnosticMessageText(failed[0].messageText, '\n')}`)
  }
  // A statement, as TypeScript leaves out a comment behind a script that only has types.
  const end = result.outputText.lastIndexOf(marker)
  if (end < 0) throw new Error(`${filename}: marker is missing after the TypeScript step`)
  const map = JSON.parse(result.sourceMapText)
  map.sources = [filename]
  const { lang, ...rest } = attributes
  return { code: result.outputText.slice(0, end), map, attributes: rest }
}

// Runs before svelte-preprocess, which then finds plain JavaScript and only handles the styles.
module.exports = (ts) => ({ name: 'svelte-typescript', script: script(ts) })
