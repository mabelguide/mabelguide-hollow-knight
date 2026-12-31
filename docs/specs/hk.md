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

## The game's own drawings

The maintainer, 2026-12-29, of the outlines: "good progress", and wanted more than outlines. Shown the game's own
map drawings, on a phone and an iPad, they said yes to those first, but in Dirtmouth and Howling Cliffs, with
Render still there to switch by, and to pins for what there is to pick up.

Done when: each area and the Whole map look like the game's own map, the rooms been in stand out from the rest,
the arrow stands believably in what is drawn, and nothing hidden shows early.

- **HK-45** Building makes a picture of each area and of the Whole map from the game's own finished drawings of its
  rooms, each where the game's map has it, in the two tones of its area's colour. A room is cut out by the
  shape of its drawing.
- **HK-46** The ground and the line of a room been in are both stronger than the app's grey for one not been in,
  in every area.
- **HK-47** A part of a room the game draws apart is nothing at all, not even grey, until the save lists it, as the
  game's own map waits for it; until then its room shows nothing where that part is painted.
- **HK-48** A drawing with nothing on it stops the build, by its name, but for a room the game draws only in parts:
  that shows with its parts.
- **HK-49** The outlines come first in an area whose drawings are too far from the ground for the arrow to be
  believed: where under three quarters of its floor is on them or within four of their pixels. Those are Dirtmouth and
  Howling Cliffs. It goes by area, never by room, so that the Map doesn't change its look at a door. Render is
  there to pick.

## The rooms as the game draws them

The maintainer, 2026-12-29: "that is not render though is it, its more 'outline'"; and on 2026-12-30, shown two rooms
painted from the game's own scenery: "build the real rooms for hollow knight", with the flat drawing when zoomed out.

Done when: zoomed in, a room been in looks like the room in the game, the arrow stands where the player stands in it,
the picture has nothing in it that a player on a new save couldn't see there, and no hidden place is in it before
the player has found that place.

- **HK-56** Building makes two pictures of each room, the second twice the first, and an area's map says of each
  where it lies on the drawing, so that the app can show them from twice its size on. A room the game's map has
  more than three times out of its shape has none, and keeps its flat drawing. The pictures come after the
  maps, a room at a time; without the files they are drawn from, the maps are built and it is said.
- **HK-57** A picture is the room's scenery as its scene has it: each sprite where it is, from the back to the front,
  in its colour and the room's own light, without what hangs before the player or the dark round them. It
  ends a little past the open ground, along a light line in the area's colour, and is lifted out of the
  dark so that its darkest ground can be told from the page.
- **HK-58** It is as a new save has it, by what the scene's own scripts and state machines do and never by a name:
  not what comes later (the infection, remains, what is built), nor what the player takes, breaks or beats, but for
  the ground; nor anything alive. What covers a hidden place until the player steps in is painted over it where the
  save keeps no record of that, as on a new save. Where it keeps one the place is out of the picture, by HK-59,
  and so is any glow or haze that goes with the cover: one that can be seen through hides nothing.
- **HK-59** A hidden place, behind a wall to break (HK-11) or under the dark the game lifts when the player steps in,
  and a part of a room the game's map waits to draw (HK-47), is in no picture but its own, which is another cell's:
  the app asks for it only once that shows. Under several covers it waits for them all. A stretch with nothing over
  it that covers cut off from every door comes with the first of them to go. Once both are found, a place and its
  room meet with no line and no gap. A room whose covers can't be read has no picture, its part of the build says why,
  and the rest of its area is as ever. No two walls or covers of the map's rooms go by one bit. The drawings, zoomed
  out and in Outline, are as the game's own map is, and hold back only what is behind a wall. No name on the page says
  what a room is.

## Things to pick up

Done when: a thing ticks itself by the save's own word, and none is drawn that the save doesn't say is there.

- **HK-50** Charms, charm notches, mask shards, vessel fragments, ore, eggs, relics, keys, chests and the
  abilities that lie about are each pinned once, where the room's own file has it, to a thousandth of a
  tile. Geo rocks aren't. One that isn't in its room's file stops the build.
- **HK-51** One that is there is a "?", and is named, a charm by its own name, and ticked once it is taken: a charm or an ability at once, the rest
  when the game writes them down, as the player leaves the room or rests.
- **HK-52** Where the save has no word of one in a room been in, or can't be read, it isn't drawn, at any
  level. In a room not been in it is there, and in one come to for the first time until it is left.
- **HK-53** One that only comes later (won, given, left by a fight) isn't drawn before the save has seen it.
- **HK-54** One in a hidden place, behind a wall to break or under the dark the game lifts when the player steps
  in, isn't drawn before that place is found, or the thing taken.
- **HK-55** One the save keeps no record of, or whose record is another thing's too, goes by its own field.

## Left out, on purpose

- In Missions: the endings after the first, the Grimm Troupe and Godhome, bosses that no step needs, the
  Stag Nest (the game's map hasn't it), and other ways into places that only one source gave.

- Enemies: the core can't yet tell where they stand in this build of Unity (`readUnityPlaces` is
  refused), and a guess is worse than none.
- Rooms the game's own map leaves out: shops, dreams, the White Palace, Godhome.
