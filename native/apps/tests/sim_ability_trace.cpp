#include "sim_drill_fixture.hpp"

#include "av/core/json.hpp"

#include <algorithm>
#include <cmath>
#include <fstream>
#include <iostream>
#include <limits>
#include <numbers>
#include <optional>
#include <string_view>
#include <vector>

using namespace av::sim;
using namespace av::sim::test;
using nlohmann::json;

namespace {

constexpr double positionTolerance = 0.001;
constexpr double velocityTolerance = 0.001;
constexpr double angleTolerance = 0.0001;

struct Scenario {
    std::string_view name;
    AgentId agent;
    bool movable = true;
    int ticks = 0;
    bool wall = false;
    bool target = false;
    int targetHealth = 1000;
};

const std::vector<Scenario>& scenarios()
{
    static const std::vector<Scenario> list{
        {"jett-updraft", AgentId::jett, true, 220},
        {"jett-glide", AgentId::jett, true, 260},
        {"jett-dash-wall", AgentId::jett, true, 240, true},
        // jett-ult-v2 (rules 3): knife ammo, holster and redraw, fresh cast, burst uses the rest.
        {"jett-bladestorm", AgentId::jett, true, 520, false, true, 1000},
        // jett-ult-v2 (rules 3): a single-fire kill refills all five, a burst kill never refills.
        {"jett-bladestorm-kill", AgentId::jett, true, 360, false, true, 100},
        // jett-ult-v3 (rules 4): X on the empty-commit end tick re-equips in that tick and the
        // 0.5 s redraw locks fire; a missed burst never refills.
        {"jett-bladestorm-miss", AgentId::jett, true, 360},
        // jett-updraft-fire-v1 (rules 4): firing during Updraft is allowed and keeps the burst cone.
        {"jett-bladestorm-updraft", AgentId::jett, true, 240},
        {"neon-sprint-slide", AgentId::neon, true, 260},
        {"neon-fire-holster", AgentId::neon, true, 140},
        {"chamber-swap", AgentId::chamber, true, 360, false, true, 1000},
        {"scene-disabled", AgentId::jett, true, 60},
    };
    return list;
}

const Scenario* find_scenario(std::string_view name)
{
    for (const auto& item : scenarios()) {
        if (item.name == name) {
            return &item;
        }
    }
    return nullptr;
}

DrillFile make_drill(const Scenario& scenario)
{
    DrillFile file;
    file.doc.rules.duration = scenario.ticks * tick_seconds;
    file.doc.rules.weapon = "vandal";
    file.doc.rules.fireMode = "hold";
    file.doc.rules.scoring = "clicking";
    file.doc.rules.playerMovable = scenario.movable;
    file.doc.rules.limitedAmmo = true;
    if (scenario.name == "scene-disabled") {
        file.doc.rules.abilities = false;
    }
    file.source = std::string(scenario.name);
    SceneBlock floor;
    floor.id = "floor";
    floor.position = {0, -0.5, 0};
    floor.size = {80, 1, 80};
    floor.color = "#888888";
    floor.collidable = true;
    floor.bulletCollidable = true;
    file.doc.blocks.push_back(floor);
    if (scenario.wall) {
        SceneBlock wall;
        wall.id = "wall";
        wall.position = {0, 1.5, -6};
        wall.size = {8, 3, 1};
        wall.color = "#888888";
        wall.collidable = true;
        wall.bulletCollidable = true;
        file.doc.blocks.push_back(wall);
    }
    file.doc.playerSpawn.position = {0, 0, 0};
    file.doc.playerSpawn.yaw = 0;
    if (scenario.target) {
        SceneActor actor;
        actor.id = "target";
        actor.body.shape = BodyShape::sphere;
        actor.body.headSize = 1;
        actor.health = scenario.targetHealth;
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

DrillInput input_at(const Scenario& scenario, std::int64_t tick)
{
    DrillInput input;
    input.movement.view = {0, 0};
    const std::string_view name = scenario.name;
    if (name == "jett-updraft") {
        input.movement.forward = 1;
        input.ability2 = tick == 10;
    } else if (name == "jett-glide") {
        input.movement.forward = 1;
        input.ability2 = tick == 10;
        input.glide = tick >= 60;
    } else if (name == "jett-dash-wall") {
        input.ability3 = tick == 1 || tick == 130;
    } else if (name == "jett-bladestorm") {
        // Single throws at ticks 140 and 161; X at 180 with the knives out (no effect); holster
        // at 190 and redraw with three knives at 200; three throws spend the cast; the fresh
        // cast at 350 has five knives; the burst at 430 throws all five and never refills.
        input.ultimate = tick == 1 || tick == 180 || tick == 200 || tick == 350;
        input.fire = tick == 140 || tick == 161 || tick == 280 || tick == 301 || tick == 322;
        input.weaponSelect = tick == 190;
        input.alternate = tick == 430;
        input.fire = input.fire || tick == 430;
    } else if (name == "jett-bladestorm-kill") {
        // Each single throw kills the 100 HP target and refills all five knives; the burst at
        // 250 kills too but does not refill, so the knives run out and the rifle returns.
        input.ultimate = tick == 1;
        input.fire = tick == 140 || tick == 161;
        input.alternate = tick == 250;
        input.fire = input.fire || tick == 250;
    } else if (name == "jett-bladestorm-miss") {
        // X at tick 1. Right-click at 140 facing away misses and spends the cast. X at 170
        // during the 0.45 s burst commit does nothing. X on the commit end tick 198 returns the
        // rifle and redraws five knives in the same tick. The 0.5 s Equip Normal lock blocks the
        // right-click at 230 and 260; the right-click at 261 throws all five. The commit ends at
        // 319 and the rifle returns; X at 330 draws a fresh cast of five.
        input.ultimate = tick == 1 || tick == 170 || tick == 198 || tick == 330;
        input.alternate = tick == 140 || tick == 230 || tick == 260 || tick == 261;
        input.fire = input.alternate;
        if (tick >= 140 && tick < 261) {
            input.movement.view = {std::numbers::pi, 0};
        }
    } else if (name == "jett-bladestorm-updraft") {
        // Q at 130 lifts at 0.1 s; the right-click at 150 inside the Updraft force window throws
        // all five knives; the 0.45 s commit returns the rifle at 208.
        input.ultimate = tick == 1;
        input.ability2 = tick == 130;
        input.alternate = tick == 150;
        input.fire = tick == 150;
    } else if (name == "neon-sprint-slide") {
        input.ability3 = tick == 1;
        input.movement.forward = tick >= 2;
        input.alternate = tick == 100;
    } else if (name == "neon-fire-holster") {
        input.ability3 = tick == 1;
        input.fire = tick >= 100;
    } else if (name == "chamber-swap") {
        input.ability2 = tick == 1;
        input.fire = tick == 60;
        input.ability2 = input.ability2 || tick == 80;
        input.ultimate = tick == 100;
        input.zoom = tick >= 160 ? std::optional<int>(1) : std::optional<int>(0);
        input.fire = input.fire || tick == 190;
        input.weaponSelect = tick == 220;
        input.ability2 = input.ability2 || tick == 240;
        input.fire = input.fire || tick == 280;
    } else if (name == "scene-disabled") {
        input.movement.forward = 1;
        input.ability3 = tick == 5;
        input.ability2 = tick == 7;
        input.ultimate = tick == 9;
    }
    return input;
}

json point(Vec3 value)
{
    return {{"x", value.x}, {"y", value.y}, {"z", value.z}};
}

std::string_view event_name(AbilityEventType type)
{
    switch (type) {
    case AbilityEventType::accepted: return "accepted";
    case AbilityEventType::rejected: return "rejected";
    case AbilityEventType::start: return "start";
    case AbilityEventType::end: return "end";
    case AbilityEventType::shot: return "shot";
    case AbilityEventType::kill: return "kill";
    case AbilityEventType::refill: return "refill";
    case AbilityEventType::swap: return "swap";
    case AbilityEventType::charge: return "charge";
    }
    return "accepted";
}

std::string_view slot_name(AbilitySlot slot)
{
    switch (slot) {
    case AbilitySlot::c: return "c";
    case AbilitySlot::q: return "q";
    case AbilitySlot::e: return "e";
    case AbilitySlot::x: return "x";
    }
    return "c";
}

json events_json(std::span<const AbilityEvent> events)
{
    json list = json::array();
    for (const auto& event : events) {
        list.push_back({{"type", event_name(event.type)}, {"slot", slot_name(event.slot)},
                        {"amount", event.amount}, {"reason", event.reason}});
    }
    return list;
}

json input_json(const DrillInput& input)
{
    json ability = {{"ability1", input.ability1}, {"ability2", input.ability2},
                    {"ability3", input.ability3}, {"ultimate", input.ultimate},
                    {"glide", input.glide}, {"weaponSelect", input.weaponSelect}};
    return {{"forward", input.movement.forward}, {"strafe", input.movement.strafe},
            {"yaw", input.movement.view.yaw}, {"pitch", input.movement.view.pitch},
            {"jump", input.movement.jump}, {"crouch", input.movement.crouch},
            {"walk", input.movement.walk}, {"fire", input.fire}, {"reload", input.reload},
            {"alternate", input.alternate},
            {"zoom", input.zoom ? json(*input.zoom) : json(nullptr)}, {"ability", ability}};
}

DrillInput input_from_json(const json& row)
{
    DrillInput input;
    input.movement.forward = row.at("forward").get<double>();
    input.movement.strafe = row.at("strafe").get<double>();
    input.movement.view = {row.at("yaw").get<double>(), row.at("pitch").get<double>()};
    input.movement.jump = row.at("jump").get<bool>();
    input.movement.crouch = row.at("crouch").get<bool>();
    input.movement.walk = row.at("walk").get<bool>();
    input.fire = row.at("fire").get<bool>();
    input.reload = row.at("reload").get<bool>();
    input.alternate = row.at("alternate").get<bool>();
    if (!row.at("zoom").is_null()) {
        input.zoom = row.at("zoom").get<int>();
    }
    const auto& ability = row.at("ability");
    input.ability1 = ability.at("ability1").get<bool>();
    input.ability2 = ability.at("ability2").get<bool>();
    input.ability3 = ability.at("ability3").get<bool>();
    input.ultimate = ability.at("ultimate").get<bool>();
    input.glide = ability.at("glide").get<bool>();
    input.weaponSelect = ability.at("weaponSelect").get<bool>();
    return input;
}

json state_json(const DrillRound& round)
{
    const auto& player = round.player();
    const auto& view = round.abilities();
    const auto& state = round.ability_state();
    const auto& weapon = round.weapon_state();
    json hits = json::array();
    for (const auto& hit : round.hits()) {
        hits.push_back({{"id", hit.id}, {"zone", hit.zone == HitZone::head ? "head"
            : hit.zone == HitZone::body ? "body" : "legs"}, {"damage", hit.damage}});
    }
    return {
        {"tick", round.tick()},
        {"player", {{"position", point(player.position)}, {"velocity", point(player.velocity)},
                    {"grounded", player.grounded}, {"yaw", player.view.yaw},
                    {"pitch", player.view.pitch}, {"crouch", player.crouchAmount}}},
        {"ability", {{"agent", agent_name(state.agent)}, {"enabled", state.enabled},
                     {"tailwindPhase", state.tailwindPhase},
                     {"tailwindCharges", state.tailwindCharges},
                     {"tailwindSince", state.tailwindSince},
                     {"tailwindStopAt", state.tailwindStopAt},
                     {"updraftAt", state.updraftAt}, {"updraftUntil", state.updraftUntil},
                     {"updraftCharges", state.updraftCharges},
                     {"gliding", state.gliding}, {"glideForce", state.glideForce},
                     {"bladestormActive", state.bladestormActive}, {"blades", state.blades},
                     {"highGear", state.highGear}, {"highGearAt", state.highGearAt},
                     {"highGearOff", state.highGearOff}, {"slideAt", state.slideAt},
                     {"chamberActive", state.chamberActive},
                     {"headhunterAmmo", state.headhunterAmmo},
                     {"tourdeforceAmmo", state.tourdeforceAmmo},
                     {"weapon", view.abilityWeapon}}},
        {"weapon", {{"id", round.weapon().id}, {"magazine", weapon.magazine}}},
        {"kills", round.result().kills},
        {"events", events_json(round.ability_events())},
        {"hits", hits},
    };
}

struct Error {
    std::int64_t tick = 0;
    std::string field;
    json actual;
    json expected;
};

struct Checker {
    std::optional<Error> first;

    void number(std::int64_t tick, const std::string& field, double actual, double expected,
                double tolerance)
    {
        const double error = std::abs(actual - expected);
        if ((!std::isfinite(error) || error > tolerance) && !first) {
            first = Error{tick, field, actual, expected};
        }
    }

    void exact(std::int64_t tick, const std::string& field, const json& actual,
               const json& expected)
    {
        if (actual != expected && !first) {
            first = Error{tick, field, actual, expected};
        }
    }
};

void compare(Checker& checker, const json& actual, const json& expected)
{
    const auto tick = expected.at("tick").get<std::int64_t>();
    const auto& a = actual.at("player");
    const auto& e = expected.at("player");
    for (const auto* axis : {"x", "y", "z"}) {
        checker.number(tick, std::string("player.position.") + axis,
                       a.at("position").at(axis).get<double>(),
                       e.at("position").at(axis).get<double>(), positionTolerance);
        checker.number(tick, std::string("player.velocity.") + axis,
                       a.at("velocity").at(axis).get<double>(),
                       e.at("velocity").at(axis).get<double>(), velocityTolerance);
    }
    checker.exact(tick, "player.grounded", a.at("grounded"), e.at("grounded"));
    checker.number(tick, "player.yaw", a.at("yaw").get<double>(), e.at("yaw").get<double>(),
                   angleTolerance);
    checker.number(tick, "player.pitch", a.at("pitch").get<double>(),
                   e.at("pitch").get<double>(), angleTolerance);
    checker.number(tick, "player.crouch", a.at("crouch").get<double>(),
                   e.at("crouch").get<double>(), 1e-8);
    checker.exact(tick, "ability", actual.at("ability"), expected.at("ability"));
    checker.exact(tick, "weapon", actual.at("weapon"), expected.at("weapon"));
    checker.exact(tick, "kills", actual.at("kills"), expected.at("kills"));
    checker.exact(tick, "events", actual.at("events"), expected.at("events"));
    checker.exact(tick, "hits", actual.at("hits"), expected.at("hits"));
}

struct Runner {
    const Scenario& scenario;
    DrillFile file;
    DrillResources resources;
    DrillWorld world;
    DrillRound round;

    explicit Runner(const Scenario& item)
        : scenario(item), file(make_drill(item)), resources{},
          world(drill_world(file.doc, resources.movement.capsule().walkableNormal)),
          round(file, rules, resources.bodies, resources.movement, resources.weapons,
                world.collision, world.projectiles, {.agent = item.agent})
    {
    }
};

void write_all(const std::filesystem::path& directory)
{
    for (const auto& scenario : scenarios()) {
        Runner runner(scenario);
        const auto path = directory / (std::string("ability-") + std::string(scenario.name)
            + ".jsonl");
        std::ofstream out(path, std::ios::binary);
        out << json{{"schema", "aimval-ability-trace-v1"}, {"scenario", scenario.name},
                    {"agent", agent_name(scenario.agent)}, {"ticks", scenario.ticks},
                    {"seed", 8675309},
                    {"source", scenario.name == "jett-dash-wall"
                        ? "AimVal self-check; dash gain from app/site/local/jett-movement-tuning.mjs:7 @91eb5be"
                        : scenario.name == "jett-bladestorm" || scenario.name == "jett-bladestorm-kill"
                        ? "AimVal self-check; jett-ult-v2 Blade Storm knife rules and timers "
                          "(valorant.gs build 13.11 agent data; playvalorant.com wiki Blade Storm, "
                          "31 May 2026)"
                        : scenario.name == "jett-bladestorm-miss"
                        ? "AimVal self-check; jett-ult-v3 Blade Storm empty-commit re-equip and "
                          "0.5 s Equip Normal lock (playvalorant.com wiki Blade Storm, 31 May 2026; "
                          "valorant.gs build 13.11 agent data)"
                        : scenario.name == "jett-bladestorm-updraft"
                        ? "AimVal self-check; jett-updraft-fire-v1 (Updraft does not block fire; "
                          "thespike.gg Jett guide; playvalorant.com wiki Blade Storm, 31 May 2026) "
                          "with the jett-ult-v2 6 degree burst"
                        : scenario.name == "jett-glide"
                        ? "AimVal self-check; jett-glide-force-v2 ForceModule_Wushu_Glide "
                          "GetDesiredVelocity and GetAppliedForce (app/site/local/jett-glide.mjs "
                          "@f74986c); base values from app/site/local/jett-glide.mjs (glide-bp-v1)"
                        : "app/site/local/jett-kit.mjs, jett-glide.mjs, "
                          "jett-movement-tuning.mjs, neon-kit.mjs, chamber-kit.mjs and "
                          "app/site/next/js/CnrSARj_.js @f74986c"}}.dump() << '\n';
        for (int tick = 1; tick <= scenario.ticks; ++tick) {
            const auto input = input_at(scenario, tick);
            runner.round.step(input);
            auto state = state_json(runner.round);
            auto row = input_json(input);
            row["input"] = input_json(input);
            for (auto it = state.begin(); it != state.end(); ++it) {
                row[it.key()] = it.value();
            }
            out << row.dump() << '\n';
        }
        std::cout << "wrote " << path.string() << '\n';
    }
}

int replay(const std::filesystem::path& path)
{
    std::ifstream in(path, std::ios::binary);
    if (!in) {
        std::cerr << "Cannot open ability trace " << path.string() << '\n';
        return 2;
    }
    std::string line;
    if (!std::getline(in, line)) {
        std::cerr << "Empty ability trace " << path.string() << '\n';
        return 2;
    }
    const auto header = json::parse(line);
    if (header.at("schema") != "aimval-ability-trace-v1") {
        std::cerr << "Unknown ability trace schema in " << path.string() << '\n';
        return 2;
    }
    const auto* scenario = find_scenario(header.at("scenario").get<std::string>());
    if (!scenario) {
        std::cerr << "Unknown ability scenario " << header.at("scenario") << '\n';
        return 2;
    }
    Runner runner(*scenario);
    Checker checker;
    int frames = 0;
    while (std::getline(in, line)) {
        if (line.empty()) {
            continue;
        }
        const auto row = json::parse(line);
        const auto input = input_from_json(row.at("input"));
        const auto expected = row;
        runner.round.step(input);
        compare(checker, state_json(runner.round), expected);
        ++frames;
        if (checker.first) {
            break;
        }
    }
    if (checker.first) {
        const auto& error = *checker.first;
        std::cerr << path.filename().string() << " tick " << error.tick << ' ' << error.field
                  << " expected " << error.expected.dump() << ", got " << error.actual.dump()
                  << '\n';
        return 1;
    }
    if (frames != scenario->ticks) {
        std::cerr << path.filename().string() << " has " << frames << " frames, expected "
                  << scenario->ticks << '\n';
        return 1;
    }
    std::cout << json{{"trace", path.filename().string()}, {"ticks", frames},
                      {"passed", true}}.dump() << '\n';
    return 0;
}

} // namespace

int run_ability_trace(int argc, char** argv)
{
    const fs::path directory = root / "traces";
    const bool record = argc >= 1 && std::string_view(argv[0]) == "--ability-record";
    if (record) {
        write_all(directory);
        return 0;
    }
    if (argc >= 2) {
        return replay(argv[1]);
    }
    int failed = 0;
    for (const auto& scenario : scenarios()) {
        failed |= replay(directory / (std::string("ability-") + std::string(scenario.name)
            + ".jsonl"));
    }
    return failed;
}
