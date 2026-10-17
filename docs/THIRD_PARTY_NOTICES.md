# Third-party notices

ClearSpend bundles the following third-party assets into its production build (`dist/`). Everything under `devDependencies` in `package.json` is a build or test tool and is not shipped.

## Fonts

Both typefaces are self-hosted: the font files come from the npm packages below and are copied into `dist/assets/` by Vite at build time. Nothing is loaded from a font CDN.

| Typeface | Package | Version | License | Copyright |
|---|---|---|---|---|
| Literata (variable, optical sizing) | `@fontsource-variable/literata` | 5.3.0 | SIL Open Font License 1.1 | Copyright 2017 The Literata Project Authors (https://github.com/googlefonts/literata) |
| Hanken Grotesk (variable) | `@fontsource-variable/hanken-grotesk` | 5.3.0 | SIL Open Font License 1.1 | Copyright 2021 The Hanken Grotesk Project Authors (https://github.com/marcologous/hanken-grotesk) |

The OFL allows the fonts to be bundled with and used by any software, including commercial software, as long as each distributed copy carries the copyright notice and the license. The full license texts, copied unchanged from the packages, live in [`public/licenses/`](../public/licenses/) and are therefore included in every build at `/licenses/Literata-OFL-1.1.txt` and `/licenses/HankenGrotesk-OFL-1.1.txt`. The font files are used unmodified (no renaming or subsetting beyond what Fontsource publishes), so the Reserved Font Name terms of the OFL are not affected.

When a font package is upgraded, re-copy its `LICENSE` file into `public/licenses/`.

## JavaScript libraries

These runtime dependencies are compiled into the minified bundle. The minifier strips their license comments, so the built JavaScript does not carry their notices on its own; each package's full license text is in its `LICENSE` file under `node_modules/`.

| Package | Version | License |
|---|---|---|
| `react`, `react-dom` | 19.3.0 | MIT |
| `react-router` | 7.18.4 | MIT |
| `dexie`, `dexie-react-hooks` | 4.4.6, 4.4.0 | Apache-2.0 |
| `zod` | 4.6.7 | MIT |
| `papaparse` | 5.7.0 | MIT |
| `lucide-react` (icons; only the icons used are bundled) | 1.55.0 | ISC |
| `@supabase/supabase-js` (loaded only when accounts are configured) | 2.118.0 | MIT |
| `workbox-window` (installed-app updates) | 7.4.1 | MIT |
| Workbox runtime (`workbox-precaching` and related, inside the generated service worker `sw.js`) | 7.4.1 | MIT |

Before distributing a public build, add these notices to the build output as well, for example by emitting a third-party license file during `vite build` (a plugin such as `rollup-plugin-license` can generate one from the installed packages). This has not been set up yet.

## Loaded at runtime, not bundled

- **Plaid Link** (`https://cdn.plaid.com/link/v2/stable/link-initialize.js`): loaded from Plaid's servers only when someone opens Settings → Bank connections → Connect a bank, as Plaid requires. Governed by Plaid's terms, not included in ClearSpend's build.
