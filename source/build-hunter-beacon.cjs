const assert = require('node:assert/strict');
const path = require('node:path');
const { resource, writeReplacements } = require('./archive.cjs');

const item = 'item_drone_hunter_beacon';
const skill = 'drone_player_summon_hunter';
const sequence = 'SKILL_as_player_summon_hunter';
const riversideAndroid = process.argv.includes('--riverside-android');
const robotUpdate = process.argv.includes('--robot-companion-update');
const robotModules = robotUpdate || riversideAndroid || process.argv.includes('--robot-companions');
assert.ok(!(robotUpdate && riversideAndroid));
const directGrant = robotModules || process.argv.includes('--inventory-grant');
const combatTest = process.argv.includes('--combat-test');
const toggleTest = process.argv.includes('--toggle-test');
const cleanupTest = process.argv.includes('--cleanup-test');
const navigationControl = process.argv.includes('--navigation-control');
const manualDismissal = process.argv.includes('--manual-dismissal');
const nearbyCombat = process.argv.includes('--nearby-combat');
const alliedHunter = process.argv.includes('--allied-hunter');
const hunterRetaliation = robotModules || process.argv.includes('--hunter-retaliation');
const hunterTravel = hunterRetaliation || process.argv.includes('--hunter-travel');
const hunterCombatRearm = hunterTravel || process.argv.includes('--hunter-combat-rearm');
const hunterIdleFollow = hunterCombatRearm || process.argv.includes('--hunter-idle-follow');
const hunterFollowRecovery = hunterIdleFollow || process.argv.includes('--hunter-follow-recovery');
const keepHunterNearby = process.argv.includes('--hunter-stay-nearby');
const hunterPersistence = hunterFollowRecovery || keepHunterNearby || process.argv.includes('--hunter-companion-persistence');
const hunterCompanion = hunterPersistence || process.argv.includes('--hunter-companion');
const hunterTurretFaction = hunterCompanion || process.argv.includes('--hunter-turret-faction');
const hunterTargetingTest = hunterTurretFaction || process.argv.includes('--hunter-targeting-test');
const guardedHunter = process.argv.includes('--guarded-hunter');
const passiveCombat = process.argv.includes('--passive-combat');
const singleTargetCombat = process.argv.includes('--single-target-combat');
const scavengerCompanion = process.argv.includes('--scavenger-companion');
const turretAwareness = scavengerCompanion || process.argv.includes('--turret-awareness');
const turretSupport = turretAwareness || process.argv.includes('--turret-support');
const customHunter = alliedHunter || guardedHunter || hunterTargetingTest;
const allyActor = scavengerCompanion ? 'char_beacon_scavenger' : 'char_hunter_beacon_companion';
const hunterBehavior = keepHunterNearby ? 'ai_hunter_beacon_companion' : 'ai_hunter_no_cloak';
const robots = robotModules ? [
    {
        id: 'guardian', title: 'Guardian Beacon', companion: 'a Perimeter Guardian',
        role: 'Four-legged ally with leaps and missiles.',
        item: 'item_drone_guardian_unit',
        sourceActor: 'char_robotic_dog', afterSourceActor: 'char_robotic_hoverpatrol',
        sourceStats: 'stats_robotic_dog', afterSourceStats: 'stats_boss_general_obstacle',
        archetype: 'ID_ARCHETYPE_ROBOTIC_DOG', loot: 'loot_random_robotic_dog',
    },
    {
        id: 'android', title: 'Android Beacon', companion: 'a CREO Advanced Android',
        role: 'Humanoid melee ally.',
        item: 'item_drone_android_melee',
        sourceActor: 'char_robotic_android_hand4', afterSourceActor: 'char_robotic_android_mounted2',
        sourceStats: 'stats_robotic_android_hand4', afterSourceStats: 'stats_robotic_android_mounted2_resurrected',
        archetype: 'ID_ARCHETYPE_ANDROID_HAND4', loot: 'loot_random_robotic_android_cut',
    },
].map(robot => ({
    ...robot,
    skill: 'drone_player_summon_' + robot.id,
    sequence: 'SKILL_as_player_summon_' + robot.id,
    actor: 'char_beacon_' + robot.id,
    stats: 'stats_beacon_' + robot.id,
})) : [];
assert.ok(!(hunterFollowRecovery && keepHunterNearby));
assert.ok([combatTest, toggleTest, cleanupTest, navigationControl, manualDismissal, nearbyCombat,
    alliedHunter, guardedHunter, hunterTargetingTest, passiveCombat, singleTargetCombat, turretSupport]
    .filter(Boolean).length <= 1);

