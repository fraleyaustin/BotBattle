<?php
// ---------------------------------------------------------------------------
// Battle Bots configuration
// ---------------------------------------------------------------------------

// Name of the game master (case-insensitive) — gets the Start Battle / Reset
// / Clear controls.
const GAME_MASTER = 'Austin';

const BUDGET         = 1000; // credits each player spends on their bot
const BATTLE_DURATION = 90;  // seconds max before sudden-death decision
const BASE_FUEL       = 500.0; // movement energy; bots stall when it runs dry
const FUEL_PER_LEFTOVER_CREDIT = 0.5; // unspent budget converts to bonus fuel (client-simulated)

// Fine tuning: precision stat upgrades bought with leftover credits, one point
// at a time, on top of the four main parts. 'perPoint' is the stat gained (or,
// for 'rate', subtracted from cooldown) per point spent.
const TUNE_DEFS = [
    'hp'    => ['label' => 'Armor Plating',  'unitCost' => 6,  'perPoint' => 5,    'max' => 20, 'suffix' => 'HP'],
    'speed' => ['label' => 'Motor Tuning',   'unitCost' => 70, 'perPoint' => 0.15, 'max' => 5,  'suffix' => 'SPD'],
    'dmg'   => ['label' => 'Weapon Tuning',  'unitCost' => 25, 'perPoint' => 1,    'max' => 10, 'suffix' => 'DMG'],
    'rate'  => ['label' => 'Trigger Tuning', 'unitCost' => 45, 'perPoint' => 0.05, 'max' => 5,  'suffix' => 'faster'],
    'range' => ['label' => 'Targeting Array', 'unitCost' => 15, 'perPoint' => 3,   'max' => 15, 'suffix' => 'RANGE'],
];

// Combat styles: a free behavioral choice (no cost). Changes how a bot moves
// and when it disengages — pick one that fits your build for real synergy.
const STYLES = [
    'balanced' => [
        'label' => 'Balanced',
        'icon'  => '⚖️',
        'desc'  => 'Holds a comfortable range and repositions evenly.',
    ],
    'aggro' => [
        'label' => 'Aggressive',
        'icon'  => '🗡️',
        'desc'  => 'Charges straight in, fights at point-blank, never retreats.',
    ],
    'cautious' => [
        'label' => 'Cautious',
        'icon'  => '🛡️',
        'desc'  => 'Hangs near the edge of its range and disengages early when hurt.',
    ],
    'skirmisher' => [
        'label' => 'Skirmisher',
        'icon'  => '🏹',
        'desc'  => 'Kites well outside comfortable range and circles fast, never settling in one spot.',
    ],
];

// AI filler bots the game master can add to pad out a battle. Each has a fixed
// build (within budget) tuned to a play style. 'skill' is an accuracy factor
// (1.0 = never misses); easier tiers whiff some attacks, hard/insane don't.
const TARGETING = [
    'nearest' => ['label' => 'Nearest', 'desc' => 'Engage the closest visible enemy.'],
    'weakest' => ['label' => 'Finish Off', 'desc' => 'Prioritize enemies with the lowest remaining armor and shield.'],
    'strongest' => ['label' => 'Threat Hunter', 'desc' => 'Prioritize the enemy with the highest weapon damage per second.'],
    'farthest' => ['label' => 'Long Shot', 'desc' => 'Prioritize the most distant visible enemy.'],
];

