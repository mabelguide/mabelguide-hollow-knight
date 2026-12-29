# Hollow Knight

<!-- gameslate:game-support:start -->

| Game | Builds | Map & Layers | Camera | Live on Map | Pins & Wayfind | Inventory & Missions | Ref & AI |
|---|---|---|---|---|---|---|---|
| [Hollow Knight](README.md) | `2e9b195c…` (unit) | 2D surfaces · single | pan/zoom | player (heading) | exits, objectives, POIs, auto-hide, notes | items (full)+gear+game icons; missions (main+side) | — |

**2 stars: 36%**

Map 13 of 32, Items 5 of 9, Missions 4 of 8, Manual 0 of 14, Chat 0 of 3

<!-- gameslate:game-support:end -->

## Builds & Asset Extraction

The Steam version for Windows, 1.5.12620 (Unity 6000.0.61f1, Mono), under Proton. The program is Unity's
own and the same in other games, so the game's code beside it is pinned too. Everything drawn is built on
the player's PC from their own `hollow_knight_Data` folder, with the cog's build button:

- **The maps**, from the game's own map (`Game_Map`, in `resources.assets`), which says where each room
  goes, and each room's own `level` file, which says what its ground is.
- **The pictures in Items**, from the sprites the game's own inventory page draws them with, each cut out
  of its sheet by its own shape.

Of the game this repo holds names and ids only: no pictures, positions, maps or text. The running game is
matched by the ids of its rooms.
`plugin/unity/` reads Unity's files and objects and knows nothing of this game; `plugin/hollow-knight/`
knows the game.

Decomp search (2026-12-28): no decompilation of the game on GitHub, only mods, a modding API and
speedrun timers. Nothing was taken from them, and no data of the map mods was looked at. Class and field
names come from the game's own assemblies.

## Map

- **A map for each of 14 areas**, and **Whole map** with all of them, each in its own colour. An area's name
  is on a room of it you have been in, the nearest to its middle; the area you are in has its name on
  your own room, marked "you are here". Tap a name to open that area.
- **Rooms** are drawn from the ground the game collides with, each where the game's own map has it. The
  game's map is drawn by hand, so a room can be squeezed or stretched on it, and ours with it.
- **Open country** (Dirtmouth, Howling Cliffs) is drawn as far as you can get and a little past it, not to
  the top of its empty sky.
- **Doors** are orange, and a room is open where its door is. A thin line joins two doors the game's map
  draws apart.
- **You**: an arrow follows you, points the way you face and opens your area's map.
- **Pins**: what the game's own map marks (benches, stag stations, trams, shops, people, hot springs,
  lifeblood cocoons, Whispering Roots, warriors' graves), grubs, and the ways to other areas. Benches,
  roots, cocoons and grubs stand where the room's own file has them.
- **What you haven't seen** is held back: a room until you have been in it, a place behind a breakable
  wall until you break it, an area's name until you reach it.
  A shop, or a person, goes by a plain word ("Shop", "Someone to meet") until your save says you have met them.
  King's Pass goes by its own name, as the game prints it, and Dirtmouth's waits for Dirtmouth.

A grub's pin ticks itself once the save has it freed. The others can be marked done by hand.

## Vitals, Inventory, Missions & Reference

Masks and soul as bars, and geo as a number. Lifeblood, soul in reserve and grubs freed come once you have met
them: a cocoon, a soul vessel, and the first grub or the map that marks them. Then what you hold, as the
game's own inventory draws it, its name a tap away:

- **Nail**, **Spells**, and **Abilities** with the nail arts and the dream nail: the better one in the place of
  the one it replaces. A heading comes with the first thing under it, and what you don't have yet is a
  "?" there, or nothing at all, by the spoiler level.
- **Carried**: keys and other key items, and how many simple keys, pale ore, rancid eggs, mask shards, vessel
  fragments, relics and essence.
- **Charms**: the notches used of those you have, the charms equipped, and the rest. A charm you haven't found
  has no place there, at any level. A broken charm says so.

Until the pictures are built each thing is its name. The AI is told all of it.

**Missions** has the main story, from King's Pass to the first ending, as 24 steps in ten chapters:

- **Next** is a step you can do with what you have, and its place is ringed on the Map: the very door, or the
  thing itself.
- **Steps tick themselves** from your save, in whatever order you do them. The three seals can be broken in
  any order.
- **What is ahead** is kept back, by the spoiler level: at first only the next step has words. No step names a
  boss, and one that is over because you went another way names no area you haven't come to.
- **Along the way**: the grubs you have sent home, the nail's upgrades, and the stag stations, each once you have
  seen its place.

No reference yet.

## Limitations

- **Not tracked:** where you are in a room the game's own map leaves out (shops, dreams, the White
  Palace, Godhome). The arrow waits where you went in.
