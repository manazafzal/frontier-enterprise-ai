// Offline lockfile and declared-dependency verification. No installs, no network, no secrets.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const specifications = {
  'frontier-enterprise-ai': {
    npm: ['.', 'studies/decision-register-v3/model-run'],
    python: ['evidence/phase5/agentdojo/requirements.txt', 'studies/release-v4/requirements.txt'],
  },
  'enterprise-ai-systems-lab': {
    npm: ['architecture/three-plane-reference'],
    python: ['products-host-stage/requirements.txt', 'products-stage/incident-atlas/v3/requirements.txt'],
  },
  'last-review-slot': { npm: ['v3'], python: [] },
};
const exactVersion = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const exactPython = /^[A-Za-z0-9_.-]+(?:\[[A-Za-z0-9_,.-]+\])?==[A-Za-z0-9.+!_-]+$/;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => readFileSync(file);
const json = file => JSON.parse(read(file));
const errors = [];
const results = [];

function npmContract(root, relative) {
  const directory = resolve(root, relative);
  const manifestPath = resolve(directory, 'package.json');
  const lockPath = resolve(directory, 'package-lock.json');
  const manifest = json(manifestPath);
  const lock = json(lockPath);
  if (lock.lockfileVersion !== 3 || !lock.packages?.['']) {
    throw Error('Expected npm lock v3 with root entry');
  }
  const rootRecord = lock.packages[''];
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const declared = manifest[section] ?? {};
    const recorded = rootRecord[section] ?? {};
    const names = [...new Set([...Object.keys(declared), ...Object.keys(recorded)])].sort();
    for (const name of names) {
      if (declared[name] !== recorded[name] || !exactVersion.test(declared[name] ?? '')) {
        throw Error('Direct declaration is not exact and equal to lock: ' + section + '/' + name);
      }
      if (lock.packages['node_modules/' + name]?.version !== declared[name]) {
        throw Error('Direct dependency version differs from locked version: ' + name);
      }
    }
  }
  const entries = Object.entries(lock.packages).filter(([key]) => key);
  if (!entries.length) throw Error('Empty lockfile');
  const declaredLicenses = {};
  for (const [name, pkg] of entries) {
    if (typeof pkg.integrity !== 'string' || !/^sha(?:256|384|512)-[A-Za-z0-9+/=]+$/.test(pkg.integrity)) {
      throw Error('Package integrity missing or invalid: ' + name);
    }
    if (typeof pkg.license !== 'string' || !pkg.license.trim()) {
      throw Error('Declared dependency licence metadata missing: ' + name);
    }
    declaredLicenses[pkg.license] = (declaredLicenses[pkg.license] ?? 0) + 1;
  }
  return {
    manifest: relative + '/package.json',
    lock: relative + '/package-lock.json',
    lockSha256: sha(read(lockPath)),
    lockedPackageEntries: entries.length,
    declaredLicenses,
    use: relative.endsWith('/model-run') ? 'HISTORICAL_OFFLINE_ONLY' : 'CORE_VERIFICATION',
  };
}

function pythonContract(root, relative) {
  const contents = read(resolve(root, relative));
  const direct = contents.toString('utf8').split(/\r?\n/).map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  if (!direct.length || direct.some(line => !exactPython.test(line))) {
    throw Error('A direct Python requirement is missing an exact version');
  }
  return {
    requirements: relative,
    sha256: sha(contents),
    directPins: direct.length,
    transitiveLock: 'NOT_ESTABLISHED',
  };
}

const defaultRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const supplied = process.argv.slice(2);
const roots = supplied.length ? supplied.map(value => {
  const separator = value.indexOf('=');
  if (separator < 0) return { name: basename(resolve(value)), root: resolve(value) };
  return { name: value.slice(0, separator), root: resolve(value.slice(separator + 1)) };
}) : [{ name: 'frontier-enterprise-ai', root: defaultRoot }];
const names = new Set();
for (const { root, name } of roots) {
  const specification = specifications[name];
  if (!specification) {
    errors.push({ repository: name, reason: 'Unknown repository; no files silently skipped' });
    continue;
  }
  if (names.has(name)) {
    errors.push({ repository: name, reason: 'Duplicate repository' });
    continue;
  }
  names.add(name);
  const result = {
    repository: name, npm: [], python: [],
    ownLicense: ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].some(file => existsSync(resolve(root, file)))
      ? 'DECLARATION_FOUND_REVIEW_REQUIRED' : existsSync(resolve(root, 'RIGHTS.md'))
        ? 'RIGHTS_NOTICE_FOUND_REVIEW_REQUIRED' : 'NOT_DECLARED_OWNER_DECISION',
  };
  for (const relative of specification.npm) {
    try { result.npm.push(npmContract(root, relative)); }
    catch (error) { errors.push({ repository: name, manifest: relative, reason: error.message }); }
  }
  for (const relative of specification.python) {
    try { result.python.push(pythonContract(root, relative)); }
    catch (error) { errors.push({ repository: name, manifest: relative, reason: error.message }); }
  }
  results.push(result);
}
console.log(JSON.stringify({
  scope: 'Declared direct pins, lock integrity metadata and licence inventory; not security certification',
  status: errors.length ? 'FAIL' : 'PASS',
  results,
  errors,
}, null, 2));
process.exitCode = errors.length ? 1 : 0;
