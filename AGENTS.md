# Development conventions

- The Japanese calculator UI is static. Deploy only `site/` to GitHub Pages. The independent `api-service/` needs a separate server or Worker.
- Never add wallet connections, account queries, private keys, order execution or analytics. The static website must not transmit user inputs.
- The separately requested API may process caller-supplied calculation inputs in memory. Never persist them, log request bodies, or forward them to the market-data provider.
- Request only public market data. Preserve manual calculation when the API fails.
- Keep calculations in `site/calculator.js`, using Decimal for monetary calculations and directional price rounding.
- Distinguish entry margin, mark-based margin, gross ROE, net return on margin, and account return.
- Check official API documentation before changing protocol assumptions.
- After relevant changes, run `npm test` and the affected browser tests. Keep all app paths relative for GitHub Pages subdirectories.
- See README.md and docs/HANDOVER.md for calculation definitions and source limitations.
