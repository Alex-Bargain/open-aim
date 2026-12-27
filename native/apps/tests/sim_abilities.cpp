#include "av/core/json.hpp"
#include "av/sim/abilities.hpp"
#include "av/sim/hitscan.hpp"
#include "sim_drill_fixture.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <doctest/doctest.h>
#include <filesystem>
#include <fstream>
#include <numbers>
#include <stdexcept>
#include <string>

using namespace av::sim;

namespace {

AbilityRules loaded_rules()
{
    return AbilityRules::load(
        av::read_json(std::filesystem::path(AV_TEST_SOURCE_ROOT) / "data/rulesets/upstream.json"));
}

AbilityState jett_state()
{
    AbilityState state;
    state.agent = AgentId::jett;
    state.enabled = true;
    state.tailwindCharges = 1;
    state.updraftCharges = 1;
    state.blades = 5;
    return state;
}

void step_tick(AbilityState& state, const AbilityRules& rules, std::int64_t tick,
               const AbilityInput& input, PlayerState& player, bool grounded)
{
    auto step = ability_before_movement(state, rules, tick, input, {}, player, grounded,
                                        false, {}, 1e9, 5.4);
    (void)step;
    ability_after_movement(state, rules, tick, input, player, false, {},
                           step.events);
}

}

TEST_CASE("Ability rules load the pinned upstream timings")
{
    const auto rules = loaded_rules();
    REQUIRE(rules.enabled);
    CHECK(rules.jett.tailwind.primingTicks == 128);
    CHECK(rules.jett.tailwind.primedTicks == 960);
    CHECK(rules.jett.tailwind.dashStateTicks == 58);
    CHECK(rules.jett.tailwind.forceTicks == 58);
    CHECK(rules.jett.tailwind.gain == doctest::Approx(1.0));
    CHECK(rules.jett.updraft.recoverySeconds == doctest::Approx(0.6));
    CHECK(rules.neon.equipSeconds == doctest::Approx(0.6));
    CHECK(rules.neon.slideSpeed == doctest::Approx(12));
    CHECK(rules.chamber.headhunterWeapon == "headhunter");
    CHECK(rules.chamber.tourdeforceWeapon == "tourdeforce");
    CHECK(rules.jett.glide.floorRayMinNormal == doctest::Approx(0.5));
    // jett-ult-v2 (rules 3), jett-ult-v3, jett-glide-force-v2 and jett-updraft-fire-v1 (rules 4).
    CHECK(rules.jett.bladestormFinite);
    CHECK(rules.jett.bladestormFirstEquipSeconds == doctest::Approx(1.02));
    CHECK(rules.jett.bladestormEquipSeconds == doctest::Approx(0.5));
    CHECK(rules.jett.bladestormEmptySingleSeconds == doctest::Approx(0.167));
    CHECK(rules.jett.bladestormEmptyBurstSeconds == doctest::Approx(0.45));
    CHECK(rules.jett.bladestormCommitBeforeEquip);
    CHECK(rules.jett.glide.maxStartVerticalSpeed == doctest::Approx(0.0));
    CHECK_FALSE(rules.jett.glide.keepMomentum);
    CHECK_FALSE(rules.jett.updraft.blockFire);
    // replay-rules-v1: recordings from rules 2 and older keep the old way.
    const auto source = av::read_json(
        std::filesystem::path(AV_TEST_SOURCE_ROOT) / "data/rulesets/upstream.json");
    const auto legacy = AbilityRules::load(source, 2);
    CHECK_FALSE(legacy.jett.bladestormFinite);
    CHECK_FALSE(legacy.jett.bladestormCommitBeforeEquip);
    CHECK_FALSE(legacy.jett.glide.keepMomentum);
    CHECK(legacy.jett.updraft.blockFire);
    // Rules 3 keep jett-ult-v2 and the jett-glide-momentum-v1 force.
    const auto v3 = AbilityRules::load(source, 3);
    CHECK(v3.jett.bladestormFinite);
    CHECK_FALSE(v3.jett.bladestormCommitBeforeEquip);
    CHECK(v3.jett.glide.keepMomentum);
    CHECK(v3.jett.updraft.blockFire);
}

TEST_CASE("Cloudburst commits, bends while held, and expires its zone")
{
    const auto rules = loaded_rules().jett.cloudburst;
    const ProjectileWorld world;
    CloudburstState straight, curved;
    for (int tick = 0; tick < rules.commitTicks; ++tick) {
        step_cloudburst(straight, rules, true, tick, tick == 0, false, {}, {}, 0, world);
        step_cloudburst(curved, rules, true, tick, tick == 0, true, {}, {}, 0, world);
    }
    CHECK(straight.phase == 2);
    CHECK(curved.phase == 2);
    for (int tick = rules.commitTicks; tick <= rules.commitTicks + rules.fuseTicks; ++tick) {
        step_cloudburst(straight, rules, true, tick, false, false, {}, {1, 0}, 0, world);
        step_cloudburst(curved, rules, true, tick, false, true, {}, {1, 0}, 0, world);
    }
    CHECK(straight.phase == 0);
    CHECK(curved.phase == 0);
    CHECK(curved.zones[0].position.x < straight.zones[0].position.x);
    CHECK(cloudburst_scale(rules, 0) == doctest::Approx(0));
    CHECK(cloudburst_scale(rules, rules.expandTicks) == doctest::Approx(1));
    CHECK(cloudburst_scale(rules, rules.lifeTicks) == doctest::Approx(0));
    const auto born = curved.zones[0].bornTick;
    REQUIRE(born >= 0);
    step_cloudburst(curved, rules, true, born + rules.lifeTicks - 1, false, false, {}, {}, 0, world);
    CHECK(curved.zones[0].bornTick == born);
    step_cloudburst(curved, rules, true, born + rules.lifeTicks, false, false, {}, {}, 0, world);
    CHECK(curved.zones[0].bornTick == -1);
}

TEST_CASE("Cloudburst forms a zone against collision")
{
    const auto rules = loaded_rules().jett.cloudburst;
    const std::array<ProjectileTriangle, 1> wall{{
        {{{{-10, -10, -2}, {10, -10, -2}, {0, 10, -2}}}, ShotSurface::concrete}
    }};
    const ProjectileWorld world(wall);
    CloudburstState state;
    for (int tick = 0; tick < 64 && state.zones[0].bornTick < 0; ++tick) {
        step_cloudburst(state, rules, true, tick, tick == 0, false, {}, {}, 0, world);
    }
    REQUIRE(state.zones[0].bornTick >= 0);
    CHECK(state.phase == 0);
    CHECK(state.zones[0].position.z == doctest::Approx(-2 + rules.normalOffset));
}

TEST_CASE("Cloudburst cast starts through the drill input")
{
    DrillFile file;
    file.doc.rules.duration = 10;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.fireMode = "hold";
    file.doc.rules.scoring = "clicking";
    file.doc.rules.playerMovable = true;
    test::DrillResources resources;
    auto world = test::drill_world(file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::jett});
    DrillInput input;
    input.ability1 = true;
    input.ability1Held = true;
    input.fire = true;
    round.step(input);
    CHECK(round.ability_state().cloudburst.phase == 1);
    CHECK(round.abilities().fireBlocked);
    CHECK(round.result().shots == 0);
}

TEST_CASE("Ability rules fail loudly when the abilities object is missing")
{
    const nlohmann::json ruleset = nlohmann::json::object();
    CHECK_THROWS_AS(static_cast<void>(AbilityRules::load(ruleset)), std::invalid_argument);
}

TEST_CASE("Jett Tailwind primes for one second then dashes on the second press")
{
    const auto rules = loaded_rules();
    auto state = jett_state();
    PlayerState player;
    player.grounded = true;

    AbilityInput press;
    press.ePressed = true;
    auto step = ability_before_movement(state, rules, 1, press, {}, player, true, false, {}, 1e9,
                                        5.4);
    CHECK(state.tailwindPhase == 1);
    REQUIRE(step.events.size() == 1);
    CHECK(step.events[0].type == AbilityEventType::accepted);

    for (std::int64_t tick = 2; tick <= 128; ++tick) {
        step_tick(state, rules, tick, {}, player, true);
    }
    CHECK(state.tailwindPhase == 2);

    step = ability_before_movement(state, rules, 129, press, {}, player, true, false, {}, 1e9,
                                   5.4);
    CHECK(state.tailwindPhase == 3);
    CHECK(step.forceSlide);
    const double firstTick = std::hypot(player.velocity.x, player.velocity.z);
    CHECK(firstTick == doctest::Approx(rules.jett.tailwind.accel * tick_seconds));

    for (std::int64_t tick = 130; tick <= 139; ++tick) {
        step_tick(state, rules, tick, {}, player, true);
    }
    const double cruise = std::hypot(player.velocity.x, player.velocity.z);
    CHECK(cruise > 20);
    CHECK(cruise < 30);

    for (std::int64_t tick = 140; tick <= 187; ++tick) {
        step_tick(state, rules, tick, {}, player, true);
    }
    CHECK(state.tailwindPhase == 0);
}

TEST_CASE("Jett Tailwind ignores a second press while priming")
{
    const auto rules = loaded_rules();
    auto state = jett_state();
    PlayerState player;
    player.grounded = true;
    AbilityInput press;
    press.ePressed = true;
    (void)ability_before_movement(state, rules, 1, press, {}, player, true, false, {}, 1e9, 5.4);
    auto step = ability_before_movement(state, rules, 2, press, {}, player, true, false, {}, 1e9,
                                        5.4);
    CHECK(state.tailwindPhase == 1);
    REQUIRE(!step.events.empty());
    CHECK(step.events.front().type == AbilityEventType::rejected);
    CHECK(step.events.front().reason == "phase");
}

