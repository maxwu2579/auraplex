//
// Copyright © 2026 Auraplex
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//

const crypto = require('crypto')
const ts = require('typescript')

const VERSION = '3'

// Turns an ES module of a dependency into the CommonJS form jest runs, as Node does on require(esm)
module.exports = {
  getCacheKey (source, path) {
    return crypto.createHash('sha1').update(VERSION).update(path).update(source).digest('hex')
  },
  process (source, path) {
    if (!/\b(?:import|export)\b/.test(source)) return { code: source }
    const { outputText } = ts.transpileModule(
      source.replace(/\bimport\.meta\.url\b/g, "require('url').pathToFileURL(__filename).href"),
      {
        // .mjs would be left as an ES module
        fileName: path.replace(/\.mjs$/, '.js'),
        compilerOptions: { allowJs: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
      }
    )
    return { code: outputText }
  }
}