function stringField(text) {
    const bytes = Buffer.from(text, 'utf8');
    const field = Buffer.alloc(4 + ((bytes.length + 3) & ~3));
    field.writeUInt32BE(0x80000000 + bytes.length);
    bytes.copy(field, 4);
    return field;
}

function nameRef(text) {
    const header = Buffer.alloc(12);
    const hash = [...Buffer.from(text)].reduce((v, c) => (Math.imul(v, 65599) + c) >>> 0, 0);
    header.writeUInt32BE(text === '0x0' ? 0 : hash);
    header.writeUInt32BE(1, 8);
    return Buffer.concat([header, stringField(text)]);
}

function splice(buffer, start, length, data) {
    assert.ok(start >= 0 && start + length <= buffer.length);
    return Buffer.concat([buffer.subarray(0, start), data, buffer.subarray(start + length)]);
}

function replace(buffer, from, to) {
    const at = buffer.indexOf(from);
    assert.ok(at >= 0, 'Missing field ' + from.toString('ascii'));
    return splice(buffer, at, from.length, to);
}

function addClone(buffer, originalName, nextName, type, countOffset, edit) {
    function startOf(key) {
        const offset = buffer.indexOf(Buffer.concat([nameRef(key), nameRef(type)]));
        assert.ok(offset >= 0, key);
        return offset;
    }
    const start = startOf(originalName);
    const end = startOf(nextName);
    assert.ok(end > start);
    const clone = edit(Buffer.from(buffer.subarray(start, end)));
    const result = splice(buffer, end, 0, clone);
    result.writeUInt32BE(buffer.readUInt32BE(countOffset) + 1, countOffset);
    assert.deepEqual(result.subarray(start, end), buffer.subarray(start, end));
    return result;
}

const pistol = 'item_drone_pistol_single';
const pistolSkill = 'drone_player_attack_pistol_single';
const turretSkill = 'drone_player_consumable_turret_sniper';
const turretSequence = 'SKILL_as_drone_player_consumable_turret_sniper_default';
const modules = [{ item, skill, sequence }, ...robots];
const automaticModules = robotUpdate ? robots :
    riversideAndroid ? modules.filter(module => module.id !== 'android') : modules;
const android = robots.find(robot => robot.id === 'android');
const riversideScene = riversideAndroid ? resource('city_center.bin') : null;
const key = (module, suffix) => module.item.toUpperCase() + '_' + suffix;
let items = resource('ItemTypeManager.bin');
let skills = resource('SkillManager.bin');
let nextItem = 'item_drone_preorder_loot_finder';
let nextSkill = turretSkill + '_shoot';
for (const module of modules) {
    items = addClone(items, pistol, nextItem, 'ItemType', 24, row => {
        const ammoCostOffset = 765602 - 764822;
        assert.equal(row.readUInt32BE(ammoCostOffset), 1);
        row.writeUInt32BE(0, ammoCostOffset);
        row = replace(row, nameRef(pistol), nameRef(module.item));
        for (const suffix of ['NAME', 'DESC', 'SHORT_DESC']) {
            row = replace(row, nameRef('ITEM_DRONE_PISTOL_SINGLE_' + suffix), nameRef(key(module, suffix)));
        }
        row = replace(row, Buffer.concat([nameRef(pistolSkill), nameRef(pistolSkill)]),
            Buffer.concat([nameRef(module.skill), nameRef('0x0')]));
        return replace(row, nameRef('item_weapon_drone_pistol_single'), nameRef('item_weapon_drone_consumable_turret_sniper'));
    });
    skills = addClone(skills, turretSkill, nextSkill, 'Skill', 80, row => {
        row = replace(row, nameRef(turretSkill), nameRef(module.skill));
        return replace(row, nameRef(turretSequence), nameRef(module.sequence));
    });
    nextItem = module.item;
    nextSkill = module.skill;
}

const originalActions = resource('TimedActionSequenceManager.bin');
const sequenceType = nameRef('TimedActionSequence');
const nextDeployment = Buffer.concat([nameRef('SKILL_as_drone_player_preorder_loot_finder'), sequenceType]);
function companionDeployment(row, sequenceName, actor) {
    row = replace(row, nameRef(turretSequence), nameRef(sequenceName));
    row = replace(row, nameRef('char_drone_player_consumable_turret_sniper'), nameRef(actor));
    return replace(row, nameRef('SPAWN_as_spawned_sequence_drone_player_consumable_turret_sniper'),
        nameRef('DEV_as_test_nav_spawned_sequence'));
}
let actions = addClone(originalActions, turretSequence,
    'SKILL_as_drone_player_preorder_loot_finder', 'TimedActionSequence', 64, row => {
        return companionDeployment(row, sequence, customHunter || scavengerCompanion ? allyActor : 'char_hunter');
    });
