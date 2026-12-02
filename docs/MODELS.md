# Car models: how to replace the prototype bodies

The ten story legends currently use prototype bodies built in code
(`apps/client/src/render/procCar.ts`). To replace one with a model from an AI 3D
generator or an artist, export it to the spec below and change one line.

## Export spec

| What | Requirement |
|---|---|
| Format | glTF 2.0 binary (`.glb`). |
| Units and axes | Metres, Y up, car **facing +Z**, centred on X and Z, wheels touching Y = 0. |
| Size | Real size: about 4 to 5.5 m long and 1.8 to 2.1 m wide. |
| Triangles | 30k to 80k for a hero car (phones). Run it through the optimiser below. |
| Textures | Up to 2048 px, PBR (base colour, metal/roughness, normal). |
| Wheels | Four separate nodes named `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr`, each with its pivot at the wheel's centre, so they can spin and steer. |
| Materials (names matter) | `paint` (the body colour players can change), `glass`, `headlight`, `taillight`, optional `signal`, `chrome`, `rim`. Anything else is kept as-is. |
| Logos | No real brand logos, badges or sponsor names (licensing). |

Prompt tip for AI generators: describe the shape and era ("1990 endurance
prototype, closed cockpit, long tail, big rear wing, fictional livery, no
logos"), not the real car's name.

## Install it

1. Optimise it (smaller download, same look):

```bash
npx @gltf-transform/cli optimize in.glb apps/client/public/models/rotary91.glb --texture-compress webp
```

2. In `packages/sim/src/cars.ts` (the `LEGENDS` list), change that legend's
   file from `'proc:lmp-closed'` to `'models/rotary91.glb'`. The game then
   loads the model using the naming scheme above.
3. Run `npm run dev`, open the garage and check the wheels spin and the paint
   changes colour.

Physics do not depend on the model, so swapping models never affects recorded
runs or the Most Wanted board.
