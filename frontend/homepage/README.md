# Smart Campus homepage

From the repository root, run:

```sh
npm --prefix frontend/homepage ci
npm --prefix frontend/homepage run build
```

The build updates `backend/static/homepage/`. Keep both generated files with source changes so the Python preview and production app can serve the homepage directly.

The components come from the official [Aceternity UI registry](https://ui.aceternity.com/components) and [Magic UI registry](https://magicui.design/docs/components/shimmer-button). The homepage keeps their animation logic and adapts the palette, typography, and proportions. Shimmer Button renders an anchor to preserve native navigation. See the [Aceternity license](https://ui.aceternity.com/licence) and [Magic UI license](https://github.com/magicuidesign/magicui/blob/main/LICENSE.md).

## Authentication effects

Run `npm --prefix frontend/homepage run build:auth` to rebuild `backend/static/auth-effects/`. The shared authentication enhancement uses Dimi’s [EyeIcon](https://www.dimi.me/lab/password-input), Magic UI’s [Border Beam](https://magicui.design/docs/components/border-beam) and [Ripple Button](https://magicui.design/docs/components/ripple-button), and the Lucide variant of [shadcn’s Spinner](https://ui.shadcn.com/docs/components/spinner). The Jinja templates retain the native form controls, and the enhancement renders the effects into their existing positions. The same build includes the shared route transition manager.
