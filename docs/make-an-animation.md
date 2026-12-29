# Make your own animation

Every trick is a small text file in `clips/`. This guide builds one from start to finish: **Sneaky look**, in which Poco looks left, looks right, and winks. You only need a text editor and [Node.js](https://nodejs.org) 24.

## 1. The smallest animation

Create `clips/sneaky-look.json`:

```json
{
  "id": "sneaky-look", "name": "Sneaky look", "group": "alone", "seconds": 4, "loop": false,
  "keys": [
    { "at": 0, "pose": {} },
    { "at": 0.2, "pose": { "headTilt": -0.4, "lookX": -0.45 } },
    { "at": 1, "pose": { "headTilt": 0, "lookX": 0 } }
  ],
  "cues": []
}
```

- `id` is the name of the file. It has only lowercase letters and dashes.
- `group` decides where it is in the menu: `touch` (With you), `alone` (On their own), `god` (Small miracles) or `helper` (Helping out). Poco does tricks from `alone` without being asked.
- `keys` are the moments that matter. `at` runs from 0, the start, to 1, the end. Poco moves smoothly from one to the next.
- A key only mentions what changes. Everything else stays as it was.

See it:

```sh
npm run sheet -- clips sneaky-look   # draws out/clips/sneaky-look.png
npm start                            # then: Do a trick, On their own, Sneaky look
```

## 2. Timing makes it funny

Right now Poco drifts back slowly. A pause is what makes it sneaky. Repeat a pose to hold it:

```json
{
  "id": "sneaky-look", "name": "Sneaky look", "group": "alone", "seconds": 4, "loop": false,
  "keys": [
    { "at": 0, "pose": {} },
    { "at": 0.12, "pose": { "headTilt": -0.4, "lookX": -0.45, "headY": 3 } },
    { "at": 0.35, "pose": { "lookX": -0.45 } },
    { "at": 0.45, "pose": { "headTilt": 0.4, "lookX": 0.45 } },
    { "at": 0.7, "pose": { "lookX": 0.45 } },
    { "at": 0.8, "pose": { "headTilt": 0, "lookX": 0, "headY": 0, "eyeOpen": -1, "mouth": 0.5, "wag": 2 } },
    { "at": 0.95, "pose": { "eyeOpen": -1 } },
    { "at": 1, "pose": { "eyeOpen": 1, "mouth": 0, "wag": 1 } }
  ],
  "cues": []
}
```

To jump instead of gliding, add `"ease": "snap"` to a key. Poco then holds that pose until the next key.

## 3. Ears, sparkles and a squeak

`cycles` repeat a short movement, here twitching ears. `cues` add something to the picture. `sound` plays when the sound is on.

```json
{
  "id": "sneaky-look", "name": "Sneaky look", "group": "alone", "seconds": 4, "loop": false,
  "keys": [
    { "at": 0, "pose": {} },
    { "at": 0.12, "pose": { "headTilt": -0.4, "lookX": -0.45, "headY": 3 } },
    { "at": 0.35, "pose": { "lookX": -0.45 } },
    { "at": 0.45, "pose": { "headTilt": 0.4, "lookX": 0.45 } },
    { "at": 0.7, "pose": { "lookX": 0.45 } },
    { "at": 0.8, "pose": { "headTilt": 0, "lookX": 0, "headY": 0, "eyeOpen": -1, "mouth": 0.5, "wag": 2 } },
    { "at": 0.95, "pose": { "eyeOpen": -1 } },
    { "at": 1, "pose": { "eyeOpen": 1, "mouth": 0, "wag": 1 } }
  ],
  "cycles": [
    { "from": 0.12, "to": 0.7, "times": 5, "keys": [
      { "at": 0, "pose": { "earL": 0, "earR": 0 } },
      { "at": 0.2, "pose": { "earL": 0.4, "earR": 0.1 } },
      { "at": 1, "pose": { "earL": 0, "earR": 0 } }
    ] }
  ],
  "cues": [{ "kind": "sparkle", "from": 0.78, "to": 0.98, "anchor": "crown" }],
  "sound": { "id": "squeak", "at": 0.8 }
}
```

That is a finished trick. Add a line such as `- **Sneaky look**: left, right, wink.` to the list in the README, run `npm test`, and [open a pull request](../CONTRIBUTING.md).

## Everything a pose can change

| Name | What it does |
|---|---|
| `view` | `front`, `side`, `back`, `belly` or `curl`, or `round` to turn and roll (see below) |
| `facing` | 1 looks right, -1 looks left |
| `bodyY` | moves Poco up (negative) or down |
| `lean` | from the side: chest down (positive) or up. From the front: sways |
| `squash` | squashed (positive) or stretched (negative) |
| `sit`, `lie` | 0 to 1 |
| `headX`, `headY`, `headTilt` | moves and tilts the head. Tilts run from -1 to 1 |
| `earL`, `earR` | -1 to 1 |
| `eyeOpen` | 1 open, 0 closed, -1 happy |
| `eyeSize`, `lookX`, `lookY` | keep `look` within about -0.45 to 0.45 |
| `mouth`, `tongue`, `blush`, `heat` | 0 to 1 |
| `pawL`, `pawR`, `hindL`, `hindR` | -1 to 1 |
| `stepL`, `stepR`, `apart` | front paws standing on something, or spread. Side view only |
| `wag` | 0 still, 1 content, 2 thrilled |
| `haloX`, `haloY`, `haloTilt` | the halo has a life of its own |

### Turning, rolling and sniffing

The first five views are flat pictures, and Poco jumps from one to the next. The `round` view shows Poco from any side, so turning and rolling look smooth. These only work there:

| Name | What it does |
|---|---|
| `turn` | which way Poco stands, in full turns: 0 right, 0.25 towards you, 0.5 left, 0.75 away. Go on to 2 for two rounds |
| `bend` | -1 to 1, curls the back to one side |
| `roll`, `twist` | rolls the body over, in full turns, with the hips behind the shoulders by `twist` |
| `fold` | 0 to 1, bends the front paws while Poco is on the back |
| `nod` | 1 points the nose at the ground, -1 at the sky |
| `ahead` | 0 keeps the face towards you, 1 looks straight ahead |
| `headTurn` | turns only the head, in full turns |
| `headRoll`, `headOver` | spins the face like a wheel, or rolls the head along with the body, in full turns |
| `above` | 0 to 1, looks down on Poco from higher up |
| `shiftX` | moves all of Poco sideways |

To start from the usual sitting Poco, use `"view": "round", "turn": 0.25, "sit": 1`. For a nose on the ground, set `nod` to 0.6 and `headY` to 16: the head stops where the nose touches. [`sniff-trail.json`](../clips/sniff-trail.json) and [`roll-over.json`](../clips/roll-over.json) are good examples.

Things you can add with `cues` are listed at the top of [`src/core/effects.ts`](../src/core/effects.ts). They stick to an `anchor`: `head`, `nose`, `mouth`, `crown`, `belly`, `paws` or `floor`.

With `roam`, Poco travels across the screen: `dash`, `sniff`, `trot`, `drift`, `stick`, `peek`, `pounce` or `fetch`.

An animation that contains a mistake is skipped, and `npm start` tells you why.
