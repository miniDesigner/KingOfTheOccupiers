// Ardot <-> game code bridge reader. Node 18+.
// Usage:
//   node tools/ardot-bridge/bridge-cli.mjs screens
//   node tools/ardot-bridge/bridge-cli.mjs screen lobby
//   node tools/ardot-bridge/bridge-cli.mjs asset icons/currency_coin
//   node tools/ardot-bridge/bridge-cli.mjs unmatched shop
//   node tools/ardot-bridge/bridge-cli.mjs path

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bridgePath = path.join(here, 'ardot_code_bridge.json');

export function loadBridge() {
  return JSON.parse(fs.readFileSync(bridgePath, 'utf8'));
}

export function listScreens(data = loadBridge()) {
  return Object.values(data.screens).map((s) => ({
    key: s.key,
    name: s.name,
    pageId: s.ardot.pageId,
    rootNodeId: s.ardot.rootNodeId,
    canvas: s.ardot.canvas,
    codeArtKeys: s.code.artKeyCount,
    ardotImageNodes: s.ardot.imageNodeCount,
    matchedKeys: s.bridge.matchedKeyCount,
  }));
}

export function getScreen(key, data = loadBridge()) {
  const screen = data.screens[key];
  if (!screen) throw new Error(`Unknown screen: ${key}`);
  return screen;
}

export function getAsset(key, data = loadBridge()) {
  const asset = data.assetIndex[key];
  if (!asset) throw new Error(`Unknown asset key: ${key}`);
  return asset;
}

export function screenArtKeys(key, data = loadBridge()) {
  return getScreen(key, data).code.artKeys;
}

export function screenArdotImages(key, data = loadBridge()) {
  return getScreen(key, data).ardot.images;
}

export function screenMissingInArdot(key, data = loadBridge()) {
  return getScreen(key, data).bridge.codeKeysMissingInArdot;
}

export function findPlacements(artKey, data = loadBridge()) {
  return getAsset(artKey, data).ardotPlacements;
}

function print(value) {
  console.log(JSON.stringify(value, null, 2));
}

function main() {
  const [command, arg] = process.argv.slice(2);
  const data = loadBridge();
  switch (command) {
    case 'screens':
      print(listScreens(data));
      break;
    case 'screen':
      print(getScreen(arg, data));
      break;
    case 'keys':
      print(screenArtKeys(arg, data));
      break;
    case 'images':
      print(screenArdotImages(arg, data));
      break;
    case 'asset':
      print(getAsset(arg, data));
      break;
    case 'placements':
      print(findPlacements(arg, data));
      break;
    case 'unmatched':
      print(screenMissingInArdot(arg, data));
      break;
    case 'path':
      console.log(bridgePath);
      break;
    default:
      console.log('Commands: screens | screen <key> | keys <key> | images <key> | asset <artKey> | placements <artKey> | unmatched <key> | path');
      process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
