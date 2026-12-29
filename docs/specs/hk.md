# Hollow Knight: the Map, live

The maintainer bought the game for this on 2026-12-28 and asked for "its map or nothing really". This
first version is the Map with the player on it, and how they are doing in Items. No Missions, no Ref:
later. "Anything that changes how the Map looks comes to you as a picture first" (the maintainer), so
nothing here is released before its pictures are seen.

Everything drawn is made on the player's PC from their own copy of the game. The repository holds
names and ids only: no pictures, positions, maps or text of the game's.

## The maps

Done when: every area of the game's own map opens, each room is where that map has it, and a person
who knows the game says which area it is.

- **HK-01** Building gives one map for each area of the game's own map and one Whole map, from the
  player's own files alone.
- **HK-02** A room is drawn from its own ground, in the place and at the size the game's own map gives
  it, the right way up; its solid ground is left empty.
- **HK-03** A room is open where a door is, and the door is marked.
- **HK-04** The benches, stag stations, trams, shops, people, springs, cocoons, Whispering Roots and
  graves the game's own map marks are pinned: a bench, a root, a cocoon and Dirtmouth's doors where the
  room's own file has them, the rest where the map marks them. A mark this version doesn't know
  stops the build rather than vanish.
- **HK-05** A grub is pinned in its room, where the game's own map has that room, and ticks when the save has one
  freed there.
- **HK-06** A way into another area is pinned, and a tap opens that area's map.
- **HK-07** The Whole map has every room of every area, each area in its own colour and by its name; a
  tap on the name opens the area.
- **HK-08** A room open to the outside is drawn where the player can be and a little past it, not to the
  top of its empty sky. No floor, door or pin is cut from any room, and every room stays where the
  game's map has it.
- **HK-09** On the Whole map an area has one name, on the room nearest its middle that the player has
  visited, never on a room not shown. The area the player is in has its name on their own room, marked
  "you are here", so the Whole map always says where they are. One name an area holds too at
  "Everything" with nothing read of the rooms visited.

## What isn't given away

Done when: on a new save the Map shows the first room and nothing else of the world.

- **HK-10** A room is hidden until the save says the player has been in it. The game's other list, of
  rooms mapped, isn't empty on a new save and is never read.
- **HK-11** A place behind a wall or a floor to break is hidden until the save has that wall broken,
  even in a room visited. What a record is of is asked again when the game puts another in its place in memory.
- **HK-12** No room's file name reaches the page: some name what is in them.
- **HK-13** An area's name shows, on the Whole map and at a way into it, once a room of it was visited.
  King's Pass, where a save begins, goes by its own name, which the game prints there, and Dirtmouth's
  waits until Dirtmouth.
- **HK-44** A person is named on the Map once the save says the player has met them, by the field the game's own
  map asks (Sly by his rescue); until then, or while that can't be read, their pin is a plain word. The grubs'
  father has no such field and goes by his home. Missions names none of them.

## Live

Done when: walking, being hit, picking up geo and going through a door each show within a second.

- **HK-20** The arrow is where the player stands in their room, facing as they face, and the Map opens
  their area by itself. From one end of every room to the other it stands on that room's own floor.
- **HK-21** The arrow stays while the game is paused or shows a scene.
- **HK-22** In a shop, a dream or a palace, none of which the game's map has, the Map keeps the place
  they went in by.
- **HK-23** With no save open, in the menu, nothing of a save is said.
- **HK-24** Masks, soul, lifeblood, geo and grubs freed are the game's own numbers: the grubs its count of them, not
  the length of its list of rooms, for one room has three.
- **HK-27** In play Items has no section for what this version doesn't read, and each thing it reads has
  a place of its own: no "Gear".
- **HK-25** While the game can't be read, still starting or a version the core refuses, nothing is
  claimed.
- **HK-26** One read that fails changes nothing on the page; a part that fails for five seconds is left
  out, and the plugin's log says which.
