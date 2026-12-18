import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

assert.ok(process.env.RENOVATE_MODULE_ROOT, 'Set RENOVATE_MODULE_ROOT to the installed renovate/dist directory');
const root = pathToFileURL(`${process.env.RENOVATE_MODULE_ROOT}/`);
const load = (path) => import(new URL(path, root));
const { applyPackageRules } = await load('util/package-rules/index.js');
const { mergeChildConfig } = await load('config/utils.js');
const { api: RegexApi } = await load('modules/versioning/regex/index.js');
const { api: dockerApi } = await load('modules/versioning/docker/index.js');
const { api: nodeApi } = await load('modules/versioning/node/index.js');
const { api: looseApi } = await load('modules/versioning/loose/index.js');
const { filterVersions } = await load('workers/repository/process/lookup/filter.js');
const { applyDatasourceFilters } = await load('modules/datasource/index.js');
const { presets: workarounds } = await load('config/presets/internal/workarounds.preset.js');
const { presets: defaults } = await load('config/presets/internal/default.preset.js');
const { resolveRangeStrategy } = await load('workers/repository/process/lookup/range-strategy.js');
const { resolveCurrentVersion } = await load('workers/repository/process/lookup/current.js');
const { matchVersionCompatibility, restoreVersionCompatibility } = await load('workers/repository/process/lookup/version-compatibility.js');
const defaultPreset = JSON.parse(readFileSync(new URL('../renovate-presets/default.json5', import.meta.url), 'utf8'));
const dhiPreset = JSON.parse(readFileSync(new URL('../renovate-presets/dhi.json5', import.meta.url), 'utf8'));
const preset = mergeChildConfig(dhiPreset, defaultPreset);
const JSON5 = createRequire(root)('json5');
const automerge = JSON5.parse(readFileSync(new URL('../renovate-presets/automerge.json5', import.meta.url), 'utf8'));
const targets = JSON.parse(readFileSync(new URL('./dhi-target-tags.json', import.meta.url), 'utf8'));
const javaRegistryTags = JSON.parse(readFileSync(new URL('./dhi-java-registry-tags.json', import.meta.url), 'utf8')).tags;
const dhiRules = preset.packageRules.filter((rule) => rule.matchPackageNames?.some((name) => name.startsWith('dhi.io/')));

async function resolve(reference, extra = {}) {
  const [packageName, currentValue] = reference.split(':');
  const config = await applyPackageRules({
    packageName, depName: packageName, currentValue, datasource: 'docker', manager: 'dockerfile', versioning: 'docker', ...extra,
    packageRules: [...defaults.pinAllExceptPeerDependencies.packageRules, ...workarounds.nodeDockerVersioning.packageRules, ...preset.packageRules],
  });
  const split = matchVersionCompatibility(config);
  config.currentCompatibility = split?.currentCompatibility;
  const api = config.versioning.startsWith('regex:') ? new RegexApi(config.versioning.slice(6)) : config.versioning === 'node' ? nodeApi : config.versioning === 'loose' ? looseApi : dockerApi;
  return { config, api, compareValue: split?.compareValue ?? currentValue, variant: split?.currentCompatibility };
}

test('the default inherits the DHI preset after its other presets', () => {
  assert.equal(dhiRules.length, 4);
  assert.equal(defaultPreset.extends.at(-1), 'local>leanix/.github//renovate-presets/dhi.json5');
  assert.deepEqual(dhiPreset.packageRules, dhiRules);
  assert.deepEqual(preset.packageRules.slice(0, 4), dhiRules);
  assert.equal(defaultPreset.packageRules.some((rule) => rule.matchPackageNames?.some((name) => name.startsWith('dhi.io/'))), false);
  assert.deepEqual(dhiRules[0].matchPackageNames, ['dhi.io/**']);
  assert.equal(dhiRules[0].rangeStrategy, 'replace');
  for (const rule of dhiRules) {
    assert.deepEqual(rule.matchDatasources, ['docker']);
  }
  for (const rule of dhiRules.slice(1)) {
    assert.ok(rule.versionCompatibility);
    assert.ok(rule.versioning.startsWith('regex:') || rule.versioning === 'loose');
  }
});