TEST_CASE("Jett Updraft spends one charge, starts after the delay and rejects in recovery")
{
    const auto rules = loaded_rules();
    auto state = jett_state();
    PlayerState player;
    player.grounded = true;
    AbilityInput press;
    press.qPressed = true;

    auto step = ability_before_movement(state, rules, 2, press, {}, player, true, false, {}, 1e9,
                                        5.4);
    CHECK(state.updraftAt == 2);
    CHECK(state.updraftUntil == 2 + 77);
    CHECK(state.updraftSpeed == doctest::Approx(11.5));
    REQUIRE(!step.events.empty());
    CHECK(step.events.front().type == AbilityEventType::accepted);

    step = ability_before_movement(state, rules, 3, press, {}, player, true, false, {}, 1e9, 5.4);
    REQUIRE(!step.events.empty());
    CHECK(step.events.front().type == AbilityEventType::rejected);
    CHECK(step.events.front().reason == "blocked");

    player.grounded = true;
    player.velocity.y = 0;
    (void)ability_before_movement(state, rules, 15, {}, {}, player, true, false, {}, 1e9, 5.4);
    CHECK(player.velocity.y > 0);
    CHECK(player.velocity.y <= 20);
    CHECK_FALSE(player.grounded);
}

TEST_CASE("Jett Updraft starts at 11.5 m/s on the ground and 7 m/s two metres up")
{
    const auto rules = loaded_rules();
    auto state = jett_state();
    PlayerState player;
    player.position.y = 4;
    player.jumpStartY = 2;
    player.grounded = false;
    player.velocity.y = -1;
    AbilityInput press;
    press.qPressed = true;
    (void)ability_before_movement(state, rules, 1, press, {}, player, false, false, {}, 1e9, 5.4);
    CHECK(state.updraftSpeed == doctest::Approx(7.0));

    state = jett_state();
    player.position.y = 4;
    player.jumpStartY = 4;
    player.grounded = true;
    (void)ability_before_movement(state, rules, 1, press, {}, player, true, false, {}, 1e9, 5.4);
    CHECK(state.updraftSpeed == doctest::Approx(11.5));
}

TEST_CASE("Jett glide hands the force to movement only above the floor gate")
{
    const auto rules = loaded_rules();
    auto state = jett_state();
    PlayerState player;
    player.position.y = 6;
    player.grounded = false;
    player.velocity.y = -1;
    AbilityInput glide;
    glide.glideHeld = true;

    auto step = ability_before_movement(state, rules, 1, glide, {}, player, false, false, {},
                                       2.0, 5.4);
    CHECK(state.gliding);
    CHECK(state.glideForce);
    CHECK(step.gravityScale == doctest::Approx(rules.jett.glide.gravityScale));
    CHECK(step.runSpeedMultiplier == doctest::Approx(1));
    CHECK(step.glide.gliding);
    REQUIRE(step.glide.active);
    CHECK(step.glide.baseSpeed == doctest::Approx(rules.jett.glide.baseSpeed));
    CHECK(step.glide.maxSpeedRatio == doctest::Approx(rules.jett.glide.maxSpeedRatio));
    CHECK(step.glide.maxDownwardSpeed
          == doctest::Approx(rules.jett.glide.maxDownwardSpeed));
    CHECK(step.glide.maxAcceleration
          == doctest::Approx(rules.jett.glide.maxAcceleration));
    CHECK(step.glide.response == doctest::Approx(rules.jett.glide.response));

    state = jett_state();
    step = ability_before_movement(state, rules, 1, glide, {}, player, false, false, {},
                                   rules.jett.glide.minimumFloorDistance - 0.1, 5.4);
    CHECK(state.gliding);
    CHECK_FALSE(state.glideForce);
    CHECK(step.gravityScale == doctest::Approx(rules.jett.glide.gravityScale));
    CHECK(step.glide.gliding);
    CHECK_FALSE(step.glide.active);
}

// jett-glide-force-v2 (rules 4): ForceModule_Wushu_Glide GetDesiredVelocity is the unit input
// direction x BaseGlideSpeed (jett-glide.mjs:12-15 @91eb5be) and GetAppliedForce is
// ClampVectorSize((desired - Velocity) * 30, 0, 5.5) (jett-glide.mjs:18-20). The force therefore
// brakes speed above the cap min(baseSpeed 5.2, 0.8 x runSpeed) at maxAcceleration 5.5 m/s2.
TEST_CASE("Jett glide force pulls horizontal speed to the Blueprint cap")
{
    const auto rules = loaded_rules();
    const MovementRules move = MovementRules::load(
        std::filesystem::path(AV_TEST_SOURCE_ROOT) / "data/rulesets/upstream.json");
    const glm::vec3 a{-10, 0, -10};
    const glm::vec3 b{-10, 0, 10};
    const glm::vec3 c{10, 0, 10};
    const glm::vec3 d{10, 0, -10};
    const std::array<Triangle, 2> floor{{{a, b, c}, {a, c, d}}};
    const CollisionWorld world(floor);
    MovementModifiers mods{move.weapon_run_speed("vandal")};
    mods.gravityScale = rules.jett.glide.gravityScale;
    mods.glide.gliding = true;
    mods.glide.active = true;
    mods.glide.keepMomentum = rules.jett.glide.keepMomentum;
    mods.glide.baseSpeed = rules.jett.glide.baseSpeed;
    mods.glide.maxSpeedRatio = rules.jett.glide.maxSpeedRatio;
    mods.glide.maxDownwardSpeed = rules.jett.glide.maxDownwardSpeed;
    mods.glide.maxAcceleration = rules.jett.glide.maxAcceleration;
    mods.glide.response = rules.jett.glide.response;
    REQUIRE_FALSE(rules.jett.glide.keepMomentum);

    // A glide that starts at 5.89 m/s (Updraft air strafe) slows to 0.8 x Vandal run speed = 4.32 m/s.
    PlayerState player;
    player.position = {0, 50, 0};
    player.grounded = false;
    player.velocity = {0, -1, -5.89};
    MovementInput input;
    input.forward = 1;
    move.step(player, input, world, mods);
    // One tick of force moves the speed by at most maxAcceleration 5.5 m/s2.
    CHECK(std::hypot(player.velocity.x, player.velocity.z)
          == doctest::Approx(5.89 - rules.jett.glide.maxAcceleration * tick_seconds).epsilon(1e-4));
    for (int tick = 0; tick < 128; ++tick) move.step(player, input, world, mods);
    CHECK_FALSE(player.grounded);
    CHECK(std::hypot(player.velocity.x, player.velocity.z) == doctest::Approx(4.32).epsilon(0.001));
    // The fall settles a little below the -2.1 m/s clamp while the glide force balances gravity.
    CHECK(player.velocity.y >= rules.jett.glide.maxDownwardSpeed - 0.05);

    // From rest the force speeds up to the capped glide speed: 0.8 x Vandal run speed = 4.32 m/s.
    player.position = {0, 50, 0};
    player.velocity = {0, -1, 0};
    for (int tick = 0; tick < 160; ++tick) move.step(player, input, world, mods);
    const double capped = std::min(rules.jett.glide.baseSpeed, 0.8 * move.weapon_run_speed("vandal"));
    CHECK(capped == doctest::Approx(4.32));
    CHECK(std::hypot(player.velocity.x, player.velocity.z) == doctest::Approx(capped).epsilon(0.001));

    // Half input asks for the same unit direction and speed as full input (jett-glide.mjs:14).
    player.position = {0, 50, 0};
    player.velocity = {0, -1, 0};
    input.forward = 0.5;
    for (int tick = 0; tick < 160; ++tick) move.step(player, input, world, mods);
    CHECK(std::hypot(player.velocity.x, player.velocity.z) == doctest::Approx(capped).epsilon(0.001));

    // With no direction held, the force brakes the horizontal glide to a stop.
    input.forward = 0;
    for (int tick = 0; tick < 128; ++tick) move.step(player, input, world, mods);
    CHECK(std::hypot(player.velocity.x, player.velocity.z) < 0.01);

    // With the unarmed 6.75 m/s run speed the cap is BaseGlideSpeed 5.2 m/s, not 0.8 x 6.75 = 5.4.
    mods.weaponRunSpeed = move.weapon_run_speed("melee");
    player.position = {0, 50, 0};
    player.velocity = {0, -1, -6.75};
    input.forward = 1;
    for (int tick = 0; tick < 128; ++tick) move.step(player, input, world, mods);
    CHECK(std::hypot(player.velocity.x, player.velocity.z)
          == doctest::Approx(rules.jett.glide.baseSpeed).epsilon(0.001));

    // replay-rules-v1: rules 3 recordings keep the jett-glide-momentum-v1 model.
    const auto v3 = AbilityRules::load(
        av::read_json(std::filesystem::path(AV_TEST_SOURCE_ROOT) / "data/rulesets/upstream.json"), 3);
    REQUIRE(v3.jett.glide.keepMomentum);
    mods.weaponRunSpeed = move.weapon_run_speed("vandal");
    mods.glide.keepMomentum = true;
    player.position = {0, 50, 0};
    player.velocity = {0, -1, -5.89};
    input.forward = 1;
    for (int tick = 0; tick < 128; ++tick) move.step(player, input, world, mods);
    CHECK(std::hypot(player.velocity.x, player.velocity.z) == doctest::Approx(5.89).epsilon(0.001));
}

