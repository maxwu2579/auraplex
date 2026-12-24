module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/?(*.)+(spec|test).[jt]s?(x)'],
  ...require('@hcengineering/platform-rig/profiles/node/jest-esm.js')
}