// The cloned sequence contains two sound events and one spawn action.
assert.equal(actions.readUInt32BE(68), 44794);
actions.writeUInt32BE(44797, 68);

if (combatTest || toggleTest || nearbyCombat || customHunter || passiveCombat || singleTargetCombat || turretSupport) {
    const buildHunterCombat = require('./hunter-beacon-combat.cjs');
    const combatOptions = {
        sequence, nameRef, stringField, splice, replace, combatTest,
        nearbyCombat: nearbyCombat || customHunter || scavengerCompanion,
        initialAllyStats: customHunter || scavengerCompanion, guardedHunter, scavengerCompanion,
        hunterCompanion, hunterPersistence, hunterBehavior, hunterFollowRecovery, hunterIdleFollow, hunterCombatRearm,
        hunterTravel, hunterRetaliation,
        clearHunterFollow: hunterTargetingTest && !hunterCompanion,
        passiveCombat: passiveCombat || singleTargetCombat, singleTargetCombat, turretSupport, turretAwareness,
    };
    actions = buildHunterCombat(actions, originalActions, combatOptions);
    const templateStart = originalActions.indexOf(Buffer.concat([nameRef(turretSequence), sequenceType]));
    const templateEnd = originalActions.indexOf(nextDeployment, templateStart);
    assert.ok(templateStart >= 0 && templateEnd > templateStart);
    for (const robot of robots) {
        const insertion = actions.indexOf(nextDeployment);
        const deployment = companionDeployment(originalActions.subarray(templateStart, templateEnd),
            robot.sequence, robot.actor);
        actions = splice(actions, insertion, 0, deployment);
        actions.writeUInt32BE(actions.readUInt32BE(64) + 1, 64);
        actions.writeUInt32BE(actions.readUInt32BE(68) + 3, 68);
        actions = buildHunterCombat(actions, originalActions, {
            ...combatOptions, sequence: robot.sequence, robot, automaticRecovery: robotUpdate,
        });
    }
}

if (navigationControl) {
    // Isolate adding an action sequence from changing how the Beacon uses it.
    // Nothing references this copy. Its actions are byte-for-byte identical.
    const navigationName = 'DEV_as_test_nav_spawned_sequence';
    const controlName = 'DEV_as_hunter_beacon_navigation_control';
    const sourceNameSize = nameRef(navigationName).length;
    const headerSize = sourceNameSize + nameRef('TimedActionSequence').length + 4 +
        nameRef('DefaultNonPlayerClock').length + 4;
    let clonedActions;
    actions = addClone(actions, navigationName, 'DEV_as_test_weapon_all_tiers', 'TimedActionSequence', 64, row => {
        clonedActions = row.readUInt32BE(headerSize);
        assert.equal(clonedActions, 14);
        assert.equal(actions.indexOf(nameRef(controlName)), -1);
        return Buffer.concat([nameRef(controlName), row.subarray(sourceNameSize)]);
    });
    assert.equal(actions.indexOf(nameRef(controlName)), actions.lastIndexOf(nameRef(controlName)));
    actions.writeUInt32BE(actions.readUInt32BE(68) + clonedActions, 68);
}