// jett-ult-v2 (rules 3): real Blade Storm knives. Five per cast, a single throw spends one, the
// last knife stays 0.167 s then the rifle returns, X with no knives left is a fresh cast (0.5 s
// draw after the first 1.02 s draw), and switching guns keeps the knives left in the cast.
TEST_CASE("Jett Blade Storm knives run out and come back with X")
{
    DrillFile file;
    file.doc.rules.duration = 10;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.fireMode = "hold";
    file.doc.rules.scoring = "clicking";
    file.doc.rules.playerMovable = true;
    file.doc.rules.limitedAmmo = true;
    SceneBlock floor;
    floor.id = "floor";
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.color = "#888888";
    floor.collidable = true;
    floor.bulletCollidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};

    const auto rules = loaded_rules();
    REQUIRE(rules.jett.bladestormFinite);
    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::jett});
    const auto step_until = [&](std::int64_t target) {
        while (static_cast<std::int64_t>(round.tick()) < target) round.step(DrillInput{});
    };
    DrillInput x;
    x.ultimate = true;
    DrillInput fire;
    fire.fire = true;

    // First draw: 1.02 s windup (the gun clock runs one tick ahead of the round tick), so the
    // first throw is on round tick 131.
    round.step(x);
    REQUIRE(round.weapon().id == "bladestorm");
    CHECK(round.ability_state().blades == 5);
    step_until(129); // Leaves tick 129; the next two steps are round ticks 130 and 131.
    round.step(fire);
    CHECK(round.ability_state().blades == 5);
    round.step(fire);
    CHECK(round.ability_state().blades == 4);
    CHECK(round.weapon_state().magazine == 4);
    // Cadence is 21 ticks; four more throws spend the cast.
    for (const std::int64_t at : {152, 173, 194, 215}) {
        step_until(at - 1);
        round.step(fire);
    }
    CHECK(round.ability_state().blades == 0);
    CHECK(round.ability_state().bladestormActive);
    // X with the knives in hand does nothing.
    round.step(x);
    CHECK(round.weapon().id == "bladestorm");
    // The spent knives stay 0.167 s (22 ticks): the rifle returns on round tick 237.
    step_until(236);
    round.step(DrillInput{});
    REQUIRE(round.weapon().id == "vandal");
    CHECK_FALSE(round.ability_state().bladestormActive);
    bool emptied = false;
    for (const auto& event : round.ability_events()) {
        emptied |= event.type == AbilityEventType::end && event.slot == AbilitySlot::x
                   && event.reason == "empty";
    }
    CHECK(emptied);
    // X with no knives left is a fresh cast of five, drawn in 0.5 s (64 ticks).
    step_until(369);
    round.step(x); // round tick 370
    REQUIRE(round.weapon().id == "bladestorm");
    CHECK(round.ability_state().blades == 5);
    step_until(432);
    round.step(fire); // round tick 433, the first tick after the 0.5 s draw
    CHECK(round.ability_state().blades == 4);
    // Switching guns keeps the knives left; X draws them again in 0.5 s.
    DrillInput slot;
    slot.weaponSelect = true;
    round.step(slot); // round tick 434
    REQUIRE(round.weapon().id == "vandal");
    CHECK(round.ability_state().blades == 4);
    step_until(439);
    round.step(x); // round tick 440
    REQUIRE(round.weapon().id == "bladestorm");
    CHECK(round.ability_state().blades == 4);
    step_until(502);
    round.step(fire); // round tick 503
    CHECK(round.ability_state().blades == 3);
}

namespace {

// Flat 40 m floor, player at the origin facing -Z, optional 100 HP sphere target 8 m ahead
// that respawns at once after a kill.
DrillFile jett_bladestorm_drill(bool target)
{
    DrillFile file;
    file.doc.rules.duration = 10;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.fireMode = "hold";
    file.doc.rules.scoring = "clicking";
    file.doc.rules.playerMovable = true;
    file.doc.rules.limitedAmmo = true;
    SceneBlock floor;
    floor.id = "floor";
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.color = "#888888";
    floor.collidable = true;
    floor.bulletCollidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};
    if (target) {
        SceneActor actor;
        actor.id = "target";
        actor.body.shape = BodyShape::sphere;
        actor.body.headSize = 1;
        actor.health = 100;
        file.doc.actors.push_back(actor);
        SceneSpawner spawner;
        spawner.id = "target-spawn";
        spawner.actorTemplateId = actor.id;
        spawner.kind = SpawnerKind::fixed;
        spawner.maxAlive = 1;
        spawner.position = {0, 1.75, -8};
        spawner.spawnDelay = {0, 0};
        file.doc.spawners.push_back(spawner);
    }
    return file;
}

}

// jett-updraft-fire-v1 (rules 4): Updraft does not block weapons. Jett can fire in the air
// during Updraft (thespike.gg Jett guide: you can shoot during Updraft; playvalorant.com wiki
// Blade Storm, 31 May 2026: knives are accurate at all times, even in the air). Rules 3 and
// older keep the open-aim blockFire ticks during the Updraft force window.
TEST_CASE("Jett Updraft does not block firing under rules 4")
{
    const auto source = av::read_json(
        std::filesystem::path(AV_TEST_SOURCE_ROOT) / "data/rulesets/upstream.json");
    const auto rules = loaded_rules();
    const auto v3 = AbilityRules::load(source, 3);
    for (const auto* set : {&rules, &v3}) {
        auto state = jett_state();
        PlayerState player;
        player.grounded = true;
        AbilityInput press;
        press.qPressed = true;
        (void)ability_before_movement(state, *set, 1, press, {}, player, true, false, {},
                                      1e9, 5.4);
        // Tick 20 is 19 / 128 = 0.148 s after the press: inside the 0.1-0.35 s force window.
        const auto step = ability_before_movement(state, *set, 20, {}, {}, player, false, false,
                                                 {}, 1e9, 5.4);
        CHECK(state.updraftAt == 1);
        CHECK_FALSE(player.grounded);
        CHECK(step.blockFire == (set == &v3));
        CHECK(ability_view(state, *set, 20).updraftActive);
        CHECK(ability_view(state, *set, 20).fireBlocked == (set == &v3));
    }
}

// jett-ult-v2 / jett-ult-v3 (rules 3 and 4): the real Blade Storm refill rule (Riot patch 3.06,
// 21 Sep 2021: alt-fire kills no longer recharge kunai; playvalorant.com wiki Blade Storm,
// 31 May 2026): a single-fire kill refills all five knives, a burst kill never refills and a
// burst miss never refills. A spent cast returns the gun after the commit (0.45 s burst /
// 0.167 s single) and X draws a fresh cast of five with the 0.5 s Equip Normal lock and a new
// equip (swap) event.
TEST_CASE("Jett Blade Storm refill rule and the re-equip lock after a spent cast")
{
    const auto rules = loaded_rules();
    REQUIRE(rules.jett.bladestormFinite);
    REQUIRE(rules.jett.bladestormCommitBeforeEquip);
    auto file = jett_bladestorm_drill(true);
    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::jett});
    const auto step_until = [&](std::int64_t target) {
        while (static_cast<std::int64_t>(round.tick()) < target) round.step(DrillInput{});
    };
    const auto count_events = [&](AbilityEventType type, std::string_view reason) {
        int total = 0;
        for (const auto& event : round.ability_events()) {
            if (event.type == type && event.slot == AbilitySlot::x && event.reason == reason) ++total;
        }
        return total;
    };
    DrillInput x;
    x.ultimate = true;
    DrillInput fire;
    fire.fire = true;
    DrillInput away; // right-click facing +Z, away from the target: all five knives miss.
    away.alternate = true;
    away.fire = true;
    away.movement.view = {std::numbers::pi, 0};
    DrillInput burst; // right-click at the target.
    burst.alternate = true;
    burst.fire = true;

    // First draw: 1.02 s (FirstEquipDelayState); first throw on round tick 131.
    round.step(x);
    REQUIRE(round.weapon().id == "bladestorm");
    CHECK(round.ability_state().blades == 5);
    CHECK(count_events(AbilityEventType::swap, "equip") == 1);
    CHECK(round.ability_state().bladestormEquipped);
    const std::uint32_t first_equip = round.equip_count();

    // Left-click kill: all five knives are back and a refill event is emitted.
    step_until(139);
    round.step(fire); // round tick 140
    CHECK(round.result().kills == 1);
    CHECK(round.ability_state().blades == 5);
    CHECK(round.weapon_state().magazine == 5);
    CHECK(count_events(AbilityEventType::refill, "kill") == 1);

    // Right-click miss: five knives thrown, none hit, no refill, the cast is spent.
    step_until(199);
    round.step(away); // round tick 200
    REQUIRE(round.pellets().size() == 5);
    CHECK(round.result().kills == 1);
    CHECK(round.ability_state().blades == 0);
    CHECK(round.weapon_state().magazine == 0);
    CHECK(round.ability_state().bladestormActive);
    CHECK(count_events(AbilityEventType::refill, "kill") == 0);
    CHECK(round.ability_state().bladestormEmptyAt == 200);

    // X during the 0.45 s Burst Commit does nothing: the knives are still in hand.
    step_until(249);
    round.step(x); // round tick 250
    CHECK(round.weapon().id == "bladestorm");
    CHECK(round.ability_state().blades == 0);
    CHECK(count_events(AbilityEventType::swap, "equip") == 0);

    // Burst Commit State 0.45 s = 58 ticks: the rifle returns on tick 258. An X on that same
    // tick re-equips in the same tick (jett-ult-v3, rules 4): end event, then the equip swap.
    step_until(257);
    round.step(x); // round tick 258
    REQUIRE(round.weapon().id == "bladestorm");
    CHECK(round.ability_state().bladestormActive);
    CHECK(round.ability_state().blades == 5);
    CHECK(count_events(AbilityEventType::end, "empty") == 1);
    CHECK(count_events(AbilityEventType::swap, "equip") == 1);
    CHECK(round.equip_count() == first_equip + 2); // rifle draw, then knife draw: clip restarts

    // Equip Normal Delay State 0.5 s = 64 ticks locks fire: round tick 258 + 63 = 321 is the
    // first throw of the redrawn cast. Ticks 300 and 320 throw nothing and spend no knife.
    step_until(299);
    round.step(burst); // round tick 300
    CHECK(round.pellets().empty());
    CHECK(round.ability_state().blades == 5);
    step_until(319);
    round.step(burst); // round tick 320
    CHECK(round.pellets().empty());
    CHECK(round.ability_state().blades == 5);
    step_until(320);
    round.step(burst); // round tick 321
    REQUIRE(round.pellets().size() == 5);
    CHECK(round.ability_state().blades == 0);
    CHECK(round.result().kills == 2); // the burst killed the respawned target
    CHECK(count_events(AbilityEventType::refill, "kill") == 0); // a burst kill never refills

    // The burst is spent again: 0.45 s later (tick 379) the rifle is back and the cast keeps 0.
    step_until(378);
    round.step(DrillInput{}); // round tick 379
    REQUIRE(round.weapon().id == "vandal");
    CHECK_FALSE(round.ability_state().bladestormActive);
    CHECK(round.ability_state().blades == 0);

    // A new X after the commit draws a fresh cast of five with the 0.5 s lock and an equip event.
    round.step(x); // round tick 380
    REQUIRE(round.weapon().id == "bladestorm");
    CHECK(round.ability_state().blades == 5);
    CHECK(count_events(AbilityEventType::swap, "equip") == 1);
}

