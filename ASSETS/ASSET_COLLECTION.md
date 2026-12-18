# CS2-Style Game Asset Collection

This is a curated acquisition list for the Forest-Survival / CS2-style Three.js game. The Dust2 GLB, AK-47 GLB, and rigged soldier GLB already in the repository are intentionally not duplicated here.

## Existing assets in this repository
- `de_dust2_-_cs_map.glb` — existing Dust2 environment.
- `rifle__ak-47_ver.2_weapon_model_cs2.glb` — existing AK-47.
- `american_soldier_rigged.glb` — existing soldier character.

## Weapons
- [Quaternius Low Poly Guns Pack](https://opengameart.org/content/low-poly-guns-pack) — 40 models; FBX/OBJ/Blend; CC0. Useful as placeholder weapon variety; not photorealistic.
- [Quaternius Animated Guns Pack](https://quaternius.com/packs/animatedguns.html) — six animated weapons; FBX/OBJ/Blend; CC0. Check animation clips and scale before integration.
- [CC0 Assault Rifle Mark 1](https://verzatiledev.itch.io/assault-rifle) — FBX, rifle and detachable magazine; CC0.

## Player and enemy characters
- [Vinish.Dev free animated soldiers](https://vinish.dev/free-3d-models/soldiers) — downloadable GLBs, rigged with idle/walk/run clips; CC BY 4.0. Add the required credit in game credits.
- [Poly Molly Soldier](https://polymolly.dev/characters/soldier) — GLB/FBX, humanoid rig; free license permits commercial use, no credit required (review the linked license).
- [Cole the Soldier](https://grigory-petrov.itch.io/soldier-cole) — GLB/FBX, rigged, idle/walk/run/jump/death, PBR textures; verify the creator's current license terms on the download page.

## Character animations
- [Mixamo](https://www.mixamo.com/) — free character auto-rigging and motion-captured animation library. Export animations for the selected character skeleton. Review Adobe's current terms before release; Mixamo is not listed as CC0.
- Recommended clips to acquire: idle, walk, run, crouch idle, crouch walk, jump, reload, hit reaction, death, and weapon-ready/aim poses. Weapon-specific first-person reload/fire animations may need to be authored separately.

## Dust2-style environment materials
Poly Haven textures are CC0 and provide PBR maps. Use 1K or 2K textures for mobile performance; reserve 4K for close-up assets.
- [Poly Haven texture library](https://polyhaven.com/textures)
- [Concrete](https://polyhaven.com/a/concrete)
- [Concrete Brick Wall 001](https://polyhaven.com/a/concrete_brick_wall_001)
- [Concrete Pavement](https://polyhaven.com/a/concrete_pavement)
- [Plaster Brick 01](https://polyhaven.com/a/plaster_brick_01)
- [Pavement 02](https://polyhaven.com/a/pavement_02)

## Audio
- [Modern Military Weapons SFX Mini](https://hamsunqiu.itch.io/military-sfx-mini-free-12-cc0-gun-explosion-sounds) — 12 WAV weapon/explosion sounds; CC0.
- [Modern Military Weapons Sound Pack](https://hamsunqiu.itch.io/modern-military-weapons-sound-pack-38-wav-cc0) — larger weapon, reload, and explosion collection; CC0 as stated by creator.
- [Kenney Impact Sounds](https://kenney.nl/assets/impact-sounds) — 130 CC0 impact/foley sounds.
- [Kenney RPG Audio](https://kenney.nl/assets/rpg-audio) — 50 CC0 audio assets, including foley/weapon/footstep categories.

## Suggested repository layout after downloading
```
public/
  assets/
    models/
      characters/
      weapons/
      props/
    textures/
      environment/
      weapons/
      characters/
    audio/
      weapons/
      footsteps/
      impacts/
      ambience/
    animations/
      characters/
      weapons/
ASSETS/
  ASSET_COLLECTION.md
  THIRD_PARTY_CREDITS.md
```

## Integration and performance rules
1. Prefer GLB/glTF for Three.js. Convert FBX/OBJ/Blend assets to GLB with Blender, preserving armatures, animation clips, and embedded textures.
2. Keep first-person weapon geometry separate from the world weapon model; use dedicated viewmodel positioning and animation.
3. Reuse one humanoid skeleton/animation set across bots where possible.
4. Compress textures (KTX2/Basis where supported), use 1K/2K maps, and avoid loading unused assets.
5. Keep each downloaded asset's original license file and record creator, source URL, license, and any attribution in `THIRD_PARTY_CREDITS.md`.
6. Do not copy Counter-Strike 2 proprietary game files, Valve assets, logos, sounds, or map exports unless you have the rights to use them. These links are independent third-party assets, not official CS2 assets.

## Integration status

The game now loads these repository assets:
- Dust2 GLB map and AK-47 GLB.
- Desert soldier and rigged American soldier GLBs.
- All five character animation packs: locomotion, idles, jumps/climbing, actions and weapon combat.
- P90, pistol, revolver, rifle, shotgun and sniper FBX models.
- Randomized concrete footsteps and generic, metal, wood, glass and soft impact audio pools.
- The concrete 1K PBR package remains available for future map-material work; it is not overlaid indiscriminately on the imported map's own materials.
- ZIP, Blend and OBJ copies remain source/authoring assets; the browser game loads runtime-friendly models and sounds rather than every duplicate.

External resources above remain a curated acquisition list, not downloaded assets. Keep original license and attribution records with any new third-party downloads.
