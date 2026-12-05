# Development conventions

- This is a static, Japanese Hyperliquid calculator. Deploy only `site/`.
- Never add wallet connections, account queries, private keys, order execution, analytics, or transmission of user inputs.
- Request only public market data. Preserve manual calculation when the API fails.
- Keep calculations in `site/calculator.js`, using Decimal for monetary calculations and directional price rounding.
- Distinguish entry margin, mark-based margin, gross ROE, net return on margin, and account return.
- Check official API documentation before changing protocol assumptions.
- After relevant changes, run `npm test` and the affected browser tests. Keep all app paths relative for GitHub Pages subdirectories.
- See README.md and docs/HANDOVER.md for calculation definitions and source limitations.
