const assert = require('node:assert/strict');

module.exports = function buildHunterCombat(actions, original, {
    sequence, nameRef, stringField, splice, replace, combatTest, nearbyCombat, initialAllyStats, guardedHunter,
    passiveCombat, singleTargetCombat, turretSupport, turretAwareness, scavengerCompanion,
    hunterCompanion, hunterPersistence, hunterBehavior, hunterFollowRecovery, hunterIdleFollow, hunterCombatRearm,
    hunterTravel, hunterRetaliation, clearHunterFollow, robot, automaticRecovery,
}) {
    const beacon = (robot?.id || 'hunter') + '_beacon';
    const title = robot?.title || 'Hunter Beacon';
    const companion = robot?.companion || 'a Hunter';
    const stateKey = beacon + '_state';
    const spawnSequence = 'SKILL_as_' + beacon + '_deploy';
    const initSequence = 'SPAWN_as_' + beacon + '_init';
    const dismissSequence = 'SKILL_as_' + beacon + '_dismiss';
    const firstCombatCheck = 'SKILL_as_' + beacon + '_check_target';
    const secondCombatCheck = 'SKILL_as_' + beacon + '_check_target_again';
    const followRecovery = 'SKILL_as_' + beacon + '_resume_follow';
    const followRecoveryAgain = 'SKILL_as_' + beacon + '_resume_follow_again';
    const rearmCombat = 'SKILL_as_' + beacon + '_rearm_combat';
    const beginTravel = 'SKILL_as_' + beacon + '_begin_travel';
    const marker = beacon + '_companion';
    const turretMarker = beacon + '_support_turret';
    const type = nameRef('TimedActionSequence');

    function sequenceHeader(name, duration, count) {
        const fields = Buffer.alloc(4);
        fields.writeFloatBE(duration);
        const clockAndCount = Buffer.alloc(8);
        clockAndCount.writeUInt32BE(4);
        clockAndCount.writeUInt32BE(count, 4);
        return Buffer.concat([nameRef(name), type, fields, nameRef('DefaultNonPlayerClock'), clockAndCount]);
    }

    function makeSequence(name, duration, entries) {
        return Buffer.concat([sequenceHeader(name, duration, entries.length), ...entries]);
    }

    // This action stores Lua source as a padded string, after its context reference.
    const scriptStart = 3235814;
    const scriptSource = 3236006;
    assert.equal(original.readUInt32BE(scriptStart + 36), 0x9324f8c0);
    assert.equal(original.readUInt32BE(scriptSource), 0x800003fb);
    function scriptAction(source, time = 0) {
        const template = Buffer.from(original.subarray(scriptStart, scriptSource));
        template.writeFloatBE(time, 24);
        return Buffer.concat([template, stringField(source)]);
    }

    const distanceFromPlayer = `local function distanceFromPlayer(hunter, player)
  local position = ObjectName:new("Position")
  local hunterPosition, playerPosition = PropertyValue:new(), PropertyValue:new()
  if not hunter:get(position, hunterPosition) or not player:get(position, playerPosition) then return end
  return (hunterPosition:asVector3() - playerPosition:asVector3()):length()
end`;
    const recallCompanion = `local function recallCompanion(companion, owner, state, health)
  local sequences = TimedActionSequenceManager.getInstance()
  local deploy = ObjectName:new("${spawnSequence}")
  if sequences:getActionSequenceInstance(deploy, owner) then return end
  state.recallHealth = health and health > 0 and health or nil
  state.name = nil
  sequences:playActionSequence(ObjectName:new("${dismissSequence}"), companion)
  sequences:playActionSequence(deploy, owner)
end`;
    const toggle = scriptAction(`${hunterTravel ? distanceFromPlayer + '\n\n' : ''}${automaticRecovery ?
        recallCompanion + '\n\n' : ''}function actions.onExecuteScript(contextObject)
  local level = getLevel()
  if not level or not contextObject then return end
  local sequences = TimedActionSequenceManager.getInstance()
  local state = package.loaded.${stateKey} or {}
  package.loaded.${stateKey} = state
  local hunter = state.name and level:getByName(ObjectName:new(state.name))
  local deploy = ObjectName:new("${spawnSequence}")
  local value = PropertyValue:new()${turretSupport ? `
  local turret = state.turret and level:getByName(ObjectName:new(state.turret))
  if turret and turret:get(ObjectName:new("NameAsChild"), value)
      and value:asObjectName() == ObjectName:new("${turretMarker}") then
    sequences:playActionSequence(ObjectName:new("${dismissSequence}"), turret)
  end
  state.turret = nil` : ''}
  if hunter and hunter:get(ObjectName:new("NameAsChild"), value)
      and value:asObjectName() == ObjectName:new("${marker}") then${automaticRecovery ? `
    local player = getPlayer()
    local distance = player and distanceFromPlayer(hunter, player)
    local health = hunter:get(ObjectName:new("Health"), value) and value:asFloat()
    if (health and health <= 0) or (distance and distance > 1200) then
      recallCompanion(hunter, contextObject, state, health)
      return
    end` : hunterTravel ? `
    local player = getPlayer()
    local distance = player and distanceFromPlayer(hunter, player)
    local recall = distance and distance > 1200
    if recall and sequences:getActionSequenceInstance(deploy, contextObject) then return end
    if recall and hunter:get(ObjectName:new("Health"), value) and value:asFloat() > 0 then
      state.recallHealth = value:asFloat()
    end
    state.name = nil` : ''}
    logInfo("${title}: dismissing the active ${robot ? companion.slice(2) : 'Hunter'}")
    sequences:playActionSequence(ObjectName:new("${dismissSequence}"), hunter)
    ${hunterTravel && !automaticRecovery ? 'if not recall then return end' : 'return'}
  end
  state.name = nil
  if not sequences:getActionSequenceInstance(deploy, contextObject) then
    logInfo("${title}: deploying ${companion}")
    sequences:playActionSequence(deploy, contextObject)
  end
end`);

    const scriptedAttacks = combatTest || guardedHunter || passiveCombat;
    const remember = scriptAction(`function actions.onExecuteScript(contextObject)
  if not contextObject then return end
  local state = package.loaded.${stateKey} or {}
  package.loaded.${stateKey} = state
  state.name = contextObject:getName():getString()
  logInfo("${title}: registered " .. state.name)${hunterTravel ? `
  if state.recallHealth then
    local health = PropertyValue:new(state.recallHealth)
    contextObject:set(ObjectName:new("Health"), health)
    state.recallHealth = nil
  end` : ''}${hunterRetaliation ? `
  state.retaliation = nil` : ''}${hunterIdleFollow ? `
  state.catchingUp = false` : ''}${automaticRecovery ? `
  state.stallOrigin = nil
  state.stallTicks = 0` : ''}${guardedHunter ? `
  state.allowedSkills = nil
  local allowed = PropertyValue:new()
  if contextObject:get(ObjectName:new("AllowedSkills"), allowed) then
    state.allowedSkills = allowed:asUInt()
  end` : ''}${scriptedAttacks ? `
  state.lastAttackTarget = nil${passiveCombat ? `
  state.reportedTargetAPI = nil` : ''}
  TimedActionSequenceManager.getInstance():playActionSequence(
    ObjectName:new("${firstCombatCheck}"), contextObject)` : ''}${hunterFollowRecovery ? `
  TimedActionSequenceManager.getInstance():playActionSequence(
    ObjectName:new("${followRecovery}"), contextObject)` : ''}
end`);

    function combatCheck(next) {
        const chooseTarget = passiveCombat ? `local playerController = player:getActorControllerComponent()
  if not playerController then return end
  local closestAvailable, target = pcall(function()
    return playerController:getClosestTarget()
  end)
  local potentialAvailable = false
  if not closestAvailable or not target then
    potentialAvailable, target = pcall(function()
      return playerController:getPotentialTarget()
    end)
    if not potentialAvailable then target = nil end
  end
  if not state.reportedTargetAPI then
    state.reportedTargetAPI = true
    logInfo("Hunter Beacon: automatic target lookup " .. tostring(closestAvailable or potentialAvailable))
  end` : `local enemyProperty = ObjectName:new("CurrentEnemy")
  local enemy = PropertyValue:new()
  if not ${guardedHunter ? 'contextObject' : 'player'}:get(enemyProperty, enemy) then return end
  local target = level:getByName(enemy:asObjectName())`;
        return scriptAction(`function actions.onExecuteScript(contextObject)
  local level = getLevel()
  local state = package.loaded.${stateKey}
  if not contextObject or not level or not state or contextObject:getName():getString() ~= state.name then return end
  local markerValue = PropertyValue:new()
  if not contextObject:get(ObjectName:new("NameAsChild"), markerValue)
      or markerValue:asObjectName() ~= ObjectName:new("${marker}") then return end
  local player = getPlayer()
  if not player then return end

  TimedActionSequenceManager.getInstance():playActionSequence(ObjectName:new("${next}"), contextObject)

  ${chooseTarget}
  if not target or target:getName() == player:getName() or target:getName():getString() == state.name then return end
  local attackable = PropertyValue:new()
  if not target:get(ObjectName:new("Attackable"), attackable) or not attackable:asBool() then return end
  local position = ObjectName:new("Position")
  local hunterPosition = PropertyValue:new()
  local targetPosition = PropertyValue:new()
  if not contextObject:get(position, hunterPosition) or not target:get(position, targetPosition) then return end
  local origin = hunterPosition:asVector3()
  if (origin - targetPosition:asVector3()):length() > 280 then return end${guardedHunter || passiveCombat ? `
  local healthProperty = ObjectName:new("Health")
  local health = PropertyValue:new()
  if not target:get(healthProperty, health) or health:asFloat() <= 0 then return end` : ''}${singleTargetCombat ? `
  -- Apply a small hit only to the chosen actor. Leave the last point of
  -- health for a normal finishing blow while testing target selection.
  local before = health:asFloat()
  if before <= 1 then return end
  health:fromFloat(math.max(1, before - 15))
  target:set(healthProperty, health)
end` : `${guardedHunter || passiveCombat ? `
  local playerPosition = PropertyValue:new()
  if not player:get(position, playerPosition) or (origin - playerPosition:asVector3()):length() < 350 then return end` : ''}${guardedHunter ? `
  if not state.allowedSkills or state.allowedSkills == 0 then return end` : ''}
  local controller = contextObject:getActorControllerComponent()
  if not controller then return end
  ${guardedHunter ? `local property = ObjectName:new("AllowedSkills")
  local enabled = PropertyValue:new()
  enabled:fromUInt(state.allowedSkills)
  local disabled = PropertyValue:new()
  disabled:fromUInt(0)
  local ran, skill = pcall(function()
    contextObject:set(property, enabled)
    return controller:activateSkill(ObjectName:new("hunter_attack_slash_01"), false, target)
  end)
  contextObject:set(property, disabled)
  if not ran then return end` : `${passiveCombat ? `local targetNameValue = PropertyValue:new()
  targetNameValue:fromObjectName(target:getName())
  contextObject:set(ObjectName:new("CurrentEnemy"), targetNameValue)` : `contextObject:set(enemyProperty, enemy)`}
  local skill = controller:activateSkill(ObjectName:new("hunter_attack_slash_01"), false, target)`}
  local targetName = target:getName():getString()
  if skill and targetName ~= state.lastAttackTarget then
    state.lastAttackTarget = targetName
    logInfo("Hunter Beacon: started slash at " .. targetName)
  end
end`}`, 0.9);
    }

    // The crab's one-action cleanup is a complete native Despawn sequence.
    const despawn = Buffer.from(original.subarray(9461363, 9461539));
    assert.deepEqual(despawn.subarray(4, 28), nameRef('Despawn'));
    assert.equal(despawn.readFloatBE(28), 4);
    assert.equal(despawn.readUInt32BE(40), 0xb14eb6ba);
    assert.ok(despawn.includes(nameRef('ContextObject')));
    despawn.writeFloatBE(0, 28);

    // Preserve the existing follow, collision and interaction setup.
    const navigationStart = 3604861;
    const navigationEnd = 3608414;
    assert.equal(original.readUInt32BE(navigationStart - 4), 14);
    const firstActionEnd = 3605150;
    assert.equal(original.readUInt32BE(firstActionEnd + 32), 0x1f8437d7);
    const firstAction = replace(original.subarray(navigationStart, firstActionEnd),
        nameRef('nav_mesh_tester'), nameRef(marker));
    let navigation = original.subarray(firstActionEnd, navigationEnd);
    let navigationCount = 14;
    if (clearHunterFollow) {
        const followProperty = Buffer.concat([nameRef('FollowTargetName'), Buffer.from([0x0d])]);
        const followPlayer = Buffer.concat([followProperty, nameRef('char_hero')]);
        const clearFollow = Buffer.concat([followProperty, nameRef('0x0')]);
        assert.deepEqual(original.subarray(8349943 - 16, 8349943 - 16 + clearFollow.length), clearFollow);
        assert.equal(navigation.indexOf(followPlayer), navigation.lastIndexOf(followPlayer));
        navigation = replace(navigation, followPlayer, clearFollow);
    }
    if (hunterCompanion) {
        navigation = Buffer.from(navigation);
        const combatProperties = hunterPersistence ? ['Attackable', 'Killable'] : ['Attackable'];
        for (const property of combatProperties) {
            const ref = nameRef(property);
            const offset = navigation.indexOf(ref);
            assert.ok(offset >= 0, property);
            assert.equal(offset, navigation.lastIndexOf(ref));
            const value = offset + ref.length;
            assert.equal(navigation.readUInt8(value), 1);
            assert.equal(navigation.readUInt32BE(value + 1), 0);
            navigation.writeUInt32BE(1, value + 1);
        }
        if (hunterTravel) {
            const speed = nameRef('FollowSpeed');
            const offset = navigation.indexOf(speed);
            assert.ok(offset >= 0);
            const value = offset + speed.length;
            assert.equal(navigation.readUInt8(value), 3);
            assert.equal(navigation.readFloatBE(value + 1), 400);
            navigation.writeFloatBE(600, value + 1);
        }
    }
    if (scriptedAttacks || nearbyCombat) {
        const removedActions = [[3605897, 3606158], [3607194, 3607354]];
        if (!guardedHunter) removedActions.push([3605648, 3605897]);
        if (nearbyCombat && !guardedHunter) removedActions.push([3605391, 3605648]);
        if (hunterPersistence) removedActions.push([3606158, 3606419]);
        for (const [start, end] of removedActions) {
            const action = original.subarray(start, end);
            assert.equal(action.readUInt32BE(12), 0x80000003);
            navigation = replace(navigation, action, Buffer.alloc(0));
        }
        navigationCount -= removedActions.length;
    }

    const allySetup = [];
    const activateAI = [];
    const baseTransformActions = [];
    if (nearbyCombat) {
        // Use the same player-faction stats that the game assigns to friendly NPCs.
        if (!initialAllyStats) {
            const stats = original.subarray(12074637, 12074954);
            assert.equal(stats.readUInt32BE(32), 0x1f8437d7);
            assert.equal(original.readUInt32BE(12074954 + 32), 0x1f8437d7);
            assert.ok(stats.includes(nameRef('ContextObject')));
            assert.ok(stats.includes(nameRef('CharacterStatsBlueprintName')));
            allySetup.push(replace(stats, nameRef('stats_boss_prophet_turret_gun'),
                nameRef('stats_npc_combat_friendly')));
        }

        // Enable combat after initializing friendly stats and navigation properties.
        const inactive = original.subarray(3605150, 3605391);
        const active = Buffer.from(inactive);
        const property = nameRef('AIActive');
        const propertyOffset = active.indexOf(property);
        assert.ok(propertyOffset >= 0);
        const valueOffset = propertyOffset + property.length;
        assert.equal(active.readUInt8(valueOffset), 1);
        assert.equal(active.readUInt32BE(valueOffset + 1), 0);
        active.writeUInt32BE(1, valueOffset + 1);
        active.writeFloatBE(0.2, 20);
        navigation = replace(navigation, inactive, Buffer.alloc(0));
        allySetup.unshift(inactive);
        if (hunterCompanion && !robot) {
            // Match the stock non-cloaking Hunter's behavior, gear and skill settings.
            const noCloak = [
                [12486464, 12486757, 'AIBehaviorName', 'ai_hunter_no_cloak'],
                [12486757, 12487030, 'CombatGearPieceFlags', 'upperbody'],
                [12487030, 12487323, 'SkillSelectorHint', 'cloak_destroyed'],
            ];
            for (const [start, end, property, stockValue] of noCloak) {
                const action = original.subarray(start, end);
                assert.equal(action.readFloatBE(20), 0);
                assert.equal(action.readUInt32BE(28), 0);
                assert.equal(action.readUInt32BE(32), 0x1f8437d7);
                assert.ok(action.includes(nameRef(property)));
                assert.ok(action.includes(nameRef(stockValue)));
                allySetup.push(property === 'AIBehaviorName' ?
                    replace(action, nameRef(stockValue), nameRef(hunterBehavior)) : action);
            }
            assert.deepEqual(original.subarray(12487323 + 32, 12487371 + 24),
                nameRef('SetArrayElementProperty'));
        }
        if (robot?.id === 'guardian') {
            // Use the ground locomotion setup from the stock Guardian spawn.
            // The stock collision action has a nonstandard timing header. Copy its
            // property payload into a regular unconditional action.
            const collision = Buffer.concat([
                original.subarray(3606158, 3606158 + 32),
                original.subarray(12630314, 12630543),
            ]);
            const animation = original.subarray(12631494, 12631787);
            const unconditionalName = nameRef('0x0');
            for (const [action, property] of [[collision, 'CollisionMask'], [animation, 'AnimationSelectorActionHint']]) {
                assert.deepEqual(action.subarray(0, unconditionalName.length), unconditionalName);
                assert.equal(action.readUInt32BE(28), 0);
                assert.equal(action.readUInt32BE(32), 0x1f8437d7);
                assert.ok(action.includes(nameRef(property)));
            }
            assert.ok(animation.includes(nameRef('ground')));
            allySetup.push(collision, animation);
        }
        if (hunterPersistence) {
            // Give the Hunter a valid return point and its usual combat query flags.
            const stockSetup = [
                [12487646, 12487987, 'SetPropertyFromObject', 'BasePosition'],
                [12487987, 12488336, 'SetPropertyFromObject', 'BaseOrientation'],
                [12488336, 12488597, 'SetProperty', 'BaseTransformSet'],
                [6860374, 6860631, 'SetProperty', 'QueryFlags'],
                [6860631, 6860888, 'SetProperty', 'StatsFlags'],
            ];
            for (const [start, end, type, property] of stockSetup) {
                const action = original.subarray(start, end);
                const actionType = nameRef(type);
                assert.equal(action.readFloatBE(20), 0);
                assert.equal(action.readUInt32BE(28), 0);
                assert.deepEqual(action.subarray(32, 32 + actionType.length), actionType);
                assert.ok(action.includes(nameRef(property)));
                allySetup.push(action);
                if (property.startsWith('Base')) baseTransformActions.push(action);
            }
            assert.equal(original.readUInt32BE(12488597 + 28), 1);
            assert.ok(original.subarray(12488597 + 32, 12488657).includes(nameRef('IsFemale')));
        }
        if (scavengerCompanion) {
            // The Government checkpoint uses these settings on the same Scavenger.
            const radius = original.subarray(8368314, 8368583);
            const angle = original.subarray(8368583, 8368852);
            assert.equal(radius.readUInt32BE(32), 0x1f8437d7);
            assert.equal(angle.readUInt32BE(32), 0x1f8437d7);
            assert.ok(radius.includes(nameRef('VisualPerceptionRadius')));
            assert.ok(angle.includes(nameRef('VisualPerceptionDirRange')));
            assert.deepEqual(original.subarray(8368852 + 32, 8368904), nameRef('Stop'));
            activateAI.push(radius, angle);
        }
        if (robot) {
            const sightAngle = original.subarray(8368583, 8368852);
            assert.ok(sightAngle.includes(nameRef('VisualPerceptionDirRange')));
            activateAI.push(sightAngle);
        }
        activateAI.push(active);
        navigationCount += allySetup.length + activateAI.length - 1;
    }

    const deployHeader = sequenceHeader(sequence, 1, 3);
    const deployStart = actions.indexOf(deployHeader);
    const deployEnd = actions.indexOf(nameRef('SKILL_as_drone_player_preorder_loot_finder'), deployStart);
    assert.ok(deployStart >= 0 && deployEnd > deployStart);
    let deploy = replace(actions.subarray(deployStart + deployHeader.length, deployEnd),
        nameRef('DEV_as_test_nav_spawned_sequence'), nameRef(initSequence));
    let deployCount = 3;
    let supportSequence;
    let supportActionCount = 0;
    if (turretSupport) {
        const stockInit = 'SPAWN_as_spawned_sequence_drone_player_consumable_turret_sniper';
        const supportInit = 'SPAWN_as_hunter_beacon_support_turret';
        const template = original.subarray(12241178, 12246662);
        const duration = template.readFloatBE(nameRef(stockInit).length + type.length);
        const stockHeader = sequenceHeader(stockInit, duration, 19);
        assert.deepEqual(template.subarray(0, stockHeader.length), stockHeader);

        const turretActions = template.subarray(stockHeader.length);
        const tagTurret = replace(firstAction.subarray(4), nameRef(marker), nameRef(turretMarker));
        const trackTurret = scriptAction(`function actions.onExecuteScript(contextObject)
  if not contextObject then return end
  local state = package.loaded.${stateKey} or {}
  package.loaded.${stateKey} = state
  state.turret = contextObject:getName():getString()
end`).subarray(4);
        const setup = [tagTurret, trackTurret];
        if (turretAwareness) {
            // Reuse the cultist sniper turret's sight angle action on this summon.
            const sightAngle = Buffer.from(original.subarray(12184207, 12184476));
            assert.equal(sightAngle.readFloatBE(20), 0);
            assert.equal(sightAngle.readUInt32BE(28), 0);
            assert.equal(sightAngle.readUInt32BE(32), 0x1f8437d7);
            const property = nameRef('VisualPerceptionDirRange');
            const offset = sightAngle.indexOf(property);
            assert.ok(offset >= 0);
            const value = offset + property.length;
            assert.equal(sightAngle.readUInt8(value), 0x0b);
            assert.equal(sightAngle.readFloatBE(value + 1), 60);
            sightAngle.writeFloatBE(180, value + 1);
            setup.push(sightAngle);
        }
        supportActionCount = 19 + setup.length;
        supportSequence = Buffer.concat([sequenceHeader(supportInit, duration, supportActionCount),
            turretActions.subarray(0, 4), ...setup, turretActions.subarray(4)]);

        const spawnTurret = Buffer.from(original.subarray(11177804, 11178212));
        assert.equal(spawnTurret.readUInt32BE(32), 0xf80cbc9a);
        assert.ok(spawnTurret.includes(nameRef('char_drone_player_consumable_turret_sniper')));
        spawnTurret.writeFloatBE(0.25, 20);
        const originalSound = nameRef('EventAttackTrapActivate');
        const soundNameIndex = deploy.indexOf(originalSound);
        const soundStart = soundNameIndex - (11178400 - 11178212);
        assert.equal(deploy.readUInt32BE(soundStart + 32), 0xb8501a5f);
        deploy = splice(deploy, soundStart, 0, replace(spawnTurret, nameRef(stockInit), nameRef(supportInit)));
        deployCount++;
    }
    const combatSequences = scriptedAttacks ? [
        makeSequence(firstCombatCheck, 1, [combatCheck(secondCombatCheck)]),
        makeSequence(secondCombatCheck, 1, [combatCheck(firstCombatCheck)]),
    ] : [];
    let recoveryActionCount = 0;
    if (hunterFollowRecovery) {
        const interval = 0.25;
        // Use a stock CurrentState prerequisite, matching ReturnToBase instead of Relaxed.
        const guard = Buffer.from(original.subarray(2614255, 2614452));
        assert.equal(guard.readUInt32BE(28), 1);
        assert.equal(guard.readUInt32BE(32), 0xffa17d78);
        assert.equal(guard.readUInt32BE(2614395 - 2614255), 5);
        assert.equal(original.readUInt32BE(2614452), 0x1f8437d7);
        guard.writeFloatBE(interval, 20);
        guard.writeUInt32BE(2, 2614395 - 2614255);
        const follow = original.subarray(3607872, 3608157);
        const idle = Buffer.from(original.subarray(13184426, 13184680));
        assert.ok(follow.includes(nameRef('FollowTargetName')) && follow.includes(nameRef('char_hero')));
        const stateProperty = nameRef('CurrentState');
        const stateOffset = idle.indexOf(stateProperty);
        assert.ok(stateOffset >= 0);
        const stateValue = stateOffset + stateProperty.length;
        assert.equal(idle.readUInt8(stateValue), 0x12);
        assert.equal(idle.readUInt8(stateValue + 1), 1);
        idle.writeUInt8(0, stateValue + 1);
        assert.equal(idle.readUInt32BE(32), 0x1f8437d7);
        assert.equal(original.readUInt32BE(13184680 + 32), 0x1f8437d7);
        const restoreFollow = Buffer.concat([Buffer.alloc(4), guard, follow.subarray(32)]);
        const resetToIdle = Buffer.concat([guard, idle.subarray(32)]);
        const movementActions = [];
        if (hunterIdleFollow) {
            const catchUp = scriptAction(`${distanceFromPlayer}

function actions.onExecuteScript(contextObject)
  local state = package.loaded.${stateKey}
  if not contextObject or not state or state.catchingUp or contextObject:getName():getString() ~= state.name then return end
  local player = getPlayer()
  if not player then return end
  local distance = distanceFromPlayer(contextObject, player)
  if not distance or distance <= 320 then return end

  local value = PropertyValue:new()
  value:fromObjectName(player:getName())
  contextObject:set(ObjectName:new("FollowTargetName"), value)
  ${hunterTravel ? `TimedActionSequenceManager.getInstance():playActionSequence(
    ObjectName:new("${beginTravel}"), contextObject)` : `value:fromBool(false)
  contextObject:set(ObjectName:new("AIActive"), value)`}
  state.catchingUp = true
end`);
            assert.equal(catchUp.readUInt32BE(36), 0x9324f8c0);
            // The stock crouched search animation sets CurrentState to 15.
            const movementStates = robot ? [0, 5] : hunterTravel ? [0, 5, 15] : [0];
            for (const state of movementStates) {
                const movementGuard = Buffer.from(guard);
                movementGuard.writeFloatBE(0.26, 20);
                movementGuard.writeUInt32BE(state, 2614395 - 2614255);
                movementActions.push(Buffer.concat([movementGuard, catchUp.subarray(36)]));
            }
        }
        if (hunterTravel && robot) {
            const aiInactive = original.subarray(3605150, 3605391);
            combatSequences.push(makeSequence(beginTravel, 0.15,
                [Buffer.concat([Buffer.alloc(4), idle]), aiInactive]));
            recoveryActionCount++;
        } else if (hunterTravel) {
            const stopAnimation = Buffer.from(original.subarray(7218288, 7218560));
            assert.equal(stopAnimation.readUInt32BE(28), 0);
            assert.equal(stopAnimation.readUInt32BE(32), 0x9f01ea09);
            assert.equal(original.indexOf(nameRef('PlaySkeletalAnimation'), 7218560), 7218560 + 32);
            stopAnimation.writeFloatBE(0, 20);
            const stopSearch = replace(stopAnimation, nameRef('robotic_android_layer_attachments_extend'),
                nameRef('hunter_idle_searchfront'));
            const animationHint = original.subarray(6860888, 6861181);
            assert.ok(animationHint.includes(nameRef('AnimationSelectorActionHint')));
            assert.ok(animationHint.includes(nameRef('combat')));
            const aiInactive = original.subarray(3605150, 3605391);
            const travelActions = [Buffer.concat([Buffer.alloc(4), stopSearch]), idle, animationHint, aiInactive];
            combatSequences.push(makeSequence(beginTravel, 0.15, travelActions));
            recoveryActionCount += travelActions.length - 1;
        }
        const enemyRetaliation = `local function updateEnemyRetaliation(hunter, state)
  local level, player = getLevel(), getPlayer()
  if not level or not player then return end

  local hunterName = hunter:getName()
  local currentEnemy = ObjectName:new("CurrentEnemy")
  local value = PropertyValue:new()
  if not hunter:get(currentEnemy, value) then return end
  local enemyName = value:asObjectName()
  if enemyName == hunterName or enemyName == player:getName() then return end
  local name = enemyName:getString()
  local enemy = level:getByName(enemyName)
  if not enemy or not enemy:get(ObjectName:new("Health"), value) then return end
  local health = value:asFloat()
  if health <= 0 then return end

  local record = state.retaliation
  local newTarget = not record or record.target ~= name
  if newTarget then
    record = { target = name, health = health, ticks = 0 }
    state.retaliation = record
  end
  local hit = newTarget or health < record.health
  record.health = health

  if not enemy:get(ObjectName:new("ObjectNameLastAffectedBy"), value)
      or value:asObjectName() ~= hunterName then
    record.ticks = 0
    return
  end
  if hit then record.ticks = 6 end
  if record.ticks <= 0 then return end
  record.ticks = record.ticks - 1
  if not enemy:get(currentEnemy, value) or value:asObjectName() == hunterName then return end
  value:fromObjectName(hunterName)
  enemy:set(currentEnemy, value)
end

`;
        const recoverFromStall = `${recallCompanion}

local function recoverFromStall(companion, player, state, distance)
  if distance <= 1200 then
    state.stallOrigin = nil
    state.stallTicks = 0
    return
  end

  local value = PropertyValue:new()
  if not companion:get(ObjectName:new("Position"), value) then return end
  local position = value:asVector3()
  if not state.stallOrigin or (position - state.stallOrigin):length() > 75 then
    state.stallOrigin = Vector3:new(position.x, position.y, position.z)
    state.stallTicks = 0
    return
  end

  state.stallTicks = state.stallTicks + 1
  if state.stallTicks < 16 or not companion:get(ObjectName:new("Health"), value) then return end
  local health = value:asFloat()
  if health > 0 then recallCompanion(companion, player, state, health) end
end

`;
        for (const [name, next] of [[followRecovery, followRecoveryAgain], [followRecoveryAgain, followRecovery]]) {
            const repeat = scriptAction(`${hunterIdleFollow ? distanceFromPlayer + '\n\n' : ''}${hunterRetaliation ? enemyRetaliation : ''}${automaticRecovery ?
                recoverFromStall : ''}function actions.onExecuteScript(contextObject)
  local state = package.loaded.${stateKey}
  if not contextObject or not state or contextObject:getName():getString() ~= state.name then return end
  local marker = PropertyValue:new()
  if not contextObject:get(ObjectName:new("NameAsChild"), marker)
      or marker:asObjectName() ~= ObjectName:new("${marker}") then return end
  TimedActionSequenceManager.getInstance():playActionSequence(ObjectName:new("${next}"), contextObject)${hunterIdleFollow ? `
  if not state.catchingUp then${hunterRetaliation ? `
    updateEnemyRetaliation(contextObject, state)` : ''}
    return
  end
  local player = getPlayer()
  if not player then return end
  local distance = distanceFromPlayer(contextObject, player)
  if not distance then return end
  ${automaticRecovery ? `if distance > 260 then
    recoverFromStall(contextObject, player, state, distance)
    return
  end
  state.stallOrigin = nil
  state.stallTicks = 0` : `if distance > ${hunterCombatRearm ? 260 : 200} then return end`}
  ${hunterCombatRearm ? `TimedActionSequenceManager.getInstance():playActionSequence(
    ObjectName:new("${rearmCombat}"), contextObject)` : `local active = PropertyValue:new()
  active:fromBool(true)
  contextObject:set(ObjectName:new("AIActive"), active)`}
  state.catchingUp = false` : ''}
end`, interval).subarray(4);
            combatSequences.push(makeSequence(name, 0.35, [restoreFollow, resetToIdle, repeat, ...movementActions]));
            recoveryActionCount += 2 + movementActions.length;
        }
    }
    if (hunterCombatRearm) {
        // Rebase the stock Hunter's combat leash before restoring its AI and vision.
        assert.equal(baseTransformActions.length, 3);
        const active = Buffer.from(original.subarray(6240380, 6240633));
        const aiActive = nameRef('AIActive');
        const activeOffset = active.indexOf(aiActive);
        assert.ok(activeOffset >= 0 && active.includes(nameRef('ContextObject')));
        assert.equal(active.readUInt32BE(32), 0x1f8437d7);
        assert.equal(active.readUInt32BE(activeOffset + aiActive.length + 1), 1);
        active.writeFloatBE(0.05, 20);
        const enablePerception = replace(active, aiActive, nameRef('PerceptionEnabled'));
        const flags = Buffer.from(original.subarray(6674426, 6674675));
        assert.equal(flags.readUInt32BE(32), 0x1f8437d7);
        assert.ok(flags.includes(nameRef('PerceptionFlags')));
        flags.writeFloatBE(0.05, 20);
        const rearmActions = [Buffer.concat([Buffer.alloc(4), baseTransformActions[0]]),
            ...baseTransformActions.slice(1), active, enablePerception, flags];
        combatSequences.push(makeSequence(rearmCombat, 0.15, rearmActions));
        recoveryActionCount += rearmActions.length - 1;
    }
    const replacement = Buffer.concat([
        makeSequence(sequence, 1, [toggle]),
        sequenceHeader(spawnSequence, 1, deployCount),
        deploy,
        sequenceHeader(initSequence, original.readFloatBE(3604809), navigationCount + 1),
        firstAction,
        // The first action carries the sequence's four-byte prefix. The
        // registration action runs within this sequence and shares that prefix.
        remember.subarray(4),
        ...allySetup,
        navigation,
        ...activateAI,
        makeSequence(dismissSequence, 0.1, [despawn]),
        ...(supportSequence ? [supportSequence] : []),
        ...combatSequences,
    ]);
    const result = splice(actions, deployStart, deployEnd - deployStart, replacement);
    result.writeUInt32BE(actions.readUInt32BE(64) + 3 + combatSequences.length + Number(turretSupport), 64);
    result.writeUInt32BE(actions.readUInt32BE(68) + 1 + navigationCount + 1 + 1
        + combatSequences.length + recoveryActionCount + (deployCount - 3) + supportActionCount, 68);
    return result;
};