- **Not shown:** enemies and bosses. Mabel can't yet tell where they stand in this version of Unity.
- **Not shown:** on the Map, charms and items to pick up, geo rocks, levers and gates.
- **Not shown:** the grubs in three rooms that the game's own map leaves out have no pin. They are counted.
- **Not shown:** in Items, the Hunter's Mark, map pins and markers, and the maps bought.
- **Not shown:** in Items, a picture of the Hunter's Journal, the Godtuner and Essence: they are names. White
  Fragment is always its left half, and Grimmchild always its first form.
- **Not shown:** in Missions, the endings after the first, the Grimm Troupe, Godhome, the Stag Nest and the bosses
  you can pass by.
- **Can be wrong:** where rooms lie on top of each other on the game's own map (most of all in Howling
  Cliffs), they do on ours too.
- **Can be wrong:** the three grubs in one room of the City of Tears share a pin, and it ticks with the first of them,
  as the game's own does. The count has all three.
- **Can be wrong:** a person's pin you marked done by hand is a new pin once you have met them, and not done.
- **Can be wrong:** a breakable wall opens its hidden place on the Map when the game writes it down, as
  you leave the room or rest, not as it breaks.
- **Can be wrong:** Next goes one way through an open game. It is always a step you can do, not always the
  nearest or the easiest.
- **Not supported:** modded games, whose code isn't the code this was checked on.
- **Not supported:** any other version of the game, and the Linux, Mac and GOG ones.

## Verification

- Unit tests on made-up files and a made-up running game (`plugin/hollow-knight/*.test.ts`), and both
  halves in the core's own sandboxes (`plugin/live.test.ts`, `plugin/assets.sandbox.test.ts`).
- Built from the real files (2026-12-29): all of the rooms the game's own map draws, and the doors of
  neighbouring rooms mostly meet to within a door's height. No floor, door or pin of any room is cut
  (`every-room.test.ts`, with your own copy of the game).
- On the real game (2026-12-29), a copy of a new save run without a screen or sound, read by this reader
  through the core's: the title, the first room, walking both ways, a jump, a pause, five masks, no soul
  and no geo, as the game's own screen showed. A poll took under 1 ms on that new save. A late one keeps far more
  of its rooms, so a poll reads 200 of those things at most; on the made-up game, in the core's sandbox, 4,000 took
  no longer than 2,500. A late save hasn't been timed in the real game.
- The same through the app itself (2026-12-29), a daemon of its own with this plugin built: it asked to
  read the game, said "on the game's title screen", then showed the first room, the arrow in it and
  following a walk, full masks, no soul and no geo.
- From room to room (2026-12-29), the same way, a written recipe of presses followed blind, on a copy of
  that save with things filled in by hand: Dirtmouth, down the well, and four rooms of the Forgotten
  Crossroads there and back. At each stop the arrow, the area's name and the rooms drawn agreed with the
  game's screen. Masks lost, soul gained and geo picked up in King's Pass followed too.
- Items (2026-12-29), on that copy: everything the game's own inventory and charms pages showed was on the
  page, by the same number, and nothing else.
- Missions (2026-12-29): what ticks each step was read in the game's own scenes, where the field is set, and
  each step's place is in its room's file. The way through was played on made-up saves: in order,
  out of order, and a hundred that wander.
- Missions on the real game (2026-12-29), the same way, on copies of a save: in Dirtmouth the well was Next
  and ringed. Down it, the step ticked as the room changed, Next became the crest, and its ring moved to
  the Crossroads. Side Quests came once the stag station there was seen, and kept it open to do while the
  game's own gate was shut.
- Saves from real runs (2026-12-29), with no game running: Missions, Items and the Map were worked out at
  every one of them, in order. Next never went back and never named a step already done or out of reach. Items
  held what the save held, no more and no less. The Map drew the rooms visited, and no hidden place before
  its wall was broken. They found two faults, both fixed: a finished step's words could name an area not yet
  come to, and Dirtmouth's stag station was ticked from the start. In them Sly, Iselda, Salubra, Lemm and Leg Eater
  are met in some and not yet in others; none of the rest is met in any, so when their names come was read in the
  game's own scenes alone. On the maps built from the real files each person had one pin at every one of those saves.
- Some of those saves on the real game (2026-12-29), copies again, from the first hour to late on: the game
  loaded each one. On four of them geo, spells, abilities, things carried, charms and notches were compared
  with its own pages, and matched. On four, their maps filled in by hand, the rooms visited stood where the
  game's own map has them.
- Seen happening on the real game (2026-12-29), most started beside the thing by a save filled in
  by hand, some with more health and a stronger nail:
  walking out of King's Pass ticked its step and made the well Next. Paying a stag station's toll ticked it
  and took the geo. A grub freed was counted. A broken wall's hidden place came on the Map on leaving the
  room, not before. A Wanderer's Journal picked up was one more under Carried. A death and the geo lost showed too.
- **Not yet seen on the real game:** the other steps of Missions ticking as they are done, a whole game played
  from start to end beside the app, a nail upgraded, and many things in Items: the Shade Cloak, Monarch Wings,
  Isma's Tear, the nail arts, King's Brand, Void Heart and broken charms among them. Those ran on the made-up game only.
