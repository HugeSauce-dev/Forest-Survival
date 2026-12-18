# Counter-Strike 3D

A browser-based, CS2-inspired first-person tactical shooter built with Three.js. This is an original fan-style prototype using assets stored in this repository; it is not an official Counter-Strike product or an exact recreation of Valve's proprietary game.

## Play

Deploy on the Vercel project connected to this repository, or run locally:

```bash
npm install
npm run dev
```

## Controls

- **Desktop:** WASD move, mouse aim, left-click fire, 1–7 switch weapons, R reload, Shift sprint, hold E to plant at a marked bomb site.
- **Android / touch:** left pad move, drag the game view to aim, FIRE shoot, RELOAD reload, PLANT hold to plant at a marked site.

## Implemented

- Imported 3D Dust2 environment with walkable-surface sampling, wall collision, spawn placement, desert sky, lighting, fog and surface detail.
- Desert-soldier player avatar and rigged soldier opponents, with the repository locomotion, idle, jump/climb, action and weapon-combat animation packs.
- AK-47 GLB plus P90, pistol, revolver, rifle, shotgun and sniper weapon models; first-person weapon view, muzzle flash, shell ejection, recoil, reload, ammo and weapon switching.
- Six opposing bots, pursuit and attack behavior, health and armor, hit markers, headshots, projectiles, impact marks and kill feed.
- A/B bomb-site markers sampled from walkable parts of the imported map, hold-to-plant interaction, a timed bomb, bot defuse behavior, round wins/losses and team score.
- Randomized repository footstep and impact sound pools.
- Responsive desktop and Android controls with mobile rendering limits.

## Build

```bash
npm run build
```

Some repository assets are source archives or authoring formats (such as ZIP, Blend, OBJ and FBX duplicates); the browser game loads optimized GLB/FBX and audio assets directly where appropriate. This prototype is not a networked competitive game and does not yet reproduce every CS2 system, map detail, animation or weapon behavior.