for (const variant of ['', '-dev']) {
  test(`updates Node when its current DHI tag is missing${variant}`, async () => {
    const current = `24.23.0-0-debian13${variant}`;
    const next = `24.24.0-1-debian13${variant}`;
    const currentDigest = `sha256:${'a'.repeat(64)}`;
    const newDigest = `sha256:${'b'.repeat(64)}`;
    const a = await resolve(`dhi.io/node:${current}`, { currentDigest });
    const releases = applyDatasourceFilters({ releases: [{ version: next }] }, a.config).releases;
    assert.ok(!releases.some(({ version }) => version === a.compareValue));
    assert.equal(resolveCurrentVersion(a.compareValue, undefined, a.api, 'pin', undefined, releases), undefined);
    const strategy = resolveRangeStrategy(a.config);
    assert.equal(strategy, 'replace');
    const currentVersion = resolveCurrentVersion(a.compareValue, undefined, a.api, strategy, undefined, releases);
    assert.equal(currentVersion, a.compareValue);
    const eligible = filterVersions(a.config, currentVersion, undefined, releases, a.api).filter(({ version }) => a.api.isCompatible(version, a.compareValue));
    assert.equal(eligible.length, 1);
    const updates = [{ newValue: eligible[0].version, newDigest }];
    restoreVersionCompatibility(a.config, a.compareValue, updates);
    assert.equal(updates[0].newValue, next);
    assert.equal(updates[0].newDigest, newDigest);
    assert.equal(a.config.currentDigest, currentDigest);
  });
}

test('replacement strategy applies to DHI tags outside the versioning patterns', async () => {
  const { config } = await resolve('dhi.io/new-product:1.2.3-dev');
  assert.equal(config.rangeStrategy, 'replace');
});

test('other Docker registries retain inherited version pinning', async () => {
  const { config } = await resolve('node:24.23.0');
  assert.equal(config.rangeStrategy, 'pin');
});

test('the DHI rule does not change npm version pinning', async () => {
  const config = await applyPackageRules({
    depName: 'dhi.io/node', packageName: 'dhi.io/node', currentValue: '1.2.3', datasource: 'npm',
    packageRules: [...defaults.pinAllExceptPeerDependencies.packageRules, ...preset.packageRules],
  });
  assert.equal(config.rangeStrategy, 'pin');
});

for (const target of targets) {
  test(`parses migration target ${target}`, async () => {
    const { api, compareValue } = await resolve(target);
    assert.ok(api.isValid(compareValue), `Invalid comparison value ${compareValue}`);
  });
}

for (const target of javaRegistryTags) {
  test(`accepts extended Java version from DHI: ${target}`, async () => {
    const { config, api, compareValue } = await resolve(target);
    assert.equal(config.versioning, 'loose');
    assert.ok(api.isValid(compareValue));
    assert.ok(config.allowedVersions);
  });
}

