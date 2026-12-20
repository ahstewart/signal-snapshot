const CopyWebpackPlugin = require('copy-webpack-plugin');

module.exports = {
  webpack: function(config, env) {
    config.resolve.fallback = {
      fs: false,
      path: false,
      crypto: false,
    };

    config.plugins.push(
      new CopyWebpackPlugin({
        patterns: [
          {
            from: 'node_modules/sql.js/dist/sql-wasm.wasm',
            to: '../public/sql-wasm.wasm',
          },
        ],
      })
    );

    if (env === 'production') {
      // Don't publish source maps: they expose the full source (including any embedded data).
      config.devtool = false;
      // CRA inlines the webpack runtime as an inline <script>, which the Content-Security-Policy
      // in public/index.html (script-src 'self') blocks. Emit it as a normal file instead.
      config.plugins = config.plugins.filter(
        (p) => p.constructor && p.constructor.name !== 'InlineChunkHtmlPlugin'
      );
    } else {
      // The default dev devtool uses eval(), which the CSP blocks. Use a non-eval source map so the
      // dev server enforces the same policy as production.
      config.devtool = 'cheap-module-source-map';
    }

    return config;
  },
  devServer: function(configFunction) {
    return function(proxy, allowedHost) {
      const config = configFunction(proxy, allowedHost);
      config.headers = {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      };
      return config;
    };
  },
};
