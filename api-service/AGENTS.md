# Calculation API

- This is separate from the browser UI. Callers explicitly submit calculation inputs.
- Reuse `../site/sdk.js` and the existing calculator; never duplicate financial formulas.
- Keep the service stateless. Do not save or log request bodies, authorization headers or input values.
- Send only fixed public metadata requests to Hyperliquid. Do not accept arbitrary upstream URLs.
- Require bearer authentication unless public access is explicitly configured.
- Bound request sizes and numeric values, return monetary amounts as decimal strings, and disable caching of calculation responses.