// Riot Blade Storm profile (app/site/next/js/CnrSARj_.js iE @f74986c: burst spread 6, single
// spread 0, power .5, pellets = remaining knives; upstream-weapons.json altFire.spreadDegrees 6;
// playvalorant.com wiki Blade Storm, 31 May 2026: single fire is 100% accurate at all times,
// even running or in the air; burst fire can be inaccurate and never recharges). No stance,
// speed, fall, glide or Updraft adds an error. The Tailwind dash blocks the throw.
TEST_CASE("Jett Blade Storm accuracy matches the real game in every state")
{
    const auto rules = loaded_rules();
    REQUIRE(rules.jett.bladestormFinite);
    REQUIRE_FALSE(rules.jett.updraft.blockFire);
    constexpr double toDegrees = 180 / std::numbers::pi;
    const auto angle = [&](Vec3 dir) {
        return std::acos(std::clamp(static_cast<double>(dir.z * -1.0), -1.0, 1.0)) * toDegrees;
    };
    enum class State { standing, moving, walking, crouch, jumping, falling, gliding, updraft };
    struct Case { State state; const char* name; };
    const Case cases[] = {
        {State::standing, "standing"}, {State::moving, "moving"}, {State::walking, "walking"},
        {State::crouch, "crouching"}, {State::jumping, "jumping"}, {State::falling, "falling"},
        {State::gliding, "gliding"}, {State::updraft, "during Updraft"},
    };
    for (const auto& item : cases) {
        for (const bool burst : {false, true}) {
            INFO(item.name << (burst ? " burst" : " single"));
            auto file = jett_bladestorm_drill(false);
            test::DrillResources resources;
            test::DrillWorld world = test::drill_world(
                file.doc, resources.movement.capsule().walkableNormal);
            DrillRound round(file, test::rules, resources.bodies, resources.movement,
                             resources.weapons, world.collision, world.projectiles,
                             {.agent = AgentId::jett});
            DrillInput start;
            start.ultimate = true;
            round.step(start); // tick 1: first draw 1.02 s
            for (int tick = 2; tick <= 160; ++tick) {
                DrillInput in;
                switch (item.state) {
                case State::moving: in.movement.forward = 1; break;
                case State::walking: in.movement.forward = 1; in.movement.walk = true; break;
                case State::crouch: in.movement.crouch = true; break;
                case State::jumping: in.movement.forward = 1; in.movement.jump = tick == 150; break;
                case State::falling: in.movement.forward = 1; in.movement.jump = tick == 100; break;
                case State::gliding:
                    in.movement.forward = 1;
                    in.movement.jump = tick == 100;
                    in.glide = tick >= 110;
                    break;
                case State::updraft: in.movement.forward = 1; in.ability2 = tick == 140; break;
                default: break;
                }
                if (tick == 160) {
                    const auto& player = round.player();
                    const double speed = std::hypot(player.velocity.x, player.velocity.z);
                    if (item.state == State::moving) {
                        CHECK(player.grounded);
                        CHECK(speed == doctest::Approx(6.5).epsilon(0.01));
                    } else if (item.state == State::walking) {
                        CHECK(player.grounded);
                        CHECK(speed == doctest::Approx(6.5 * 0.6).epsilon(0.01));
                    } else if (item.state == State::crouch) {
                        CHECK(player.grounded);
                        CHECK(player.crouchAmount == doctest::Approx(1));
                    } else if (item.state == State::jumping) {
                        CHECK_FALSE(player.grounded);
                        CHECK(player.velocity.y > 1);
                    } else if (item.state == State::falling) {
                        CHECK_FALSE(player.grounded);
                        CHECK(player.velocity.y < -1);
                        CHECK_FALSE(round.abilities().gliding);
                    } else if (item.state == State::gliding) {
                        CHECK_FALSE(player.grounded);
                        CHECK(round.abilities().gliding);
                        CHECK(round.ability_state().glideForce);
                    } else if (item.state == State::updraft) {
                        CHECK_FALSE(player.grounded);
                        CHECK(round.abilities().updraftActive);
                        CHECK(player.velocity.y > 0);
                    } else {
                        CHECK(player.grounded);
                    }
                    in.alternate = burst;
                    in.fire = true;
                }
                round.step(in);
                if (tick == 160) {
                    const auto pellets = round.pellets();
                    REQUIRE(pellets.size() == (burst ? 5u : 1u));
                    CHECK(round.ability_state().blades == (burst ? 0 : 4));
                    if (burst) {
                        double maxAngle = 0;
                        for (const auto& pellet : pellets) {
                            maxAngle = std::max(maxAngle, angle(pellet.direction));
                        }
                        CHECK(maxAngle <= 6.0 + 1e-6);
                        CHECK(maxAngle > 0.05); // the seeded fan really spreads
                        CHECK(pellets[1].direction != pellets[0].direction);
                    } else {
                        CHECK(angle(pellets[0].direction) == doctest::Approx(0.0).epsilon(1e-9));
                    }
                }
            }
        }
    }

    // Tailwind: no throw during the dash push (Riot 5.0/5.03 notes: no weapons during Tailwind);
    // right-click works again on the first tick after the 0.45 s dash state ends.
    auto file = jett_bladestorm_drill(false);
    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::jett});
    DrillInput setup;
    setup.ultimate = true;
    setup.ability3 = true; // tick 1: Blade Storm draw and Tailwind prime
    round.step(setup);
    const auto step_until = [&](std::int64_t target) {
        while (static_cast<std::int64_t>(round.tick()) < target) round.step(DrillInput{});
    };
    step_until(149);
    DrillInput dash;
    dash.ability3 = true;
    round.step(dash); // round tick 150: the dash push starts
    CHECK(round.abilities().tailwindDashing);
    DrillInput burst;
    burst.alternate = true;
    burst.fire = true;
    burst.movement.forward = 1;
    round.step(burst); // round tick 151
    CHECK(round.abilities().tailwindDashing);
    CHECK(round.pellets().empty());
    CHECK(round.ability_state().blades == 5);
    step_until(205);
    round.step(burst); // round tick 206: last dash-state tick before the end
    CHECK(round.abilities().tailwindDashing);
    CHECK(round.pellets().empty());
    CHECK(round.ability_state().blades == 5);
    round.step(burst); // round tick 207: the push ticks once more, then the state clears
    CHECK_FALSE(round.abilities().tailwindDashing);
    CHECK(round.pellets().empty());
    CHECK(round.ability_state().blades == 5);
    round.step(burst); // round tick 208: right-click fires the remaining five knives
    REQUIRE(round.pellets().size() == 5);
    double maxAngle = 0;
    for (const auto& pellet : round.pellets()) {
        maxAngle = std::max(maxAngle, angle(pellet.direction));
    }
    CHECK(maxAngle <= 6.0 + 1e-6);
    CHECK(maxAngle > 0.05);
    CHECK(round.ability_state().blades == 0);
}

TEST_CASE("Neon High Gear waits for the equip delay then overrides the run speed")
{
    const auto rules = loaded_rules();
    AbilityState state;
    state.agent = AgentId::neon;
    state.enabled = true;
    PlayerState player;
    player.grounded = true;
    player.velocity = {4, 0, 0};

    AbilityInput press;
    press.ePressed = true;
    auto step = ability_before_movement(state, rules, 1, press, {}, player, true, false, {}, 1e9,
                                        5.4);
    CHECK(state.highGear);
    CHECK(step.runSpeedOverride == doctest::Approx(-1));
    CHECK(step.blockFire);

    const double expected = rules.neon.unarmedRunSpeed * rules.neon.sprintSpeed;
    CHECK(expected == doctest::Approx(9.1125));
    step = ability_before_movement(state, rules, 77, {}, {}, player, true, false, {}, 1e9, 5.4);
    CHECK(step.runSpeedOverride == doctest::Approx(-1));
    step = ability_before_movement(state, rules, 78, {}, {}, player, true, false, {}, 1e9, 5.4);
    CHECK(step.runSpeedOverride == doctest::Approx(expected));
}

TEST_CASE("Neon slide needs sprint, ground contact and the minimum speed")
{
    const auto rules = loaded_rules();
    AbilityState state;
    state.agent = AgentId::neon;
    state.enabled = true;
    PlayerState player;
    player.grounded = true;
    player.velocity = {2.9, 0, 0};
    AbilityInput press;
    press.ePressed = true;
    (void)ability_before_movement(state, rules, 1, press, {}, player, true, false, {}, 1e9, 5.4);
    for (std::int64_t tick = 2; tick <= 78; ++tick) {
        (void)ability_before_movement(state, rules, tick, {}, {}, player, true, false, {}, 1e9,
                                      5.4);
    }
    AbilityInput slide;
    slide.alternatePressed = true;
    auto step = ability_before_movement(state, rules, 79, slide, {}, player, true, false, {}, 1e9,
                                        5.4);
    CHECK_FALSE(state.slideAt >= 0);
    CHECK_FALSE(step.forceSlide);

    player.velocity = {3, 0, 0};
    step = ability_before_movement(state, rules, 80, slide, {}, player, true, false, {}, 1e9, 5.4);
    REQUIRE(state.slideAt == 80);
    CHECK(step.forceSlide);
    CHECK(step.forceCrouch);
    CHECK(step.blockJump);
    CHECK(std::hypot(player.velocity.x, player.velocity.z) == doctest::Approx(12));
}