if (manualDismissal) {
    const original = resource('TimedActionSequenceManager.bin');
    const navName = 'DEV_as_test_nav_spawned_sequence';
    const dismissibleName = 'DEV_as_hunter_beacon_dismissible';
    const type = 'TimedActionSequence';
    const navStart = original.indexOf(Buffer.concat([nameRef(navName), nameRef(type)]));
    assert.equal(navStart, 3604725);
    const lootAction = original.subarray(12813821, 12814126);
    const deathAction = original.subarray(11753033, 11753362);
    for (const [entry, property] of [[lootAction, 'OverrideLootTypeName'], [deathAction, 'DieActionSequenceOverrideName']]) {
        assert.equal(entry.readUInt32BE(32), 0x1f8437d7);
        assert.ok(entry.includes(nameRef('ContextObject')) && entry.includes(nameRef(property)));
    }
    assert.equal(original.readUInt32BE(12814126 + 32), 0x1f8437d7);
    assert.equal(original.readUInt32BE(11753362 + 32), 0x1f8437d7);
    const suppressLoot = replace(lootAction, nameRef('loot_sq_rescue_prototype_01'), nameRef('loot_empty'));
    const cleanUpBody = replace(deathAction, nameRef('GLBL_as_robotic_suicidebot_tnt_die_armed'),
        nameRef('KRA_as_eye_ambush_robotic_crab_despawn_delayed'));
    actions = addClone(actions, navName, 'DEV_as_test_weapon_all_tiers', type, 64, row => {
        assert.equal(row.readUInt32BE(3604857 - navStart), 14);
        for (const [offset, property] of [[3606611, 'Attackable'], [3606868, 'Killable']]) {
            const ref = nameRef(property);
            const fieldStart = offset - 16 - navStart;
            assert.deepEqual(row.subarray(fieldStart, fieldStart + ref.length), ref);
            const valueType = fieldStart + ref.length;
            assert.equal(row.readUInt8(valueType), 1);
            assert.equal(row.readUInt32BE(valueType + 1), 0);
            row.writeUInt32BE(1, valueType + 1);
        }
        row = replace(row, original.subarray(3605391, 3605648), suppressLoot);
        row = replace(row, original.subarray(3605897, 3606158), cleanUpBody);
        return replace(row, nameRef(navName), nameRef(dismissibleName));
    });
    const beacon = actions.indexOf(Buffer.concat([nameRef(sequence), nameRef(type)]));
    const end = actions.indexOf(Buffer.concat([nameRef('SKILL_as_drone_player_preorder_loot_finder'), nameRef(type)]), beacon);
    const navRef = nameRef(navName);
    const init = actions.indexOf(navRef, beacon);
    assert.ok(beacon >= 0 && init > beacon && init < end);
    actions = splice(actions, init, navRef.length, nameRef(dismissibleName));
    actions.writeUInt32BE(actions.readUInt32BE(68) + 14, 68);
}

if (cleanupTest) {
    // Use only the native actor cleanup action from the player turret.
    // Clone the full navigation sequence so other Hunter spawns retain their setup.
    const nativeActions = resource('TimedActionSequenceManager.bin');
    const navigationName = 'DEV_as_test_nav_spawned_sequence';
    const cleanupName = 'SPAWN_as_hunter_beacon_timed_cleanup';
    const sequenceType = nameRef('TimedActionSequence');
    const navHeader = Buffer.concat([nameRef(navigationName), sequenceType]);
    const navStart = actions.indexOf(navHeader);
    assert.ok(navStart >= 0);
    const durationAt = navHeader.length;
    const countAt = durationAt + 4 + nameRef('DefaultNonPlayerClock').length + 4;
    const cleanup = Buffer.from(nativeActions.subarray(12246490, 12246662));
    assert.equal(cleanup.readUInt32BE(36), 0xb14eb6ba);
    assert.ok(cleanup.includes(nameRef('ContextObject')));
    cleanup.writeFloatBE(60, 24);
    actions = addClone(actions, navigationName, 'DEV_as_test_weapon_all_tiers', 'TimedActionSequence', 64, row => {
        assert.equal(row.readUInt32BE(countAt), 14);
        row.writeFloatBE(61, durationAt);
        row.writeUInt32BE(15, countAt);
        return Buffer.concat([replace(row, nameRef(navigationName), nameRef(cleanupName)), cleanup]);
    });
    const beaconHeader = Buffer.concat([nameRef(sequence), sequenceType]);
    const beaconStart = actions.indexOf(beaconHeader);
    assert.ok(beaconStart >= 0);
    const init = actions.indexOf(nameRef(navigationName), beaconStart + beaconHeader.length);
    const next = actions.indexOf(nameRef('SKILL_as_drone_player_preorder_loot_finder'), beaconStart);
    assert.ok(init > beaconStart && next > init);
    actions = splice(actions, init, nameRef(navigationName).length, nameRef(cleanupName));
    actions.writeUInt32BE(actions.readUInt32BE(68) + 15, 68);
}

