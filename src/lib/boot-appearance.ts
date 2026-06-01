// Side-effect module: applies the appearance (theme / accent / font) as early as
// possible and keeps it in sync. Imported before the app in each UI entrypoint's
// main.ts, so it runs before the first render.
//
//   1. apply the localStorage mirror synchronously  -> no theme flash
//   2. apply the authoritative pref once it loads
//   3. re-apply on any pref change                  -> live updates, and picks
//      up edits made from the other page (options <-> popup)

import { prefStore, defaultAppearance } from './pref';
import { applyAppearance, applyMirroredAppearance } from './appearance';

applyMirroredAppearance();

void prefStore.getValue().then((p) => applyAppearance(p.appearance ?? defaultAppearance()));

prefStore.watch((p) => {
  if (p) applyAppearance(p.appearance ?? defaultAppearance());
});
