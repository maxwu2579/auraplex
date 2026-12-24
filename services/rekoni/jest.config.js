module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // The first test also has to load pdfjs, which takes a while without a jest cache
  testTimeout: 60000,
  testMatch: ['**/?(*.)+(spec|test).[jt]s?(x)'],
  roots: ["./src"],
  coverageReporters: ["text-summary", "html"],
  ...require('@hcengineering/platform-rig/profiles/node/jest-esm.js')
}