TEST_CASE("Neon firing puts High Gear away and blocks firing during the holster")
{
    const auto rules = loaded_rules();
    AbilityState state;
    state.agent = AgentId::neon;
    state.enabled = true;
    PlayerState player;
    player.grounded = true;
    AbilityInput press;
    press.ePressed = true;
    (void)ability_before_movement(state, rules, 1, press, {}, player, true, false, {}, 1e9, 5.4);
    for (std::int64_t tick = 2; tick <= 78; ++tick) {
        (void)ability_before_movement(state, rules, tick, {}, {}, player, true, false, {}, 1e9,
                                      5.4);
    }
    CHECK(state.highGear);
    AbilityInput fire;
    fire.fireHeld = true;
    auto step = ability_before_movement(state, rules, 79, fire, {}, player, true, false, {}, 1e9,
                                        5.4);
    CHECK_FALSE(state.highGear);
    CHECK(step.blockFire);
    CHECK(state.highGearOff == 79 + 26);
    step = ability_before_movement(state, rules, 105, {}, {}, player, true, false, {}, 1e9, 5.4);
    CHECK(state.highGearOff == -1);
    CHECK_FALSE(step.blockFire);
}

TEST_CASE("Chamber ability keys request the temporary weapons")
{
    const auto rules = loaded_rules();
    AbilityState state;
    state.agent = AgentId::chamber;
    state.enabled = true;
    PlayerState player;
    player.grounded = true;
    AbilityInput press;
    press.qPressed = true;
    auto step = ability_before_movement(state, rules, 1, press, {}, player, true, false, {}, 1e9,
                                        5.4);
    CHECK(step.weapon == AbilityWeaponRequest::chamberHeadhunter);
    press = {};
    press.xPressed = true;
    step = ability_before_movement(state, rules, 2, press, {}, player, true, false, {}, 1e9, 5.4);
    CHECK(step.weapon == AbilityWeaponRequest::chamberTourdeForce);
}

TEST_CASE("Disabled ability state is a no-op")
{
    const auto rules = loaded_rules();
    AbilityState state;
    state.agent = AgentId::jett;
    state.enabled = false;
    PlayerState player;
    player.grounded = true;
    player.velocity = {1, 0, 0};
    AbilityInput press;
    press.ePressed = true;
    press.qPressed = true;
    press.xPressed = true;
    auto step = ability_before_movement(state, rules, 1, press, {}, player, true, false, {}, 1e9,
                                        5.4);
    CHECK(step.events.empty());
    CHECK(step.weapon == AbilityWeaponRequest::none);
    CHECK(state.tailwindPhase == 0);
    CHECK(state.updraftAt == -1);
    CHECK(player.velocity.x == doctest::Approx(1));
}

TEST_CASE("A weapon key cancel keeps its ability end event for the next tick")
{
    DrillFile file;
    file.doc.rules.duration = 2;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.fireMode = "hold";
    file.doc.rules.scoring = "clicking";
    file.doc.rules.playerMovable = true;
    SceneBlock floor;
    floor.id = "floor";
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.color = "#888888";
    floor.collidable = true;
    floor.bulletCollidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::chamber});
    DrillInput equip;
    equip.ability2 = true;
    round.step(equip);
    CHECK(round.weapon().id == "headhunter");

    round.cancel_ability_weapon();
    DrillInput next;
    round.step(next);
    bool ended = false;
    for (const auto& event : round.ability_events()) {
        if (event.type == AbilityEventType::end && event.slot == AbilitySlot::q
            && event.reason == "weapon") {
            ended = true;
        }
    }
    CHECK(ended);
}

TEST_CASE("Agent kits follow upstream melee gating")
{
    const test::DrillResources resources;
    const auto enabled = [&](std::string weapon, bool movable, AgentId agent, bool optIn) {
        DrillFile file;
        file.doc.rules.duration = 1;
        file.doc.rules.weapon = std::move(weapon);
        file.doc.rules.fireMode = "hold";
        file.doc.rules.scoring = "clicking";
        file.doc.rules.playerMovable = movable;
        if (optIn) {
            file.doc.rules.extras[std::string(agent_name(agent))] = nlohmann::json::object();
        }
        const auto world = test::drill_world(
            file.doc, resources.movement.capsule().walkableNormal);
        const DrillRound round(file, test::rules, resources.bodies, resources.movement,
                               resources.weapons, world.collision, world.projectiles,
                               {.agent = agent});
        return round.ability_state().enabled;
    };

    // A movable melee round does not enable Jett or Neon unless the scene opts in.
    CHECK_FALSE(enabled("melee", true, AgentId::jett, false));
    CHECK(enabled("melee", true, AgentId::jett, true));
    CHECK_FALSE(enabled("melee", true, AgentId::neon, false));
    CHECK(enabled("melee", true, AgentId::neon, true));
    CHECK_FALSE(enabled("melee", true, AgentId::chamber, false));
    CHECK_FALSE(enabled("melee", true, AgentId::chamber, true));

    // Jett and Neon stay off in static drills unless the scene opts in.
    CHECK_FALSE(enabled("vandal", false, AgentId::jett, false));
    CHECK(enabled("vandal", false, AgentId::jett, true));
    CHECK(enabled("vandal", true, AgentId::jett, false));

    // Chamber only needs a non-melee weapon, movable round or not.
    CHECK(enabled("vandal", false, AgentId::chamber, false));
}

TEST_CASE("A fall respawn clears the movement jump and land state")
{
    const test::DrillResources resources;
    const auto suffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto path = std::filesystem::path(AV_TEST_SCRATCH)
        / ("ability-respawn-" + std::to_string(suffix) + ".json");

    const auto box = [](double x0, double y0, double z0, double x1, double y1, double z1) {
        const std::array<std::array<double, 3>, 8> vertices{{
            {x0, y0, z0}, {x1, y0, z0}, {x1, y1, z0}, {x0, y1, z0},
            {x0, y0, z1}, {x1, y0, z1}, {x1, y1, z1}, {x0, y1, z1}}};
        const std::array<int, 36> indices{
            0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 4, 7, 0, 7, 3,
            1, 2, 6, 1, 6, 5, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2};
        nlohmann::json prim;
        prim["pos"] = nlohmann::json::array();
        for (const auto& vertex : vertices) {
            for (double value : vertex) {
                prim["pos"].push_back(value);
            }
        }
        prim["idx"] = indices;
        prim["tris"] = 12;
        return prim;
    };

    nlohmann::json map;
    map["space"] = "studio-m";
    map["prims"] = nlohmann::json::array(
        {box(0, -1, -2, 2, 3, 2), box(-20, -1, -20, 20, 0, 20)});
    const nlohmann::json identity = nlohmann::json::array(
        {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0});
    map["sets"]["kill"] = {{"prim", nlohmann::json::array({0})}, {"m", identity},
                           {"count", 1}, {"tris", 12}};
    map["sets"]["pawn"] = {{"prim", nlohmann::json::array({1})}, {"m", identity},
                           {"count", 1}, {"tris", 12}};
    map["walkSets"] = nlohmann::json::array({"pawn"});
    map["killSets"] = nlohmann::json::array({"kill"});
    {
        std::ofstream out(path);
        out << map.dump();
    }
    const CollisionWorld collision = CollisionWorld::load(path);
    const ProjectileWorld projectiles;

    DrillFile file;
    file.doc.rules.duration = 6;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.fireMode = "hold";
    file.doc.rules.scoring = "clicking";
    file.doc.rules.playerMovable = true;
    file.doc.playerSpawn.position = {10, 0, 0};
    file.doc.playerSpawn.yaw = std::numbers::pi / 2;
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, collision, projectiles);

    bool crossed = false;
    bool respawned = false;
    while (!respawned && round.tick() < 600) {
        DrillInput input;
        input.movement.forward = 1;
        input.movement.view = {std::numbers::pi / 2, 0};
        input.movement.jump = round.tick() == 0;
        round.step(input);
        const double x = round.player().position.x;
        crossed = crossed || x < 5;
        respawned = crossed && x > 9.5;
    }
    std::filesystem::remove(path);

    REQUIRE(respawned);
    CHECK(round.player().position.x == doctest::Approx(10));
    CHECK_FALSE(round.player().grounded);
    CHECK(round.player().stationaryTicks == 0);
    CHECK(round.player().jumpStartY == doctest::Approx(0));
    CHECK(round.player().jumpHighY == doctest::Approx(0));
    CHECK(round.player().landSlowElapsed == doctest::Approx(0));
    CHECK(round.player().landSlowIntensity == doctest::Approx(0));
}

TEST_CASE("Duel bot ability buttons expose press edges")
{
    const auto previous = abilityButtonQ;
    const auto now = abilityButtonQ | abilityButtonE | static_cast<std::uint32_t>(MoveButton::jump);
    const auto input = ability_input_from_buttons(now, previous);
    CHECK_FALSE(input.qPressed);
    CHECK(input.ePressed);
    CHECK(input.glideHeld);
    CHECK_FALSE(input.xPressed);
}