for (const [current, update] of [
  ['node:24.23.0-0-debian13-dev', '24.23.0-1-debian13-dev'],
  ['node:24.23.0-10-debian13-dev', '24.23.0-0-debian14-dev'],
  ['node:24.22.0-10-alpine3.24-dev', '24.22.0-0-alpine3.25-dev'],
  ['node:24.22.0-alpine3.24', '24.22.1-alpine3.25'],
  ['golang:1.27.5-alpine3.24-fips', '1.27.5-alpine3.25-fips'],
  ['python:3.15.3-debian13-dev', '3.15.3-debian14-dev'],
  ['postgres:18.7-debian13-dev', '18.7-debian14-dev'],
  ['deno:2.9.9-debian13-dev', '2.9.10-debian14-dev'],
  ['alpine-base:3.24-alpine3.24-fips', '3.25-alpine3.25-fips'],
  ['sapmachine:21.0.13.1-debian13', '21.0.13.2-debian13'],
  ['sapmachine:21.0.13.1-jdk-debian13-dev', '21.0.13.1-jdk-debian14-dev'],
  ['sapmachine:21.0.13.1-jdk-debian13-fips-dev', '21.0.13.1-jdk-debian14-fips-dev'],
  ['eclipse-temurin:25.0.5.8-alpine3.24', '25.0.5.10-alpine3.24'],
  ['eclipse-temurin:25.0.5.8-alpine3.24', '25.0.5.8-alpine3.25'],
  ['eclipse-temurin:25.0.5.8-jdk-alpine3.24-dev', '25.0.5.8-jdk-alpine3.25-dev'],
  ['eclipse-temurin:25.0.5.8.1.2-alpine3.23', '25.0.5.8.1.2-alpine3.24'],
  ['eclipse-temurin:25.0.5.8.1.2-jdk-alpine3.23-dev', '25.0.5.8.1.2-jdk-alpine3.24-dev'],
  ['eclipse-temurin:25.0.5.8.1.2-alpine3.24', '25.0.5.8.1.3-alpine3.24'],
  ['eclipse-temurin:25.0.5.8.1.2-alpine3.24', '25.0.5.8.2.0-alpine3.24'],
  ['eclipse-temurin:25.0.5.8.1.2-alpine3.24', '25.0.5.10.0.0-alpine3.24'],
  ['eclipse-temurin:27.0.1.1.4-alpine3.23-fips', '27.0.1.1.4-alpine3.24-fips'],
  ['debian-base:trixie-debian13-dev', 'forky-debian14-dev'],
  ['static:20250419-debian13', '20250420-debian14'],
  ['new-product:1.2.3-debian13-dev', '1.2.3-debian14-dev'],
  ['new-product:1.2.3-alpine3.24', '1.2.3-alpine3.25'],
]) {
  test(`orders and reconstructs ${current} -> ${update}`, async () => {
    const product = current.split(':')[0];
    const a = await resolve(`dhi.io/${current}`);
    const b = await resolve(`dhi.io/${product}:${update}`);
    assert.equal(a.variant, b.variant);
    assert.ok(a.api.isCompatible(b.compareValue, a.compareValue));
    assert.ok(a.api.isGreaterThan(b.compareValue, a.compareValue));
    const releases = applyDatasourceFilters({ releases: [{ version: update }] }, a.config).releases;
    assert.equal(filterVersions(a.config, a.compareValue, null, releases, a.api).length, 1);
    assert.ok(!a.api.isGreaterThan(a.compareValue, b.compareValue));
    const updates = [{ newValue: b.compareValue }];
    restoreVersionCompatibility(a.config, a.compareValue, updates);
    assert.equal(updates[0].newValue, update);
  });
}

for (const [current, other] of [
  ['node:24.23.0-0-debian13', '24.23.0-0-debian14-dev'],
  ['node:24.23.0-0-debian13', '24.23.0-alpine3.24'],
  ['golang:1.27.5-alpine3.24-dev', '1.27.5-debian14-dev'],
  ['python:3.15.3-alpine3.24-dev', '3.15.3-alpine3.25'],
  ['node:24.23.0-alpine3.24', '24.23.0-alpine4.0'],
  ['node:24.23.0-debian13-dev', '24.23.0-debian14-sfw-dev'],
  ['golang:1.27.5-alpine3.24-fips', '1.27.5-alpine3.25'],
  ['sapmachine:21.0.13.1-jdk-debian13-dev', '21.0.13.1-debian14-dev'],
  ['sapmachine:21.0.13.1-debian13', '21.0.13.1-alpine3.25'],
  ['eclipse-temurin:25.0.5.8-alpine3.24', '25.0.5.8-alpine4.0'],
  ['eclipse-temurin:25.0.5.8-jdk-alpine3.24-dev', '25.0.5.8-alpine3.25-dev'],
  ['eclipse-temurin:25.0.5.8.1.2-alpine3.23', '25.0.5.8.1.2-debian14'],
  ['eclipse-temurin:25.0.5.8.1.2-jdk-alpine3.23-dev', '25.0.5.8.1.2-alpine3.24-dev'],
  ['eclipse-temurin:25.0.5.8.1.2-alpine3.23-fips', '25.0.5.8.1.2-alpine3.24'],
  ['eclipse-temurin:25.0.5.8.1.2-alpine3.23', '25.0.5.8.1.2-alpine4.0'],
  ['debian-base:trixie-debian13', 'forky-debian14-dev'],
]) {
  test(`keeps variants separate: ${current} and ${other}`, async () => {
    const product = current.split(':')[0];
    const a = await resolve(`dhi.io/${current}`);
    const b = await resolve(`dhi.io/${product}:${other}`);
    const releases = applyDatasourceFilters({ releases: [{ version: other }] }, a.config).releases;
    const filtered = filterVersions(a.config, a.compareValue, null, releases, a.api).filter(({ version }) => a.api.isCompatible(version, a.compareValue));
    assert.equal(filtered.length, 0);
  });
}

