#!/usr/bin/env node
// Builds site/data/game.json for the public simulator from the Eternal Return Open API.
//
// The API key is read ONLY from the ER_API_KEY environment variable.
// It is never written to a file and never printed. Before saving, the script checks that
// the key does not appear anywhere under site/ and stops if it does.
//
// usage:  ER_API_KEY=... node scripts/update-data.mjs [--force]
// Needs Node 18 or newer. No packages to install.

import { readFile, writeFile, mkdir, readdir, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = 1;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const OUT = path.join(SITE, 'data', 'game.json');
const CONFIG = path.join(ROOT, 'config');
const BASE = (process.env.ER_API_BASE || 'https://open-api.bser.io').replace(/\/+$/, '');
const KEY = (process.env.ER_API_KEY || '').trim();
const GAP_MS = Number(process.env.ER_API_GAP_MS || 1100);
const FORCE = process.argv.includes('--force');
const TABLES = ['ItemWeapon', 'ItemArmor', 'ItemMisc', 'ItemSpecial', 'ItemConsumable'];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha = s => createHash('sha256').update(s).digest('hex').slice(0, 16);
const log = (...a) => console.log(...a);
function fail(text){ console.error('실패: ' + text); process.exit(1); }

if(Number(process.versions.node.split('.')[0]) < 18) fail('Node 18 이상이 필요해요.');
if(!KEY) fail('ER_API_KEY 환경변수가 비어 있어요. GitHub에서는 저장소 Settings > Secrets and variables > Actions에 ER_API_KEY를 넣어주세요.');

// ---------- API ----------
let lastCall = 0, calls = 0;
async function api(p){
  for(let attempt = 0; ; attempt++){
    const wait = lastCall + GAP_MS - Date.now();
    if(wait > 0) await sleep(wait);
    lastCall = Date.now(); calls++;
    let res;
    try{
      res = await fetch(BASE + p, { headers: { 'x-api-key': KEY, accept: 'application/json' } });
    }catch(e){
      if(attempt < 3){ await sleep(2000 * (attempt + 1)); continue; }
      throw new Error(`${p}: 서버에 연결하지 못했어요 (${e.cause && e.cause.code || e.name})`);
    }
    if((res.status === 429 || res.status >= 500) && attempt < 3){
      const ra = Number(res.headers.get('retry-after'));
      log(`  ${p}: HTTP ${res.status}, 잠시 기다렸다가 다시 시도해요`);
      await sleep(ra > 0 ? Math.min(ra, 60) * 1000 : 3000 * (attempt + 1));
      continue;
    }
    if(res.status === 401 || res.status === 403) throw new Error(`${p}: HTTP ${res.status} — API 키가 틀렸거나 권한이 없어요`);
    if(!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
    const body = await res.json();
    if(body && body.code !== undefined && Number(body.code) !== 200) throw new Error(`${p}: code ${body.code} ${String(body.message || '').slice(0, 80)}`);
    return body;
  }
}

// ---------- helpers ----------
const stripTags = s => String(s).replace(/<[^>]+>/g, '');
// same rule as the page: ignore spaces and punctuation, lower case
const normName = s => stripTags(String(s)).replace(/[\s\-–—·・()\[\]_.,'"!?:~]/g, '').toLowerCase();
// drop empty values (null, '', 0, false, []) to keep the file small; the page treats missing as 0
function compact(row){
  const o = {};
  for(const [k, v] of Object.entries(row || {})){
    if(v === null || v === undefined || v === '' || v === 0 || v === false || (Array.isArray(v) && !v.length)) continue;
    o[k] = v;
  }
  return o;
}
async function readJson(p, fallback){
  try{ return JSON.parse(await readFile(p, 'utf8')); }
  catch(e){ if(e.code === 'ENOENT') return fallback; throw new Error(`${path.relative(ROOT, p)}를 읽지 못했어요: ${e.message}`); }
}
async function* walk(dir){
  for(const e of await readdir(dir, { withFileTypes: true })){
    const p = path.join(dir, e.name);
    if(e.isDirectory()) yield* walk(p); else yield p;
  }
}

// ability list: config/abilities.json. Accepts the wiki draft format
// ({items:[{name, abilities:[..], none}]}) and the private page's export ({items:[{code, name, abilities:[{name}], none}]}).
function buildAbilities(src, tables, names){
  const byName = new Map(), byCode = new Map();
  for(const it of (src && Array.isArray(src.items) ? src.items : [])){
    const abilities = (it.abilities || []).map(a => String(typeof a === 'object' && a ? a.name : a).trim()).filter(Boolean);
    if(!abilities.length && !it.none) continue;
    const entry = [...new Set(abilities)];
    if(it.code != null) byCode.set(String(it.code), entry);
    if(it.name) byName.set(normName(it.name), entry);
  }
  const out = {};
  for(const t of ['ItemWeapon', 'ItemArmor']) for(const r of tables[t] || []){
    const c = String(r.code);
    const e = byCode.get(c) || byName.get(normName(names[c] || ''));
    if(e) out[c] = e;
  }
  return out;
}

async function save(game){
  const json = JSON.stringify(game);
  if(json.includes(KEY)) throw new Error('결과물에 API 키가 들어 있어서 저장을 멈췄어요');
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT + '.tmp', json);
  await rename(OUT + '.tmp', OUT);
  for await (const f of walk(SITE)){
    if((await readFile(f, 'utf8')).includes(KEY)) throw new Error(`${path.relative(ROOT, f)}에 API 키가 들어 있어요. 이 파일을 공개하면 안 돼요`);
  }
  return json.length;
}
const gameDataHash = (tables, names) => sha(JSON.stringify([tables, names]));

// ---------- main ----------
async function main(){
  const now = new Date().toISOString();
  const prev = await readJson(OUT, null);
  const prevSrc = (prev && prev.version === VERSION && prev.source) || {};
  const abilitiesSrc = await readJson(path.join(CONFIG, 'abilities.json'), { items: [] });
  const pricesSrc = await readJson(path.join(CONFIG, 'prices.json'), {});
  const supportSrc = await readJson(path.join(CONFIG, 'support.json'), {});
  const supportOverrides = {
    include: (Array.isArray(supportSrc.include) ? supportSrc.include : []).map(String),
    exclude: (Array.isArray(supportSrc.exclude) ? supportSrc.exclude : []).map(String),
  };
  const inputs = sha(JSON.stringify([VERSION, abilitiesSrc, pricesSrc, supportOverrides]));

  log(`API: ${BASE}`);
  // 1. which tables changed (one call)
  let hashes = null;
  try{
    const h = await api('/v2/data/hash');
    if(h && h.data && typeof h.data === 'object' && !Array.isArray(h.data)) hashes = h.data;
  }catch(e){ log(`  hash 확인은 건너뛰어요 (${e.message})`); }
  // 2. language file address (one call); the address changes when the text changes
  const l = await api('/v1/l10n/Korean');
  const l10nPath = l && l.data && l.data.l10Path;
  if(typeof l10nPath !== 'string' || !/^https?:\/\//i.test(l10nPath)) throw new Error('언어 파일 주소(l10Path)를 받지 못했어요');
  const l10nId = sha(l10nPath);

  const tableHash = {};
  for(const t of TABLES) tableHash[t] = hashes && hashes[t] != null ? String(hashes[t]) : null;
  const sameTable = t => !FORCE && tableHash[t] && prevSrc.tableHash && prevSrc.tableHash[t] === tableHash[t] && prev.tables && Array.isArray(prev.tables[t]);
  const sameNames = !FORCE && prevSrc.l10nId === l10nId && prev && prev.names;

  const haveSupport = !!prev && Array.isArray(prev.supportAbilities);
  if(TABLES.every(sameTable) && sameNames && haveSupport && prevSrc.inputs === inputs){
    // nothing changed: only record when we checked (at most every RECORD_EVERY_MIN minutes, if set)
    const every = Number(process.env.RECORD_EVERY_MIN || 0);
    if(every > 0 && prev.checkedAt && Date.now() - Date.parse(prev.checkedAt) < every * 60000){
      log(`변경 없음 — 확인 기록은 ${every}분 안에 이미 남겨서 이번엔 건너뛰어요. (API 호출 ${calls}번)`);
      return;
    }
    prev.checkedAt = now;
    if(!prev.firstBuiltAt) prev.firstBuiltAt = prev.updatedAt || now;
    if(prev.dataChangedAt === undefined) prev.dataChangedAt = null;
    if(!prev.source.dataHash) prev.source.dataHash = gameDataHash(prev.tables, prev.names);
    await save(prev);
    log(`변경 없음 — 게임 데이터와 설정이 그대로예요. 확인 시각만 기록했어요. (API 호출 ${calls}번)`);
    return;
  }

  // 3. tables: download only the ones that changed
  const tables = {};
  for(const t of TABLES){
    if(sameTable(t)){ tables[t] = prev.tables[t]; log(`  ${t}: 그대로 (${tables[t].length}행)`); continue; }
    const body = await api(`/v2/data/${t}`);
    if(!Array.isArray(body.data)) throw new Error(`${t}: data가 배열이 아니에요`);
    tables[t] = body.data.filter(r => r && r.code != null).map(compact);
    log(`  ${t}: 새로 받음 (${tables[t].length}행)`);
  }
  if(!tables.ItemWeapon.length || !tables.ItemArmor.length) throw new Error('무기나 방어구 데이터가 비어 있어요');

  // 4. item names from the Korean language file (the file itself needs no key)
  const codes = new Set(TABLES.flatMap(t => tables[t].map(r => String(r.code))));
  let names, supportAbilities;
  if(sameNames && haveSupport && TABLES.every(sameTable)){ names = prev.names; supportAbilities = prev.supportAbilities; log('  한국어 이름: 그대로'); }
  else {
    const res = await fetch(l10nPath);
    if(!res.ok) throw new Error(`언어 파일: HTTP ${res.status}`);
    const text = (await res.text()).replace(/^﻿/, '');
    names = {};
    // supporter abilities: an item ability whose official text targets allies (아군)
    const abName = new Map(), abAlly = new Set();
    for(const line of text.split(/\r?\n/)){
      const i = line.indexOf('┃'); if(i < 0) continue;
      const key = line.slice(0, i).trim(), val = line.slice(i + 1);
      const m = /^Item\/Name\/(\d+)$/.exec(key);
      if(m){ if(codes.has(m[1])) names[m[1]] = stripTags(val).trim(); continue; }
      const k = /^Item\/Skills\/(\d+)(?:\/(\w+))?$/.exec(key);
      if(!k) continue;
      if(k[2] === 'Name' || (!k[2] && !abName.has(k[1]))) abName.set(k[1], stripTags(val).trim());
      else if(k[2] && /아군/.test(val)) abAlly.add(k[1]);
    }
    supportAbilities = [...new Set([...abAlly].map(c => abName.get(c)).filter(Boolean))].sort();
    log(`  한국어 이름: ${Object.keys(names).length}개 · 서포터 능력: ${supportAbilities.length}개`);
    if(!Object.keys(names).length) throw new Error('언어 파일에서 아이템 이름을 찾지 못했어요');
  }

  // 5. abilities + prices from config/
  const abilities = buildAbilities(abilitiesSrc, tables, names);
  const prices = {};
  for(const [k, v] of Object.entries(pricesSrc || {})) if(Number(v) > 0) prices[k] = Number(v);
  log(`  능력 정보: 아이템 ${Object.keys(abilities).length}개 · 재료 가격 ${Object.keys(prices).length}개`);

  const content = { prices, tables, names, abilities, supportAbilities, supportOverrides };
  const contentHash = sha(JSON.stringify(content));
  const changed = !prev || prevSrc.contentHash !== contentHash;
  // game data (tables + names) vs. our own settings (abilities, prices): only the first counts as a game data change
  const dataHash = gameDataHash(tables, names);
  const prevDataHash = prev ? (prevSrc.dataHash || gameDataHash(prev.tables, prev.names)) : null;
  const dataChanged = !!prev && prevDataHash !== dataHash;
  const game = {
    format: 'er-sim-public', version: VERSION,
    updatedAt: changed ? now : prev.updatedAt,
    checkedAt: now,
    firstBuiltAt: prev ? (prev.firstBuiltAt || prev.updatedAt || now) : now,
    dataChangedAt: dataChanged ? now : (prev && prev.dataChangedAt ? prev.dataChangedAt : null),
    source: { tableHash, l10nId, inputs, contentHash, dataHash },
    ...content,
  };

  // 6. key check happens inside save() before anything is written
  const size = await save(game);
  log(`${!prev ? '처음 만들었어요' : dataChanged ? '게임 데이터가 바뀌어서 저장했어요' : changed ? '설정이 바뀌어서 저장했어요' : '게임 데이터는 같고 확인 정보만 바꿨어요'}: site/data/game.json (${Math.round(size / 1024)}KB, API 호출 ${calls}번)`);
}

main().catch(e => fail(e.message));
