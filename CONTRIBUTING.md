# Contribute

The most useful submission is a small synthetic trace that proves a rule wrong. Include the exact expected and observed call numbers and a neighboring case that should stay quiet. Remove credentials and proprietary material. Do not post a full personal transcript.

Node 22+ is required. Run `npm ci`, `npm run check` and `node tools/rehearse.mjs`. For UI work, install Playwright separately, keep Chrome available, and run `node tools/browser.cjs <new-screenshot-folder>`. The generated file is dist/site/index.html. Builds embed the shared engine, demo data and a script hash. Do not edit generated files.

Keep command-only detection available as an experimental baseline. New rules need replay evidence and false-alarm controls. If you tune on the included study, label it as development data and evaluate on another sample. No networking or automatic history discovery in the core. Use explicit inputs and opt-in integrations.
