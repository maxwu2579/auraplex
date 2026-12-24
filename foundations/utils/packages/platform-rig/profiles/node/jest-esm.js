//
// Copyright © 2026 Auraplex
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//

// Dependencies that are published as ES modules only. Node can require them, jest can not.
const esmOnly = [
  'css-what',
  'decode-uri-component',
  'dom-serializer',
  'domelementtype',
  'domhandler',
  'domutils',
  'entities',
  'htmlparser2',
  'pdfjs-dist',
  'stream-chain',
  'stream-json'
]

// Spread into a jest config: module.exports = { ..., ...require('@hcengineering/platform-rig/profiles/node/jest-esm.js') }
module.exports = {
  transform: {
    '^.+\\.tsx?$': 'ts-jest',
    '[/\\\\]node_modules[/\\\\].+\\.m?js$': require.resolve('./jest-esm-transform.js')
  },
  transformIgnorePatterns: [`[/\\\\]node_modules[/\\\\](?!\\.pnpm[/\\\\]|(?:${esmOnly.join('|')})[/\\\\])`]
}