TEST_CASE("Reyna Devour, Dismiss, overheal and fire gate match reyna-kit.mjs")
{
    const auto rules = loaded_rules();
    CHECK(agent_from_string("reyna") == AgentId::reyna);
    CHECK(agent_name(AgentId::reyna) == "reyna");

    AbilityState state;
    state.agent = AgentId::reyna;
    state.enabled = true;
    state.reCharges = rules.reyna.devourCharges;
    double hp = 60.0;
    std::vector<AbilityEvent> events;

    // Kill spawns a soul orb 1 m above the bot for 3 s (384 ticks).
    reyna_on_kill(state, rules, 7, {0, 0, -10}, 1, events);
    REQUIRE(state.reOrbs.size() == 1);
    CHECK(state.reOrbs[0].position.y == doctest::Approx(1.0));
    CHECK(state.reOrbs[0].untilTick == 385);

    // Devour consumes charge & orb, heals over 3 s up to 150 HP (50 overheal).
    events.clear();
    step_reyna(state, rules, 2, true, false, {0, 1.6, 0}, nullptr, hp, events);
    CHECK(state.reCharges == 1);
    CHECK(state.reOrbs.empty());
    CHECK(state.reHealActive);
    for (std::int64_t t = 3; t <= 386; ++t) {
        step_reyna(state, rules, t, false, false, {0, 1.6, 0}, nullptr, hp, events);
    }
    CHECK_FALSE(state.reHealActive);
    CHECK(hp == doctest::Approx(150.0));
    CHECK(state.reOverheal == doctest::Approx(50.0));

    // Dismiss on second orb: speed 2.0, accel 2.25, protected, early release after 0.5 s (64 ticks).
    reyna_on_kill(state, rules, 8, {0, 0, -12}, 390, events);
    step_reyna(state, rules, 391, false, true, {0, 1.6, 0}, nullptr, hp, events);
    CHECK(reyna_protected(state, 391));
    CHECK(reyna_hands_busy(state, 391));
    const auto mod0 = reyna_movement(state, rules, 391);
    CHECK(mod0.speed == doctest::Approx(2.0));
    CHECK(mod0.acceleration == doctest::Approx(2.25));

    // Early release at 391 + 64 = 455: enters 0.6 s recovery (77 ticks -> 532), then reequip + 0.20041 s (26 ticks).
    step_reyna(state, rules, 455, false, true, {0, 1.6, 0}, nullptr, hp, events);
    CHECK_FALSE(reyna_protected(state, 455));
    CHECK(reyna_hands_busy(state, 455));
    for (std::int64_t t = 456; t <= 531; ++t) {
        step_reyna(state, rules, t, false, false, {0, 1.6, 0}, nullptr, hp, events);
        CHECK(reyna_fire_blocked(state, rules, t));
    }
    step_reyna(state, rules, 532, false, false, {0, 1.6, 0}, nullptr, hp, events);
    CHECK_FALSE(reyna_hands_busy(state, 532));
    CHECK(state.reEquipFastAt == 532);
    CHECK(reyna_fire_blocked(state, rules, 557));
    CHECK_FALSE(reyna_fire_blocked(state, rules, 558));
}

TEST_CASE("Iso Double Tap focus, shield absorb, orb spawn and pop match iso-kit.mjs")
{
    const auto rules = loaded_rules();
    CHECK(agent_from_string("iso") == AgentId::iso);
    CHECK(agent_name(AgentId::iso) == "iso");

    AbilityState state;
    state.agent = AgentId::iso;
    state.enabled = true;
    state.isoCharges = rules.iso.charges;
    std::vector<AbilityEvent> events;

    // Press E: consumes charge, 1 s cast busy (128 ticks), 12 s Focus (1536 ticks), shield up.
    step_iso(state, rules, 1, true, 100.0, events);
    CHECK(state.isoCharges == 0);
    CHECK(state.isoShield);
    CHECK(iso_focused(state, 1));
    CHECK(iso_hands_busy(state, 1));
    CHECK(iso_hands_busy(state, 128));
    CHECK_FALSE(iso_hands_busy(state, 129));

    // Shield absorbs one damage instance.
    CHECK(iso_absorb(state, 150, 40.0));
    CHECK_FALSE(state.isoShield);
    CHECK_FALSE(iso_absorb(state, 151, 40.0));

    // Kill during Focus spawns an orb; second kill recharges E.
    const std::array<IsoKillTarget, 1> kills1{{{10, {0, 0, -10}}}};
    (void)iso_after_tick(state, rules, 200, {}, kills1, {0, 1.6, 0}, nullptr, nullptr, events);
    REQUIRE(state.isoOrbs.size() == 1);
    const auto orbPos = state.isoOrbs[0].position;

    // Shot ray aimed at the orb pops it, refreshes shield & resets Focus to 12 s, and returns isoOrb tag.
    const Vec3 eye{0, 1.6, 0};
    const Vec3 dir{orbPos.x - eye.x, orbPos.y - eye.y, orbPos.z - eye.z};
    const std::array<IsoShotRay, 1> shots{{{eye, dir, false, false, {}}}};
    const auto orbOnly = iso_after_tick(state, rules, 250, shots, {}, eye, nullptr, nullptr, events);
    CHECK(orbOnly.size() == 1);
    CHECK(orbOnly[0] == 0);
    CHECK(state.isoOrbs.empty());
    CHECK(state.isoShield);
    CHECK(state.isoFocusUntil == 250 + 1536);

    // Second kill recharges E.
    const std::array<IsoKillTarget, 1> kills2{{{11, {2, 0, -10}}}};
    (void)iso_after_tick(state, rules, 300, {}, kills2, eye, nullptr, nullptr, events);
    CHECK(state.isoCharges == 1);
}

TEST_CASE("Smonk retains its identity without exposing another agent's abilities")
{
    AbilityState state;
    state.agent = agent_from_string("smonk");
    REQUIRE(state.agent == AgentId::smonk);
    CHECK(agent_name(state.agent) == "smonk");
    state.enabled = true;
    state.bladestormActive = true;
    const auto view = ability_view(state, loaded_rules(), 1);
    CHECK(view.agent == AgentId::smonk);
    CHECK_FALSE(view.enabled);
    CHECK_FALSE(view.bladestormActive);
}

TEST_CASE("Raze Blast Pack, Showstopper rocket curve and ult cancel match raze-kit.mjs")
{
    const auto rules = loaded_rules();
    CHECK(agent_from_string("raze") == AgentId::raze);
    CHECK(agent_name(AgentId::raze) == "raze");
    CHECK(raze_rocket_speed(rules.raze, 0.0) == doctest::Approx(5.0));
    CHECK(raze_rocket_speed(rules.raze, 0.9) == doctest::Approx(50.0));

    AbilityState state;
    state.agent = AgentId::raze;
    state.enabled = true;
    state.rzCharges = rules.raze.charges;
    PlayerState player;
    player.position = {0, 0, 0};
    player.view.pitch = -1.0; // Look down so the Blast Pack is below Raze's centre and launches upward.
    player.grounded = true;
    std::vector<AbilityEvent> events;

    // Press Q: throws satchel, hands busy for 0.7 s (~90 ticks), can detonate after 0.15 s (~19 ticks).
    step_raze(state, rules, 1, true, false, false, true, player, {0, 1.5, 0}, nullptr, nullptr, events);
    REQUIRE(state.rzSat.has_value());
    CHECK(state.rzCharges == 1);
    CHECK(raze_hands_busy(state, rules, 1));

    // Step forward 20 ticks, detonate Q -> launches player upward/backward and activates raze_mods.
    for (std::int64_t t = 2; t <= 20; ++t) {
        step_raze(state, rules, t, false, false, false, true, player, {0, 1.5, 0}, nullptr, nullptr, events);
    }
    step_raze(state, rules, 21, true, false, false, true, player, {0, 1.5, 0}, nullptr, nullptr, events);
    CHECK_FALSE(state.rzSat.has_value());
    CHECK_FALSE(player.grounded);
    CHECK(player.velocity.y > 0.0);
    CHECK(raze_mods(state, rules, 21).has_value());

    // After unequip + throttle (tick >= 1 + 90 + 19 = 110), equip X (Showstopper), wait 1.4 s (179 ticks), fire rocket.
    step_raze(state, rules, 115, false, true, false, false, player, {0, 1.5, 0}, nullptr, nullptr, events);
    CHECK(state.rzEquipAt == 115);
    CHECK(state.rzUntil == 115 + 1280);
    for (std::int64_t t = 116; t < 115 + 179; ++t) {
        step_raze(state, rules, t, false, false, false, false, player, {0, 1.5, 0}, nullptr, nullptr, events);
    }
    step_raze(state, rules, 115 + 179, false, false, true, false, player, {0, 1.5, 0}, nullptr, nullptr, events);
    REQUIRE(state.rzRocket.has_value());
    CHECK(state.rzUntil == -1);
    CHECK(state.rzFireAt == 115 + 179);
}

TEST_CASE("DrillRound Reyna kill spawns orb, Dismiss blocks fire and queues weapon switch")
{
    DrillFile file;
    file.doc.rules.duration = 60;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.playerMovable = true;
    SceneBlock floor;
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.collidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};
    SceneActor bot;
    bot.id = "bot";
    bot.body.shape = BodyShape::sphere;
    bot.body.headSize = 1.0;
    bot.health = 40;
    file.doc.actors.push_back(bot);
    SceneSpawner spawner;
    spawner.id = "s1";
    spawner.actorTemplateId = "bot";
    spawner.kind = SpawnerKind::fixed;
    spawner.maxAlive = 1;
    spawner.position = {0, 1.5, -10};
    file.doc.spawners.push_back(spawner);

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::reyna});
    REQUIRE(round.ability_state().enabled);

    // Step until the bot spawns, then fire until it is killed.
    for (int i = 0; i < 10 && round.bots().empty(); ++i) {
        round.step(DrillInput{});
    }
    REQUIRE(round.bots().size() == 1);
    const Vec3 d = round.bots()[0].position - round.pose().eye;
    DrillInput fire;
    fire.movement.view = {std::atan2(-d.x, -d.z), std::atan2(d.y, std::hypot(d.x, d.z))};
    for (int i = 0; i < 64 && round.result().kills == 0; ++i) {
        fire.fire = (i % 2) == 0;
        round.step(fire);
    }
    CHECK(round.result().shots > 0);
    CHECK(round.result().hits > 0);
    REQUIRE(round.result().kills == 1);
    REQUIRE(round.abilities().reynaOrbCount == 1);

    // Press E (Dismiss), then queue a switch to classic while hands are busy.
    DrillInput dismiss;
    dismiss.ability3 = true;
    round.step(dismiss);
    CHECK(round.abilities().reynaDismissing);
    CHECK(round.abilities().fireBlocked);
    round.equip("classic", equip_weapon(resources.weapons.weapon("classic")), 0.75);
    CHECK(round.weapon().id == "vandal"); // Queued during Dismiss!

    // Step until Dismiss + 0.6 s recovery finishes -> classic equips automatically without draw lock.
    for (int i = 0; i < 300; ++i) {
        round.step(DrillInput{});
    }
    CHECK(round.weapon().id == "classic");
    CHECK_FALSE(round.abilities().fireBlocked);
}