const BOT_TYPES = [
    'easy' => [
        'label' => 'Scrap Bot',
        'build' => ['chassis' => 'light', 'armor' => 'none',   'weapon' => 'spinner',  'gadget' => 'none',   'style' => 'aggro'],
        'skill' => 0.5,
        'desc'  => 'Cheap and fragile. Target practice.',
    ],
    'medium' => [
        'label' => 'Soldier Bot',
        'build' => ['chassis' => 'medium', 'armor' => 'plate', 'weapon' => 'launcher', 'gadget' => 'turbo', 'style' => 'balanced'],
        'skill' => 0.75,
        'desc'  => 'Balanced ranged fighter.',
    ],
    'hard' => [
        'label' => 'Boss Bot',
        'build' => ['chassis' => 'heavy', 'armor' => 'reactive', 'weapon' => 'hammer', 'gadget' => 'repair', 'style' => 'cautious'],
        'skill' => 1.0,
        'desc'  => 'A walking tank. Good luck.',
    ],
    'insane' => [
        'label' => 'Warlord Bot',
        'build' => ['chassis' => 'juggernaut', 'armor' => 'aegis', 'weapon' => 'railgun', 'gadget' => 'capacitor', 'style' => 'cautious'],
        'skill' => 1.0,
        'desc'  => 'Top-tier everything. Bring friends.',
    ],
];
// Bot parts catalog. Slot keys: chassis, armor, weapon, gadget.
// Stats are blended: base chassis stats + additive modifiers from other parts.
const PARTS = [
    'chassis' => [
        [
            'id' => 'light',
            'name' => 'Feather Frame',
            'cost' => 0,
            'hp' => 100,
            'speed' => 2.6,
            'dmg' => 6,
            'rate' => 1.2,
            'range' => 60,
            'desc' => 'Fast and cheap. Fragile but quick on its feet.'
        ],
        [
            'id' => 'scout',
            'name' => 'Scout Frame',
            'cost' => 100,
            'hp' => 115,
            'speed' => 2.4,
            'dmg' => 6,
            'rate' => 1.15,
            'range' => 62,
            'desc' => 'Slightly tougher than a Feather, still zippy.'
        ],
        [
            'id' => 'medium',
            'name' => 'Utility Frame',
            'cost' => 200,
            'hp' => 140,
            'speed' => 2.0,
            'dmg' => 8,
            'rate' => 1.0,
            'range' => 70,
            'desc' => 'Balanced all-rounder.'
        ],
        [
            'id' => 'gunner',
            'name' => 'Gunner Frame',
            'cost' => 300,
            'hp' => 125,
            'speed' => 1.8,
            'dmg' => 10,
            'rate' => 0.8,
            'range' => 78,
            'desc' => 'Built for damage output over defense.'
        ],
        [
            'id' => 'skirmisher',
            'name' => 'Skirmisher Frame',
            'cost' => 150,
            'hp' => 108,
            'speed' => 2.9,
            'dmg' => 7,
            'rate' => 1.1,
            'range' => 65,
            'desc' => 'Nimble hit-and-run chassis. Faster than a Scout, still cheap.'
        ],
        [
            'id' => 'heavy',
            'name' => 'Siege Frame',
            'cost' => 400,
            'hp' => 190,
            'speed' => 1.4,
            'dmg' => 11,
            'rate' => 0.85,
            'range' => 75,
            'desc' => 'Slow, tough, hits like a truck.'
        ],
        [
            'id' => 'juggernaut',
            'name' => 'Juggernaut Frame',
            'cost' => 550,
            'hp' => 230,
            'speed' => 1.1,
            'dmg' => 13,
            'rate' => 0.9,
            'range' => 80,
            'desc' => 'The heaviest frame money can buy. Painfully slow, nearly unkillable.'
        ],
    ],
    'armor' => [
        [
            'id' => 'none',
            'name' => 'Bare Metal',
            'cost' => 0,
            'desc' => 'No armor. Save the credits for guns.'
        ],
        [
            'id' => 'mesh',
            'name' => 'Scrap Mesh',
            'cost' => 120,
            'hp' => 25,
            'desc' => '+25 HP. Budget protection.'
        ],
        [
            'id' => 'ablative',
            'name' => 'Ablative Plates',
            'cost' => 180,
            'hp' => 20,
            'dmgReduce' => 0.08,
            'desc' => '+20 HP and 8% damage reduction. Cheap all-rounder plating.'
        ],
        [
            'id' => 'plate',
            'name' => 'Steel Plating',
            'cost' => 250,
            'hp' => 50,
            'desc' => '+50 HP. Simple and honest.'
        ],
        [
            'id' => 'reactive',
            'name' => 'Reactive Armor',
            'cost' => 350,
            'hp' => 30,
            'dmgReduce' => 0.22,
            'desc' => '+30 HP and 22% damage reduction.'
        ],
        [
            'id' => 'fortress',
            'name' => 'Fortress Hull',
            'cost' => 480,
            'hp' => 90,
            'dmgReduce' => 0.1,
            'desc' => '+90 HP and 10% damage reduction. Pure turtle.'
        ],
        [
            'id' => 'kevlar',
            'name' => 'Kevlar Wrap',
            'cost' => 90,
            'hp' => 15,
            'dmgReduce' => 0.05,
            'desc' => '+15 HP and 5% damage reduction. Cheapest reduction in the shop.'
        ],
        [
            'id' => 'aegis',
            'name' => 'Aegis Plating',
            'cost' => 600,
            'hp' => 60,
            'dmgReduce' => 0.3,
            'desc' => '+60 HP and 30% damage reduction. The best armor money can buy.'
        ],
    ],
    'weapon' => [
        [
            'id' => 'mortar',
            'name' => 'Siege Mortar',
            'cost' => 520,
            'dmg' => 12,
            'rate' => 1.8,
            'range' => 175,
            'ranged' => true,
            'splash' => 65,
            'desc' => 'Explosive shells deal 45% splash damage to other enemies within 65px. No friendly fire.'
        ],
        [
            'id' => 'siphon',
            'name' => 'Siphon Beam',
            'cost' => 340,
            'dmg' => 5,
            'rate' => 0.9,
            'range' => 100,
            'ranged' => true,
            'lifesteal' => 0.3,
            'desc' => 'Heals for 30% of actual hull damage dealt. Shields deny the healing.'
        ],
        [
            'id' => 'zapper',
            'name' => 'Arc Zapper',
            'cost' => 120,
            'dmg' => 4,
            'rate' => 0.5,
            'range' => 40,
            'slow' => true,
            'desc' => 'Very fast, weak zap that shorts out motors — briefly slows whatever it hits.'
        ],
        [
            'id' => 'flamejet',
            'name' => 'Flame Jet',
            'cost' => 220,
            'dmg' => 3,
            'rate' => 0.4,
            'range' => 42,
            'burn' => true,
            'desc' => 'Weak per hit, but sets targets ablaze for lingering burn damage.'
        ],
        [
            'id' => 'spinner',
            'name' => 'Spinner Blade',
            'cost' => 250,
            'dmg' => 6,
            'rate' => 0.7,
            'range' => 45,
            'desc' => 'Rapid contact damage. Gets in close and chews.'
        ],
        [
            'id' => 'hammer',
            'name' => 'Crusher Hammer',
            'cost' => 350,
            'dmg' => 16,
            'rate' => 1.8,
            'range' => 52,
            'desc' => 'Slow, devastating overhead slam.'
        ],
        [
            'id' => 'launcher',
            'name' => 'Rocket Launcher',
            'cost' => 500,
            'dmg' => 11,
            'rate' => 1.1,
            'range' => 160,
            'ranged' => true,
            'desc' => 'Ranged rockets. Kites enemies from a distance.'
        ],
        [
            'id' => 'shotgun',
            'name' => 'Frag Shotgun',
            'cost' => 380,
            'dmg' => 13,
            'rate' => 1.3,
            'range' => 95,
            'ranged' => true,
            'desc' => 'Mid-range burst. Cheaper than rockets, shorter reach.'
        ],
        [
            'id' => 'railgun',
            'name' => 'Railgun',
            'cost' => 700,
            'dmg' => 28,
            'rate' => 2.4,
            'range' => 190,
            'ranged' => true,
            'desc' => 'One devastating shot at a time. Slow, but hits like the finale.'
        ],
        [
            'id' => 'chainsaw',
            'name' => 'Chainsaw',
            'cost' => 300,
            'dmg' => 9,
            'rate' => 0.8,
            'range' => 48,
            'desc' => 'Aggressive close-range shredder. Harder-hitting than a Spinner.'
        ],
        [
            'id' => 'pulsecannon',
            'name' => 'Pulse Cannon',
            'cost' => 450,
            'dmg' => 15,
            'rate' => 1.6,
            'range' => 140,
            'ranged' => true,
            'desc' => 'Mid-tier ranged bursts. Slots between the Shotgun and the Railgun.'
        ],
    ],
    'gadget' => [
        [
            'id' => 'recharger',
            'name' => 'Recharger',
            'cost' => 280,
            'shieldHp' => 35,
            'shieldRegen' => 5,
            'desc' => '35 HP shield. Recharges 5 shield/sec after 3 seconds without a weapon hit.'
        ],
        [
            'id' => 'executioner',
            'name' => 'Execution Core',
            'cost' => 260,
            'execute' => 0.35,
            'desc' => 'Deals 35% extra weapon damage to enemies below 30% HP.'
        ],
        [
            'id' => 'none',
            'name' => 'None',
            'cost' => 0,
            'desc' => 'No tricks.'
        ],
        [
            'id' => 'battery',
            'name' => 'Battery Pack',
            'cost' => 100,
            'fuel' => 140,
            'desc' => '+140 fuel. Cheap range extender.'
        ],
        [
            'id' => 'turbo',
            'name' => 'Turbo Core',
            'cost' => 150,
            'speed' => 0.7,
            'desc' => '+0.7 move speed. Run circles around them.'
        ],
        [
            'id' => 'shield',
            'name' => 'Shield Cell',
            'cost' => 200,
            'shieldHp' => 40,
            'desc' => 'A 40 HP shield that soaks damage first.'
        ],
        [
            'id' => 'fueltank',
            'name' => 'Fuel Tank',
            'cost' => 200,
            'fuel' => 260,
            'desc' => '+260 fuel. Keeps moving long after others sputter out.'
        ],
        [
            'id' => 'repair',
            'name' => 'Repair Drone',
            'cost' => 300,
            'regen' => 2.2,
            'desc' => 'Regenerates 2.2 HP per second during the fight.'
        ],
        [
            'id' => 'overdrive',
            'name' => 'Overdrive Core',
            'cost' => 280,
            'dmg' => 4,
            'speed' => 0.4,
            'hp' => -20,
            'desc' => 'Risk/reward: +4 dmg and +0.4 speed, but -20 max HP.'
        ],
        [
            'id' => 'scanner',
            'name' => 'Scanner Array',
            'cost' => 250,
            'scanner' => true,
            'desc' => 'Detects cloaked bots from across the arena. Anti-stealth.'
        ],
        [
            'id' => 'cloak',
            'name' => 'Stealth Field',
            'cost' => 400,
            'stealth' => true,
            'desc' => 'Invisible unless very close — enemies can’t lock on.'
        ],
        [
            'id' => 'capacitor',
            'name' => 'Capacitor Shield',
            'cost' => 240,
            'shieldHp' => 70,
            'desc' => 'A 70 HP shield — a bigger buffer than a Shield Cell.'
        ],
        [
            'id' => 'ramplate',
            'name' => 'Ram Plate',
            'cost' => 180,
            'dmg' => 3,
            'hp' => 15,
            'desc' => '+3 dmg and +15 HP from a reinforced ramming plate.'
        ],
        [
            'id' => 'nitro',
            'name' => 'Nitro Boost',
            'cost' => 220,
            'activeBurst' => true,
            'desc' => 'Once below 25% HP, burns it all in one 3s burst: +80% speed, +50% damage.'
        ],
    ],
];