test('qualified Node tags override the inherited workaround', async () => {
  const { config, compareValue } = await resolve('dhi.io/node:24.23.0-0-debian13-dev');
  assert.ok(config.versioning.startsWith('regex:'));
  assert.equal(compareValue, '24.23.0-0-debian13');
});

for (const reference of ['dhi.io/node:24', 'dhi.io/node:26.13.1', 'dhi.io/node:24-alpine', 'dhi.io/airflow:3.3.2-python3.13-debian13']) {
  test(`retains inherited versioning for ${reference}`, async () => {
    const { config } = await resolve(reference);
    assert.equal(config.versioning, reference.startsWith('dhi.io/node:') ? 'node' : 'docker');
  });
}

test('shared DHI rules do not change other registries', async () => {
  const { config } = await resolve('example.com/new-product:1.2.3-debian13-dev');
  assert.equal(config.versioning, 'docker');
  assert.equal(config.versionCompatibility, undefined);
});

for (const [current, update] of [
  ['node:24.23.0-0-debian13-dev', '26.13.1-0-debian13-dev'],
  ['sapmachine:21.0.13.1-debian13', '25.0.5.1-debian13'],
  ['eclipse-temurin:25.0.5.8.1.2-alpine3.24', '27.0.1.1.4-alpine3.24'],
  ['golang:1.27.5-alpine3.24-dev', '2.0.0-alpine3.24-dev'],
]) {
  test(`major settings survive later DHI versioning rules for ${current}`, async () => {
    const product = current.split(':')[0];
    const a = await resolve(`dhi.io/${current}`);
    const b = await resolve(`dhi.io/${product}:${update}`);
    assert.ok(b.api.getMajor(b.compareValue) > a.api.getMajor(a.compareValue));
    for (const packageRules of [
      [...preset.packageRules, ...automerge.packageRules],
      [...automerge.packageRules, ...preset.packageRules],
    ]) {
      const config = await applyPackageRules({ ...a.config, updateType: 'major', packageRules });
      assert.deepEqual(config.labels, ['major version update']);
      assert.equal(config.automerge, false);
      assert.equal(config.versioning, a.config.versioning);
      assert.equal(config.versionCompatibility, a.config.versionCompatibility);
      assert.notEqual(config.enabled, false);
    }
  });
}

test('direct DHI tags include an eligible six-part Alpine distribution upgrade', async () => {
  const a = await resolve('dhi.io/eclipse-temurin:25.0.5.8.1.2-alpine3.23');
  const rawReleases = javaRegistryTags.filter((tag) => tag.startsWith('dhi.io/eclipse-temurin:')).map((tag) => ({ version: tag.split(':')[1] }));
  const releases = applyDatasourceFilters({ releases: rawReleases }, a.config).releases;
  const eligible = filterVersions(a.config, a.compareValue, null, releases, a.api);
  assert.ok(eligible.some(({ version }) => version === '25.0.5.8.1.2-alpine3.24'));
  const updates = [{ newValue: '25.0.5.8.1.2-alpine3.24' }];
  restoreVersionCompatibility(a.config, a.compareValue, updates);
  assert.equal(updates[0].newValue, '25.0.5.8.1.2-alpine3.24');
});
