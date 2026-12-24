const typescript = require('typescript')
const sveltePreprocess = require('svelte-preprocess')
const svelteTypescript = require('./svelte-typescript.js')

module.exports = {
  preprocess: [
    // The same step the web build uses, so that svelte-check sees the same code
    svelteTypescript(typescript),
    sveltePreprocess({
      scss: {
        // This is expected as svelte-preprocess hasn't fully migrated to the modern API yet
        silenceDeprecations: ['legacy-js-api']
      }
    })
  ]
}