TEST_CASE("DrillRound Iso Double Tap spawns orb, skips orb-only shot in hit rate")
{
    DrillFile file;
    file.doc.rules.duration = 60;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.playerMovable = true;
    SceneBlock floor;
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.collidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};
    SceneActor bot;
    bot.id = "bot";
    bot.body.shape = BodyShape::sphere;
    bot.body.headSize = 1.0;
    bot.health = 40;
    file.doc.actors.push_back(bot);
    SceneSpawner spawner;
    spawner.id = "s1";
    spawner.actorTemplateId = "bot";
    spawner.kind = SpawnerKind::fixed;
    spawner.maxAlive = 1;
    spawner.position = {0, 1.5, -10};
    file.doc.spawners.push_back(spawner);

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::iso});
    REQUIRE(round.ability_state().enabled);

    for (int i = 0; i < 10 && round.bots().empty(); ++i) {
        round.step(DrillInput{});
    }
    REQUIRE(round.bots().size() == 1);

    // Activate E (Double Tap), wait 1 s cast (128 ticks), kill bot -> orb spawns.
    DrillInput act;
    act.ability3 = true;
    round.step(act);
    CHECK(round.abilities().isoShield);
    CHECK(round.abilities().fireBlocked);
    for (int i = 0; i < 130; ++i) {
        round.step(DrillInput{});
    }
    CHECK_FALSE(round.abilities().fireBlocked);

    const Vec3 d = round.bots()[0].position - round.pose().eye;
    DrillInput fire;
    fire.movement.view = {std::atan2(-d.x, -d.z), std::atan2(d.y, std::hypot(d.x, d.z))};
    for (int i = 0; i < 64 && round.result().kills == 0; ++i) {
        fire.fire = (i % 2) == 0;
        round.step(fire);
    }
    REQUIRE(round.result().kills == 1);
    REQUIRE(round.abilities().isoOrbCount == 1);

    // Wait for Vandal cadence (13 ticks), then shoot the orb (without hitting any bot).
    for (int i = 0; i < 14; ++i) {
        round.step(DrillInput{});
    }
    const auto shotsBefore = round.result().shots;
    const Vec3 od = round.abilities().isoOrbs[0].position - round.pose().eye;
    DrillInput shootOrb;
    shootOrb.movement.view = {std::atan2(-od.x, -od.z), std::atan2(od.y, std::hypot(od.x, od.z))};
    shootOrb.fire = true;
    round.step(shootOrb);
    CHECK(round.abilities().isoOrbCount == 0);
    CHECK(round.result().shots == shotsBefore);
}

TEST_CASE("DrillRound Raze Showstopper rocket kills bot with splash damage")
{
    DrillFile file;
    file.doc.rules.duration = 60;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.playerMovable = true;
    SceneBlock floor;
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.collidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};
    SceneActor bot;
    bot.id = "bot";
    bot.body.shape = BodyShape::sphere;
    bot.body.headSize = 1.0;
    bot.health = 100;
    file.doc.actors.push_back(bot);
    SceneSpawner spawner;
    spawner.id = "s1";
    spawner.actorTemplateId = "bot";
    spawner.kind = SpawnerKind::fixed;
    spawner.maxAlive = 1;
    spawner.position = {0, 0.5, -5};
    file.doc.spawners.push_back(spawner);

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::raze});
    REQUIRE(round.ability_state().enabled);

    for (int i = 0; i < 10 && round.bots().empty(); ++i) {
        round.step(DrillInput{});
    }
    REQUIRE(round.bots().size() == 1);

    // Equip X (Showstopper), wait 1.4 s (179 ticks), aim at floor near bot and fire.
    DrillInput ult;
    ult.ultimate = true;
    round.step(ult);
    for (int i = 0; i < 180; ++i) {
        round.step(DrillInput{});
    }
    const Vec3 d = round.bots()[0].position - round.pose().eye;
    DrillInput fire;
    fire.movement.view = {std::atan2(-d.x, -d.z), std::atan2(d.y - 0.5, std::hypot(d.x, d.z))};
    fire.fire = true;
    round.step(fire);
    for (int i = 0; i < 120 && round.result().kills == 0; ++i) {
        round.step(DrillInput{});
    }
    CHECK_FALSE(round.ability_state().rzRocket.has_value());
    CHECK(round.result().kills == 1);
}

TEST_CASE("DrillRound Auto trades spawns bots on idle and after kill")
{
    DrillFile file;
    file.doc.rules.duration = 60;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.extras["seed"] = 42;
    file.doc.rules.extras["p"] = "normal";
    SceneBlock floor;
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.collidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};

    SceneActor bot;
    bot.id = "bot";
    bot.body.shape = BodyShape::sphere;
    bot.body.headSize = 1.0;
    bot.health = 40;
    file.doc.actors.push_back(bot);

    file.doc.extras["dispatchers"] = nlohmann::json::array({
        {
            {"id", "d1"},
            {"auto", true},
            {"autoPts", {{{"x", 0.0}, {"y", 1.5}, {"z", -10.0}}}},
            {"interval", {0.0, 0.0}},
            {"spawnDelay", {0.0, 0.0}},
            {"maxAlive", 1},
            {"routes", {{{"templateId", "bot"}, {"at", {{"x", 0.0}, {"y", 1.5}, {"z", -10.0}}}}}}
        },
        {
            {"id", "d2"},
            {"auto", true},
            {"autoPts", {{{"x", 4.0}, {"y", 1.5}, {"z", -10.0}}}},
            {"interval", {0.0, 0.0}},
            {"spawnDelay", {0.0, 0.0}},
            {"maxAlive", 1},
            {"routes", {{{"templateId", "bot"}, {"at", {{"x", 4.0}, {"y", 1.5}, {"z", -10.0}}}}}}
        }
    });

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles);

    // At t=0, auto-trades should NOT spawn immediately (waits 0.6..1.2s).
    round.step(DrillInput{});
    CHECK(round.bots().empty());

    // Step up to 2.5 seconds -> initial group spawns.
    for (int i = 0; i < 320 && round.bots().empty(); ++i) {
        round.step(DrillInput{});
    }
    REQUIRE(!round.bots().empty());
    const auto firstId = round.bots()[0].id;

    // Kill the first spawned bot.
    const Vec3 d = round.bots()[0].position - round.pose().eye;
    DrillInput fire;
    fire.movement.view = {std::atan2(-d.x, -d.z), std::atan2(d.y, std::hypot(d.x, d.z))};
    for (int i = 0; i < 64 && round.result().kills == 0; ++i) {
        fire.fire = (i % 2) == 0;
        round.step(fire);
    }
    REQUIRE(round.result().kills == 1);

    // Step up to 4 seconds -> auto-trades spawns a trade bot.
    bool spawnedNew = false;
    for (int i = 0; i < 512; ++i) {
        round.step(DrillInput{});
        for (const auto& b : round.bots()) {
            if (b.id != firstId) spawnedNew = true;
        }
        if (spawnedNew) break;
    }
    CHECK(spawnedNew);
}

TEST_CASE("DrillRound Hold dot pauses timer and spawns until held, then turns green")
{
    DrillFile file;
    file.doc.rules.duration = 60;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.extras["holdDot"] = {
        {"x", 0.0}, {"y", 1.5}, {"z", -10.0},
        {"deg", 2.0}, {"ready", 0.2}, {"wait", {0.0, 0.0}},
        {"green", "short"}
    };
    SceneBlock floor;
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.collidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};

    SceneActor bot;
    bot.id = "bot";
    bot.body.shape = BodyShape::sphere;
    bot.body.headSize = 1.0;
    bot.health = 40;
    file.doc.actors.push_back(bot);

    SceneSpawner spawner;
    spawner.id = "s1";
    spawner.actorTemplateId = "bot";
    spawner.kind = SpawnerKind::fixed;
    spawner.maxAlive = 1;
    spawner.position = {0, 1.5, -10};
    file.doc.spawners.push_back(spawner);

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles);

    // Look away (yaw = 1.0) for 64 ticks -> timer stays at 0, dot is red, no bot spawns.
    DrillInput away;
    away.movement.view = {1.0, 0.0};
    for (int i = 0; i < 64; ++i) {
        round.step(away);
    }
    REQUIRE(round.hold_dot().has_value());
    CHECK(round.hold_dot()->wait);
    CHECK_FALSE(round.hold_dot()->go);
    CHECK(round.result().time == doctest::Approx(0.0));
    CHECK(round.bots().empty());

    // Look at the dot for 30 ticks (~0.23s > ready 0.2s) -> dot turns green, bot spawns, timer advances.
    const Vec3 d = Vec3{0.0, 1.5, -10.0} - round.pose().eye;
    DrillInput aim;
    aim.movement.view = {std::atan2(-d.x, -d.z), std::atan2(d.y, std::hypot(d.x, d.z))};
    for (int i = 0; i < 35; ++i) {
        round.step(aim);
    }
    CHECK_FALSE(round.hold_dot()->wait);
    CHECK(round.hold_dot()->go);
    CHECK(round.result().time > 0.0);
    CHECK_FALSE(round.bots().empty());

    // After 100 ticks (> 96 ticks), green "short" hides the dot.
    for (int i = 0; i < 100; ++i) {
        round.step(aim);
    }
    CHECK_FALSE(round.hold_dot()->visible);
}

