/**
 * Bundle src/cli.ts + toàn bộ runtime dependencies thành 1 file CJS
 * dist/cli.bundle.js, self-contained (không cần node_modules/.pnpm trên runner).
 */
const { nodeResolve } = require('@rollup/plugin-node-resolve');
const commonjs = require('@rollup/plugin-commonjs');
const typescript = require('@rollup/plugin-typescript');

module.exports = {
  input: 'src/cli.ts',
  output: {
    file: 'dist/cli.bundle.js',
    format: 'cjs',
    esModule: false,
    inlineDynamicImports: true,
  },
  plugins: [
    typescript({ tsconfig: './tsconfig.bundle.json', declaration: false }),
    nodeResolve({ preferBuiltins: true }),
    commonjs(),
  ],
};
