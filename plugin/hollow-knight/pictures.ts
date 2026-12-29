/*
 * What the game's own inventory page draws a thing with: the names its developers gave the
 * pictures. A charm not named here is in the game's list of charms, under its number. Three things
 * keep their names alone: that page draws neither the journal nor Essence, and the Godtuner's
 * picture is packed in a way this plugin doesn't read.
 */

const DRAWN_AS = {
    old_nail: 'Inv_0033_inv_nail_01',
    sharpened_nail: 'nail_upgrade_0002_sharpened_nail',
    channelled_nail: 'nail_upgrade_0001_channel-nail',
    coiled_nail: 'nail_upgrade_03_coil_nail',
    pure_nail: 'nail_upgrade_0000_pure-nail',

    vengeful_spirit: 'Inv_0025_spell_fireball_01',
    shade_soul: 'Inv_0025_spell_fireball_01_level2',
    desolate_dive: 'Inv_0026_spell_quake_01',
    descending_dark: 'Inv_0026_spell_quake_01_level2',
    howling_wraiths: 'Inv_0024_spell_scream_01',
    abyss_shriek: 'Inv_0024_spell_scream_01_level2',

    mothwing_cloak: 'Inv_0015_dash-cloak',
    shade_cloak: 'items__0004_shade_cloak',
    mantis_claw: 'items__0003_mantis-claw',
    crystal_heart: 'items__0000_crystal-heart',
    monarch_wings: 'items__0002_emperor-wings',
    ismas_tear: 'items__0001_acid-armour',
    dream_nail: 'dream_nail_0003_1',
    awoken_dream_nail: 'dream_nail_0000_4',
    dreamgate: 'dream_gate_inv_icon',
    cyclone_slash: 'Inv_0023_inv_whirlwind_skill',
    dash_slash: 'Inv_0022_inv_uppercut_skill',
    great_slash: 'Inv_0021_inv_dash_strike_skill',

    lumafly_lantern: 'Lumafly_Lantern0000',
    tram_pass: 'inv_item__0001_tram_pass',
    city_crest: 'inv_item_city_key',
    shopkeepers_key: 'inv_item__0002_storeroom_key',
    elegant_key: 'Elegant_Key',
    love_key: 'inv_Love_Key',
    kings_brand: 'inv_white_brand',
    delicate_flower: 'White_Flower_Full',
    ruined_flower: 'White_Flower_Half',
    quill: 'inv_item__0004_quill',
    simple_key: 'inv_item__00014_graveyard_key',
    pale_ore: 'inv_item__0009_ore',
    rancid_egg: 'inv_rancid_egg',
    mask_shard: 'HP_UI_010007',
    vessel_fragment: 'Inventory_soul_vessel_level_01',
    wanderers_journal: 'inv_item__0013_wanderers-journal',
    hallownest_seal: 'inv_item__0012_hallownest-seal',
    kings_idol: 'inv_item__0010_Kings_idol',
    arcane_egg: 'inv_item__0011_arcane-egg',

    fragile_heart_broken: '_0002_charm_glass_heal_broken',
    fragile_greed_broken: '_0003_charm_glass_geo_broken',
    fragile_strength_broken: '_0002_charm_glass_attack_up_broken',
    unbreakable_heart: '_0002_charm_glass_heal_full',
    unbreakable_greed: '_0003_charm_glass_geo_full',
    unbreakable_strength: '_0002_charm_glass_attack_up_full',
    white_fragment: 'charm_white_left',
    kingsoul: 'charm_white_full',
    void_heart: 'charm_black',
    carefree_melody: 'charm_grimmkin_05',
} as const;

/** The sprites drawn for things of these ids (items.ts). */
export const PICTURED: ReadonlyMap<string, string> = new Map(Object.entries(DRAWN_AS));