if (directGrant) {
    // Reuse the game's conditional one-item award. Keep the embedded Lua string length fixed.
    const assign = actions.indexOf(Buffer.concat([nameRef('GLBL_as_drone_player_assign'), nameRef('TimedActionSequence')]));
    assert.ok(assign >= 0);
    const conditionItem = actions.indexOf(Buffer.from('playerHasItem'), assign) + 'playerHasItem'.length + 2;
    assert.equal(actions.subarray(conditionItem, conditionItem + pistol.length).toString(), pistol);
    assert.equal(actions[conditionItem - 1], pistol.length + 1);
    const templateStart = actions.lastIndexOf(nameRef('Script'), conditionItem) - 80;
    const rewardItem = actions.indexOf(nameRef(pistol), conditionItem + pistol.length);
    const templateEnd = rewardItem + nameRef(pistol).length + 28;
    const grant = actions.subarray(templateStart, templateEnd);
    assert.equal(grant.length, 657);
    assert.equal(grant.readUInt32BE(32), 1);
    assert.ok(grant.includes(nameRef('char_hero')));
    assert.ok(grant.includes(nameRef('AddToRemoveFromInventory')));
    assert.equal(actions.readUInt32BE(rewardItem + nameRef(pistol).length), 1);
    function awardItem(module) {
        assert.equal(module.item.length, pistol.length);
        const award = Buffer.from(grant);
        award.writeUInt32BE(0, 0);
        award.write(module.item, conditionItem - templateStart, 'ascii');
        nameRef(module.item).copy(award, rewardItem - templateStart);
        assert.ok(!award.includes(Buffer.from(pistol)));
        return award;
    }
    let retireHunter;
    if (robotUpdate) {
        // Keep the old item and skill IDs loadable, but make their only action remove the retired module.
        const award = awardItem({ item });
        const actionType = nameRef('AddToRemoveFromInventory');
        const body = award.indexOf(actionType);
        assert.ok(body >= 36);
        const regularHeader = originalActions.subarray(3605150, 3605150 + 32);
        const payload = Buffer.concat([regularHeader, award.subarray(body), Buffer.alloc(4)]);
        const legacyItem = nameRef(item);
        const quantity = payload.indexOf(legacyItem, 32) + legacyItem.length;
        assert.equal(payload.readInt32BE(quantity), 1);
        payload.writeInt32BE(-1, quantity);
        retireHunter = payload;

        const legacyHeader = Buffer.concat([nameRef(sequence), sequenceType]);
        const start = actions.indexOf(legacyHeader);
        const end = actions.indexOf(Buffer.concat([nameRef('SKILL_as_hunter_beacon_deploy'), sequenceType]), start);
        assert.ok(start >= 0 && end > start);
        const countAt = start + legacyHeader.length + 4 + nameRef('DefaultNonPlayerClock').length + 4;
        assert.equal(actions.readUInt32BE(countAt), 1);
        assert.equal(actions.readUInt32BE(countAt + 4), 0);
        actions = splice(actions, countAt + 8, end - countAt - 8, retireHunter);
    }
    const grants = Buffer.concat(automaticModules.map(awardItem));

    for (const [target, count] of [['CIT_as_adjust_level', 74], ['SKILL_as_drone_player_attack_pistol_single', 4]]) {
        const header = Buffer.concat([nameRef(target), nameRef('TimedActionSequence')]);
        const start = actions.indexOf(header);
        assert.ok(start >= 0 && actions.indexOf(header, start + 1) < 0);
        const clock = nameRef('DefaultNonPlayerClock');
        const clockOffset = start + header.length + 4;
        assert.deepEqual(actions.subarray(clockOffset, clockOffset + clock.length), clock);
        const countAt = clockOffset + clock.length + 4;
        assert.equal(actions.readUInt32BE(countAt), count);
        assert.equal(actions.readUInt32BE(countAt + 4), 0);
        actions = splice(actions, countAt + 4, 0, grants);
        actions.writeUInt32BE(count + automaticModules.length, countAt);
        if (retireHunter) {
            actions = splice(actions, countAt + 8, 0, retireHunter);
            actions.writeUInt32BE(count + automaticModules.length + 1, countAt);
        }
    }
    actions.writeUInt32BE(actions.readUInt32BE(68) + 2 * (automaticModules.length + Number(Boolean(retireHunter))), 68);
    if (retireHunter) {
        // Existing saves can reach this event even when they skip the city-entry sequence.
        const header = Buffer.concat([nameRef('GLBL_as_save_point_used_gui_open'), sequenceType]);
        const start = actions.indexOf(header);
        assert.ok(start >= 0);
        const clock = nameRef('DefaultGameClock');
        const clockOffset = start + header.length + 4;
        assert.deepEqual(actions.subarray(clockOffset, clockOffset + clock.length), clock);
        const countAt = clockOffset + clock.length + 4;
        assert.equal(actions.readUInt32BE(countAt), 31);
        assert.equal(actions.readUInt32BE(countAt + 4), 0);
        actions = splice(actions, countAt + 8, 0, retireHunter);
        actions.writeUInt32BE(32, countAt);
        actions.writeUInt32BE(actions.readUInt32BE(68) + 1, 68);
    }
    if (riversideAndroid) {
        const { addRiversideSequences } = require('./riverside-android.cjs');
        actions = addRiversideSequences(actions, originalActions, awardItem(android), {
            androidActor: android.actor, city: riversideScene, nameRef, stringField, splice, replace, nextDeployment,
        });
    }
}

