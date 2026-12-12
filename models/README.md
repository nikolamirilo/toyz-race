# Source models

Blender exports (`.glb`) go here, one file per model, named in lower-case-with-dashes (`car-pip-squeak.glb`,
`prop-flower-pot.glb`). They are the editable sources and are committed.

`npm run models` optimises them into `public/models/<name>.glb`, which the game loads with
`src/core/models.ts`. See `docs/MODELS.md` for export settings, naming and budgets.