TEST_CASE("DrillRound Copycat Reyna Dismiss, Iso shield, and Raze rocket")
{
    DrillFile file;
    file.doc.rules.duration = 60;
    file.doc.rules.weapon = "vandal";
    SceneBlock floor;
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.collidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};

    // Replay bot at (0, 0, -10):
    // t=0..0.5s: code 8 (Reyna Dismiss -> intangible)
    // t=0.5..1.0s: code 10 (Iso Double Tap -> 1-hit shield)
    // t=0.6s: rz kind=5 (Raze rocket fired)
    ReplayBehavior replay;
    replay.hz = 2.0;
    replay.playback = "once";
    replay.frames = {
        0.0, 0.0, -10.0, 0.0, 0.0, 0.0,
        0.0, 0.0, -10.0, 0.0, 0.0, 0.0,
        0.0, 0.0, -10.0, 0.0, 0.0, 0.0,
        0.0, 0.0, -10.0, 0.0, 0.0, 0.0
    };
    replay.extras["moves"] = {
        8.0, 0.0, 0.0, 0.0,
        10.0, 0.0, 0.0, 0.0,
        0.0, 0.0, 0.0, 0.0,
        0.0, 0.0, 0.0, 0.0
    };
    replay.extras["rz"] = {
        0.6, 5.0, 0.0, 1.3, -10.0, 0.0, 0.0, 1.0
    };

    SceneActor bot;
    bot.id = "cc";
    bot.body.shape = BodyShape::humanoid;
    bot.health = 100;
    Behavior beh;
    beh.kind = BehaviorKind::replay;
    beh.data = replay;
    bot.behaviors.push_back(beh);
    file.doc.actors.push_back(bot);

    SceneSpawner spawner;
    spawner.id = "s1";
    spawner.actorTemplateId = "cc";
    spawner.kind = SpawnerKind::fixed;
    spawner.maxAlive = 1;
    spawner.position = {0, 0, -10};
    file.doc.spawners.push_back(spawner);

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles);

    for (int i = 0; i < 3 && round.bots().empty(); ++i) {
        round.step(DrillInput{});
    }
    REQUIRE(round.bots().size() == 1);
    CHECK(round.bots()[0].ccDismiss);
    CHECK_FALSE(round.bots()[0].isoShield);

    // Shooting while bot is in Dismiss (t < 0.5s) should miss/pass through.
    const Vec3 d = round.bots()[0].position + Vec3{0, 1.4, 0} - round.pose().eye;
    DrillInput fire;
    fire.movement.view = {std::atan2(-d.x, -d.z), std::atan2(d.y, std::hypot(d.x, d.z))};
    fire.fire = true;
    round.step(fire);
    CHECK(round.result().hits == 0);
    CHECK(round.bots()[0].health == doctest::Approx(100.0));

    // Step past t=0.5s (64 ticks) -> Dismiss ends, Iso shield turns on.
    for (int i = 0; i < 66; ++i) {
        round.step(DrillInput{});
    }
    CHECK_FALSE(round.bots()[0].ccDismiss);
    CHECK(round.bots()[0].isoShield);

    // First shot breaks Iso shield with 0 damage.
    round.step(fire);
    CHECK_FALSE(round.bots()[0].isoShield);
    CHECK(round.bots()[0].health == doctest::Approx(100.0));

    // Step until Raze rocket hits the player (damageTaken > 0).
    for (int i = 0; i < 128 && round.result().damageTaken == 0.0; ++i) {
        round.step(DrillInput{});
    }
    CHECK(round.result().damageTaken > 0.0);
}

TEST_CASE("DrillRound Special drills: playerAgent, safeSpawn, isoDuel shield/timeout, trackEnemyOutline")
{
    DrillFile file;
    file.doc.rules.duration = 60;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.extras["playerAgent"] = "reyna";
    file.doc.rules.extras["trackEnemyOutline"] = true;
    file.doc.rules.extras["isoDuel"] = {{"dropAt", 4.3}, {"timeout", 1.0}, {"botShield", true}};

    SceneBlock floor;
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.collidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};

    SceneActor bot;
    bot.id = "bot";
    bot.body.shape = BodyShape::humanoid;
    bot.health = 100;
    file.doc.actors.push_back(bot);

    file.doc.extras["dispatchers"] = nlohmann::json::array({
        {
            {"id", "d1"},
            {"interval", {0.0, 0.0}},
            {"spawnDelay", {0.0, 0.0}},
            {"maxAlive", 1},
            {"safeSpawn", {
                {"min", 12.0},
                {"sight", false},
                {"spots", {
                    {{"x", 0.0}, {"y", 0.0}, {"z", -15.0}},
                    {{"x", 5.0}, {"y", 0.0}, {"z", -15.0}}
                }}
            }},
            {"routes", {{{"templateId", "bot"}, {"at", {{"x", 0.0}, {"y", 0.0}, {"z", -5.0}}}}}}
        }
    });

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles);

    CHECK(round.ability_state().agent == AgentId::reyna);
    CHECK(round.track_enemy_outline());

    for (int i = 0; i < 3 && round.bots().empty(); ++i) {
        round.step(DrillInput{});
    }
    REQUIRE(round.bots().size() == 1);
    CHECK(round.bots()[0].position.z == doctest::Approx(-15.0)); // Moved by safeSpawn!
    CHECK(round.bots()[0].isoShield); // isoDuel botShield!

    // Step 1.1s (> timeout 1.0s) -> duel bot expires.
    for (int i = 0; i < 145 && round.bots()[0].alive; ++i) {
        round.step(DrillInput{});
    }
    CHECK_FALSE(round.bots()[0].alive);
}

// chamber-ads-swap-v1: ADS never carries across a Chamber gun swap (VALORANT drops the scope on any equip).
TEST_CASE("Chamber gun swaps drop ADS")
{
    DrillFile file;
    file.doc.rules.duration = 5;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.fireMode = "hold";
    file.doc.rules.scoring = "clicking";
    file.doc.rules.playerMovable = true;
    SceneBlock floor;
    floor.id = "floor";
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.color = "#888888";
    floor.collidable = true;
    floor.bulletCollidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::chamber});
    const auto idle = [&](int ticks) { for (int i = 0; i < ticks; ++i) round.step(DrillInput{}); };
    const auto aim = [&] { DrillInput in; in.zoom = 1; round.step(in); idle(5); };
    idle(200); // first draw
    aim();
    REQUIRE(round.weapon_state().zoomLevel == 1);

    // Vandal scoped -> Headhunter: comes out unscoped.
    DrillInput q; q.ability2 = true; round.step(q);
    REQUIRE(round.weapon().id == "headhunter");
    CHECK(round.weapon_state().zoomLevel == 0);
    idle(200);
    aim();
    CHECK(round.weapon_state().zoomLevel == 1);

    // Headhunter scoped -> Q again: the Vandal returns unscoped (it was scoped when it went away).
    round.step(q);
    REQUIRE(round.weapon().id == "vandal");
    CHECK(round.weapon_state().zoomLevel == 0);
    CHECK(round.weapon_state().adsAmount == doctest::Approx(0));

    // Headhunter scoped -> slot key of the held gun (cancel): unscoped too.
    idle(200);
    round.step(q);
    idle(200);
    aim();
    round.cancel_ability_weapon();
    round.step(DrillInput{});
    REQUIRE(round.weapon().id == "vandal");
    CHECK(round.weapon_state().zoomLevel == 0);
}

// tdf-zoom2-v1: Tour de Force has the game's two scope levels (Gun_Deadeye_X_Giantslayer ZoomLevelInfo 2.5x, 5x).
TEST_CASE("Tour de Force has a 2.5x and a 5x scope")
{
    DrillFile file;
    file.doc.rules.duration = 5;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.fireMode = "hold";
    file.doc.rules.scoring = "clicking";
    file.doc.rules.playerMovable = true;
    SceneBlock floor;
    floor.id = "floor";
    floor.position = {0, -0.5, 0};
    floor.size = {40, 1, 40};
    floor.color = "#888888";
    floor.collidable = true;
    floor.bulletCollidable = true;
    file.doc.blocks.push_back(floor);
    file.doc.playerSpawn.position = {0, 0, 0};

    test::DrillResources resources;
    test::DrillWorld world = test::drill_world(
        file.doc, resources.movement.capsule().walkableNormal);
    DrillRound round(file, test::rules, resources.bodies, resources.movement,
                     resources.weapons, world.collision, world.projectiles,
                     {.agent = AgentId::chamber});
    const auto idle = [&](int ticks) { for (int i = 0; i < ticks; ++i) round.step(DrillInput{}); };
    idle(200);
    DrillInput x; x.ultimate = true; round.step(x);
    REQUIRE(round.weapon().id == "tourdeforce");
    REQUIRE(round.weapon().levels.size() == 2);
    CHECK(round.weapon().levels[0].magnification == doctest::Approx(2.5));
    CHECK(round.weapon().levels[1].magnification == doctest::Approx(5));
    idle(200);
    DrillInput z1; z1.zoom = 1; round.step(z1); idle(40);
    CHECK(round.weapon_state().zoomLevel == 1);
    DrillInput z2; z2.zoom = 2; round.step(z2); idle(40);
    CHECK(round.weapon_state().zoomLevel == 2);
    CHECK(round.weapon_state().zoomMagnification == doctest::Approx(5));
}