- **HK-28** With another save opened, nothing of the last one is said, whichever read fails first.
- **HK-29** However far a save is, one poll reads no more of the things it keeps of its rooms: some at a time, round
  and round, all within five seconds. None is told of until all were read once.

## What is held

The maintainer, 2026-12-29: "abilities, spells, nail level, charms held and equipped with notches, and
the key items", no more than a player would look for, and no lists of what is missing.

Done when: Items says what the game's own inventory says, and on a new save names nothing to come.

- **HK-30** Items has the nail, the spells, the abilities and the things carried, each by the name the
  game's own inventory gives it, one better thing in the place of the one it replaces, and how many of
  what comes in number.
- **HK-31** The charms equipped are apart from the rest, with the notches they take of those there are.
- **HK-32** What isn't held gives nothing away: a nail, spell or ability to come is a "?" or left out, by
  the spoiler level, and a charm or a thing carried has no place at all until it is held, at any level.

- **HK-33** On a save just begun Items is masks, soul, geo and the first nail, and says nothing else:
  no name, heading, count or "?" of anything to come. Lifeblood comes with a cocoon met or lifeblood
  held, soul in reserve with a soul vessel, grubs freed with the first grub or the map that marks
  them, and a heading with the first thing under it. _(the maintainer's lead, 2026-12-29: "Lifeblood
  0", "Soul in reserve 0" and "Grubs freed 0" stood on a new save's first screen)_
- **HK-34** A thing is drawn as the game's own inventory draws it, by a picture built from the player's own
  files: its own shape the right way up, with nothing of its neighbours on the sheet.
- **HK-35** A thing with no picture, or none built yet, is its name; without the file the pictures are in the
  maps are still built, and the build says so.

## What to do next

The maintainer's lead, 2026-12-29: the main story "from King's Pass to the first ending", as steps in our
own words, "each ticked by the save's own flags"; "Next never sends the player somewhere their abilities
can't take them", and what isn't settled "is left out and listed, never guessed".

Done when: followed or not, Missions always has a next step that can be done, and gives away no more than
that step.

- **HK-36** Followed from a new save, every step of the story is Next in its turn, once, to the first
  ending, and is ticked by the save's own word: a thing gained, a door opened, a sleeper woken, or a room
  been in.
- **HK-37** In any order the player takes, Next is never empty before the end, never done already and never
  out of reach of what they hold. The three seals wait on nothing but the way to each, and what a player did
  without isn't asked for once it is behind them.
- **HK-38** The story is read whole or not at all: in the menu, or while a part of it can't be read, no step
  is Next and none is ticked.
- **HK-39** The next step's place is ringed on the Map, at the very door or thing in its room's own file, on
  each room's map, its area's and the Whole map; no other step's is. A step whose place isn't in the
  player's files stops the build.
- **HK-40** On a save just begun Missions is one step at the first two spoiler levels, the rest of its chapter
  "?"s and the chapters ahead a count. No boss is named in any step. At "Everything" the whole story is
  there, and still nothing beside it before its place is seen.
- **HK-41** Beside the story: the grubs as one count, the nail's four upgrades, and each stag station on the
  game's map. Each comes once its own place is seen (the grubs with the first one freed too, Dirtmouth's
  stag with the first station opened), is ticked by its own field, and shows its place on the Map.
- **HK-42** With nothing beside the story met yet there is no Side Quests tab at any spoiler level, rather
  than an empty page, and none is counted as kept back.
- **HK-43** A step can be over because of something else the player did, and the app then shows its words.
  None of them names an area that such a player may not have come to; a sleeper's step may name the area the
  memorial tells of.

## Left out, on purpose

- In Missions: the endings after the first, the Grimm Troupe and Godhome, bosses that no step needs, the
  Stag Nest (the game's map hasn't it), and other ways into places that only one source gave.

- Enemies: the core can't yet tell where they stand in this build of Unity (`readUnityPlaces` is
  refused), and a guess is worse than none.
- Rooms the game's own map leaves out: shops, dreams, the White Palace, Godhome.
- The game's art behind the ground: outlines first.