// Keep the regular ammo reward and add a separate module entry to this loot.
const loot = resource('LootTypeManager.bin');
assert.equal(loot.readUInt32BE(5264), 1);
assert.deepEqual(loot.subarray(5176, 5208), nameRef('loot_ammo_drone'));
const rewards = automaticModules.map(module => {
    let reward = replace(loot.subarray(5268, 5372), nameRef('item_ammo'), nameRef(module.item));
    reward = replace(reward, nameRef('item_ammo'), nameRef(module.item));
    assert.equal(reward.readUInt32BE(reward.length - 20), 3);
    assert.equal(reward.readUInt32BE(reward.length - 16), 7);
    reward.writeUInt32BE(1, reward.length - 20);
    reward.writeUInt32BE(1, reward.length - 16);
    return reward;
});
const lootWithBeacon = splice(loot, 5372, 0, Buffer.concat(rewards));
lootWithBeacon.writeUInt32BE(1 + rewards.length, 5264);

// Interface strings are ordered by their Name32 hashes in the English table.
const language = resource('english.bin');
const countOffset = 74184;
const count = language.readUInt32BE(countOffset);
const entryType = nameRef('StringTableEntryDesc');
const positions = [];
let cursor = countOffset + 4;
for (let i = 0; i < count; i++) {
    const type = language.indexOf(entryType, cursor);
    assert.ok(type >= 0);
    const length = language.readUInt32BE(cursor + 12) & 0x7fffffff;
    const refSize = 16 + ((length + 3) & ~3);
    assert.equal(type, cursor + 2 * refSize);
    positions.push(cursor);
    const nextType = language.indexOf(entryType, type + entryType.length);
    if (i + 1 < count) {
        let next = -1;
        for (let size = 20; size <= 512; size += 4) {
            const test = nextType - size * 2;
            if (test <= type || language.readUInt32BE(test + 8) !== 1) continue;
            const n = language.readUInt32BE(test + 12) - 0x80000000;
            if (n > 0 && 16 + ((n + 3) & ~3) === size &&
                language.subarray(test, test + size).equals(language.subarray(test + size, nextType))) {
                next = test;
                break;
            }
        }
        assert.ok(next > type, 'Unrecognized localization entry');
        cursor = next;
    }
}
const template = language.subarray(1248868, 1249152);
assert.deepEqual(template.subarray(-16), stringField('GoogleDoc'));
const description = scavengerCompanion ? 'Summons a friendly Scavenger and a support turret.' :
    hunterCompanion ? 'Summons a Hunter to follow you and fight nearby enemies.' :
    hunterTargetingTest ? 'Summons a Hunter for a combat test.' : 'Summons a Hunter to follow you.';
const shortDescription = scavengerCompanion ? 'Summon a Scavenger and turret.' : 'Summon a Hunter.';
const labels = [
    robotUpdate ? {
        item, title: 'Retired Hunter Beacon', description: 'Use once to remove this retired module.',
        shortDescription: 'Retired module.',
    } : { item, title: 'Hunter Beacon', description, shortDescription },
    ...robots.map(robot => ({
        item: robot.item, title: robot.title,
        description: robotUpdate ?
            robot.role + ' Use again nearby to dismiss or from afar to recall. Recalls automatically if stuck.' :
            'Summons ' + robot.companion + ' to follow you and fight nearby enemies.',
        shortDescription: robotUpdate ? robot.role : 'Summon ' + robot.companion + '.',
    })),
];
const additions = labels.flatMap(module => [
    ['NAME', module.title], ['DESC', module.description], ['SHORT_DESC', module.shortDescription],
].map(([suffix, label]) => {
    const ref = nameRef(key(module, suffix));
    const at = positions.find(p => language.readUInt32BE(p) > ref.readUInt32BE(0));
    assert.ok(at);
    let row = replace(template, nameRef('ITEM_DRONE_PISTOL_SINGLE_NAME'), ref);
    row = replace(row, nameRef('ITEM_DRONE_PISTOL_SINGLE_NAME'), ref);
    row = replace(row, stringField("R-1 'Diode' Laspistol"), stringField(label));
    return { at, row, hash: ref.readUInt32BE(0) };
})).sort((a, b) => b.at - a.at || b.hash - a.hash);
let english = language;
for (const addition of additions) english = splice(english, addition.at, 0, addition.row);
english.writeUInt32BE(count + additions.length, countOffset);

const changes = [['ItemTypeManager.bin', items], ['SkillManager.bin', skills],
    ['TimedActionSequenceManager.bin', actions], ['LootTypeManager.bin', lootWithBeacon], ['english.bin', english]];
