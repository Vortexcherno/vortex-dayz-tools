/**
 * Builds the sample PBO fixtures in tests/fixtures/ from original, freely
 * distributable configs written for this project (no Bohemia or mod content).
 * Run: npx vite-node scripts/make-fixtures.ts
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writePbo } from '../src/lib/pbo';
import { encodeRap, parseConfigCpp } from '../src/lib/config';

const out = join(__dirname, '..', 'tests', 'fixtures');
const enc = new TextEncoder();

const weapons = `class CfgPatches
{
    class VTX_Sample_Weapons
    {
        units[] = {};
        weapons[] = {"VTX_M4_Custom"};
        requiredAddons[] = {"DZ_Data", "DZ_Weapons_Firearms"};
    };
};
#include "macros.hpp"
class CfgWeapons
{
    class Rifle_Base;
    class VTX_Rifle_Base: Rifle_Base { scope = 0; displayName = "VTX rifle base"; };
    class VTX_M4_Custom: VTX_Rifle_Base { scope = PUBLIC; displayName = "VTX M4 Custom"; };
    class VTX_M4_Custom_Black: VTX_M4_Custom { displayName = "VTX M4 Custom (Black)"; };
    class VTX_Pistol: Pistol_Base { scope = 2; displayName = "VTX Pistol"; };
};
class CfgMagazines
{
    class Magazine_Base;
    class Ammunition_Base;
    class Mag_VTX_M4_40Rnd: Magazine_Base { scope = 2; displayName = "40rd VTX Mag"; };
    class Ammo_VTX_556: Ammunition_Base { scope = 2; displayName = "5.56 VTX rounds"; };
};
class CfgAmmo { class Bullet_Base; class Bullet_VTX_556: Bullet_Base { hit = 10; }; };
`;

const gear = parseConfigCpp(`
class CfgPatches { class VTX_Sample_Gear { units[] = {"VTX_Jacket_Black"}; requiredAddons[] = {"DZ_Characters"}; }; };
class CfgVehicles
{
    class Clothing;
    class Inventory_Base;
    class Container_Base;
    class VTX_Jacket_ColorBase: Clothing { scope = 0; inventorySlot[] = {"Body"}; };
    class VTX_Jacket_Black: VTX_Jacket_ColorBase { scope = 2; displayName = "VTX Jacket (Black)"; };
    class VTX_Jacket_Olive: VTX_Jacket_ColorBase { scope = 2; displayName = "VTX Jacket (Olive)"; };
    class VTX_Backpack: Clothing { scope = 2; displayName = "VTX Assault Pack"; inventorySlot[] = {"Back"}; };
    class VTX_Bandage_Kit: Inventory_Base { scope = 2; displayName = "VTX Bandage Kit"; };
    class VTX_Canned_Stew: Inventory_Base { scope = 2; displayName = "VTX Canned Stew"; };
    class VTX_Supply_Crate: Container_Base { scope = 2; displayName = "VTX Supply Crate"; };
    class VTX_Mystery: SomeOtherModBase { displayName = "Needs another mod"; };
    class VTX_Hidden_Prop: Inventory_Base { scope = 1; };
};
`).root;

writeFileSync(
  join(out, 'vtx_sample_weapons.pbo'),
  writePbo(
    [
      { name: 'vtx_sample_weapons/config.cpp', data: enc.encode(weapons), compress: true },
      { name: 'vtx_sample_weapons/macros.hpp', data: enc.encode('#define PUBLIC 2\n') },
      { name: 'vtx_sample_weapons/data/readme.txt', data: enc.encode('Sample fixture for VORTEX DayZ Tools.') },
    ],
    { prefix: 'vtx_sample_weapons', product: 'dayz ugc' },
  ),
);
writeFileSync(join(out, 'vtx_sample_gear.pbo'), writePbo([{ name: 'vtx_sample_gear/config.bin', data: encodeRap(gear), compress: true }], { prefix: 'vtx_sample_gear' }));
console.log('fixtures written');
