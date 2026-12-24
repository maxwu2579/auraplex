module.exports = {
  extends: ['./node_modules/@hcengineering/platform-rig/profiles/ui/eslint.config.json'],
  // The Svelte parser in use does not know <svelte:boundary> yet
  ignorePatterns: ['src/components/Component.svelte'],
  parserOptions: { tsconfigRootDir: __dirname }
}