if (keepHunterNearby) {
    const behaviors = resource('AIBehaviorManager.bin');
    const source = 'ai_hunter_no_cloak';
    const type = 'EnemyAIBehaviorHunter';
    const start = behaviors.indexOf(Buffer.concat([nameRef(type), nameRef(source), nameRef(type)]));
    assert.ok(start >= 0);
    const next = 'EnemyAIBehaviorAggressive';
    const end = behaviors.indexOf(Buffer.concat([
        nameRef(next), nameRef('ai_cultist_patrol_drugged_prophet2'), nameRef(next),
    ]), start);
    assert.ok(end > start);
    const row = Buffer.from(behaviors.subarray(start, end));
    const deathSequence = nameRef('GLBL_as_hunter_die');
    const death = row.indexOf(deathSequence);
    assert.ok(death >= 0);
    const flags = death + deathSequence.length + 12;
    assert.equal(row.readUInt32BE(flags), 0x00680805);
    const dontReturnToBaseOnMaxDistance = 1 << 14;
    row.writeUInt32BE(row.readUInt32BE(flags) | dontReturnToBaseOnMaxDistance, flags);
    assert.equal(behaviors.readUInt32BE(96), 128);
    const expanded = splice(behaviors, end, 0, replace(row, nameRef(source), nameRef(hunterBehavior)));
    expanded.writeUInt32BE(behaviors.readUInt32BE(96) + 1, 96);
    changes.push(['AIBehaviorManager.bin', expanded]);
}
const friendlyStats = 'stats_npc_combat_friendly';
const beaconStats = hunterTurretFaction ? 'stats_hunter_beacon_ally' : friendlyStats;
if (hunterTurretFaction) {
    const stats = resource('CharacterStatsBlueprintManager.bin');
    const type = 'CharacterStatsBlueprint';
    function factionOffset(row, archetype) {
        const reference = nameRef(archetype);
        const start = row.indexOf(reference);
        assert.ok(start >= 0, archetype);
        const noName = nameRef('0x0');
        const next = start + reference.length;
        assert.deepEqual(row.subarray(next, next + noName.length), noName);
        return next + noName.length;
    }
    const turretStats = 'stats_drone_player_consumable_turret_sniper';
    const turretStart = stats.indexOf(Buffer.concat([nameRef(turretStats), nameRef(type)]));
    assert.ok(turretStart >= 0);
    const turretRow = stats.subarray(turretStart);
    const turretFaction = turretRow.readUInt8(factionOffset(turretRow, 'ID_ARCHETYPE_CULTIST_ENGINEER_TURRET_SNIPER'));
    assert.equal(turretFaction, 30);

    const hostility = resource('FactionHostilityFlags.bin');
    assert.equal(hostility.readUInt32BE(92), 32);
    const playerFaction = 0;
    const enemyFaction = 4;
    const turretHostility = hostility.readUInt32BE(104 + turretFaction * 4);
    assert.equal((turretHostility >>> playerFaction) & 1, 0);
    assert.equal((turretHostility >>> enemyFaction) & 1, 1);
    let modified = addClone(stats, friendlyStats, 'stats_scavenger_trash_hand2', type, 92, row => {
        const faction = factionOffset(row, 'ID_ARCHETYPE_NPC');
        assert.equal(row.readUInt8(faction), playerFaction);
        row.writeUInt8(turretFaction, faction);
        return replace(row, nameRef(friendlyStats), nameRef(beaconStats));
    });
    for (const robot of robots) {
        modified = addClone(modified, robot.sourceStats, robot.afterSourceStats, type, 92, row => {
            const faction = factionOffset(row, robot.archetype);
            const originalFaction = row.readUInt8(faction);
            assert.equal((turretHostility >>> originalFaction) & 1, 1);
            row.writeUInt8(turretFaction, faction);
            row = replace(row, nameRef(robot.loot), nameRef('loot_empty'));
            return replace(row, nameRef(robot.sourceStats), nameRef(robot.stats));
        });
    }
    changes.push(['CharacterStatsBlueprintManager.bin', modified]);
}
function addSpawnedActor(descriptions, { sourceActor, afterSourceActor, sourceStats, actor, stats },
    playerGroup = false, edit = row => row) {
    const indexCountOffset = 24;
    const count = descriptions.readUInt32BE(indexCountOffset);
    assert.ok(count < 255, 'The engine stores the spawned actor count in one byte.');
    let directoryEnd = indexCountOffset + 4;
    let directoryInsert = -1;
    const nextActor = stringField(afterSourceActor);
    for (let index = 0; index < count; index++) {
        const sizeFlag = descriptions.readUInt32BE(directoryEnd);
        assert.ok(sizeFlag >>> 31);
        if (descriptions.subarray(directoryEnd, directoryEnd + nextActor.length).equals(nextActor)) {
            assert.equal(directoryInsert, -1);
            directoryInsert = directoryEnd;
        }
        directoryEnd += 4 + (((sizeFlag & 0x7fffffff) + 3) & ~3);
    }
    assert.equal(descriptions.readUInt32BE(directoryEnd), count);
    assert.ok(directoryInsert >= 0);
    assert.equal(descriptions.indexOf(nameRef(actor)), -1);
    const records = addClone(descriptions, sourceActor, afterSourceActor, 'GameObject', directoryEnd, row => {
        if (playerGroup) {
            const rootGroup = nameRef('HUNTER');
            assert.equal(row.indexOf(rootGroup), 137);
            row = replace(row, rootGroup, nameRef('PLAYER'));
        }
        row = replace(row, nameRef(sourceStats), nameRef(stats));
        return edit(replace(row, nameRef(sourceActor), nameRef(actor)));
    });
    const expanded = splice(records, directoryInsert, 0, stringField(actor));
    expanded.writeUInt32BE(count + 1, indexCountOffset);
    assert.equal(expanded.readUInt32BE(directoryEnd + stringField(actor).length), count + 1);
    return expanded;
}
if (customHunter || scavengerCompanion) {
    const descriptions = resource('SpawnedObjectDescriptionManager.bin');
    assert.equal(descriptions.readUInt32BE(24), 252);
    const hunter = {
        sourceActor: scavengerCompanion ? 'char_scavenger_trash_hand2' : 'char_hunter',
        afterSourceActor: scavengerCompanion ? 'char_scavenger_trash_hand3' : 'char_nano_beast',
        sourceStats: scavengerCompanion ? 'stats_scavenger_trash_hand2' : 'stats_hunter',
        actor: allyActor, stats: beaconStats,
    };
    let modified = addSpawnedActor(descriptions, hunter, customHunter);
    for (const robot of robots) {
        if (riversideAndroid && robot.id === 'android') {
            const { addAndroidInteraction } = require('./riverside-android.cjs');
            modified = addSpawnedActor(modified, robot, false,
                row => addAndroidInteraction(row, riversideScene, { nameRef, splice, replace }));
        } else {
            modified = addSpawnedActor(modified, robot);
        }
    }
    changes.push(['SpawnedObjectDescriptionManager.bin', modified]);
}
for (const [, payload] of changes) payload.writeUInt32LE(payload.length - 24, 20);
const output = combatTest ? 'hunter-beacon-combat-v2' : toggleTest ? 'hunter-beacon-recall-v2' :
    cleanupTest ? 'hunter-beacon-cleanup-test' : navigationControl ? 'hunter-beacon-navigation-control' :
    manualDismissal ? 'hunter-beacon-manual-dismissal' : nearbyCombat ? 'hunter-beacon-nearby-combat' :
    alliedHunter ? 'hunter-beacon-friendly-actor' :
    riversideAndroid ? 'riverside-android-beacon' :
    robotUpdate ? 'robot-companions-recovery' :
    robotModules ? 'robot-companion-beacons' :
    hunterRetaliation ? 'hunter-beacon-retaliation' :
    hunterTravel ? 'hunter-beacon-travel' :
    hunterCombatRearm ? 'hunter-beacon-combat-rearm' :
    hunterIdleFollow ? 'hunter-beacon-idle-follow' :
    hunterFollowRecovery ? 'hunter-beacon-follow-recovery' :
    keepHunterNearby ? 'hunter-beacon-stay-nearby' :
    hunterPersistence ? 'hunter-beacon-companion-persistence' :
    hunterCompanion ? 'hunter-beacon-companion' :
    hunterTurretFaction ? 'hunter-beacon-turret-faction' :
    hunterTargetingTest ? 'hunter-beacon-targeting-test' :
    guardedHunter ? 'hunter-beacon-guarded-combat' :
    passiveCombat ? 'hunter-beacon-filtered-combat' :
    singleTargetCombat ? 'hunter-beacon-single-target-combat' :
    scavengerCompanion ? 'hunter-beacon-scavenger-companion' :
    turretAwareness ? 'hunter-beacon-turret-awareness' : turretSupport ? 'hunter-beacon-turret-support' :
    directGrant ? 'hunter-beacon-inventory-grant' : 'hunter-beacon-module';
const outputDirectory = process.env.SURGE2_COMPANION_BUILD_OUTPUT || path.join(__dirname, output);
writeReplacements(changes, outputDirectory);
console.log('Verified the standalone Hunter Beacon module archive.');
