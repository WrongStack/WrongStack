#!/usr/bin/env bun
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const LOCALES_ROOT = path.resolve('packages/webui/src/i18n/locales');
const REFERENCE_LOCALE = 'en';

function flattenLeafEntries(value, prefix = '', entries = new Map()) {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flattenLeafEntries(child, prefix ? `${prefix}.${key}` : key, entries);
    }
  } else {
    entries.set(prefix, value);
  }
  return entries;
}

function extractPlaceholders(value) {
  if (typeof value !== 'string') return [];
  const names = new Set();
  for (const match of value.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)) {
    names.add(match[1]);
  }
  return [...names].sort();
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

const localeEntries = await readdir(LOCALES_ROOT, { withFileTypes: true });
const locales = localeEntries
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

if (!locales.includes(REFERENCE_LOCALE)) {
  throw new Error(`reference locale "${REFERENCE_LOCALE}" was not found in ${LOCALES_ROOT}`);
}

const referenceDir = path.join(LOCALES_ROOT, REFERENCE_LOCALE);
const referenceFiles = (await readdir(referenceDir))
  .filter((file) => file.endsWith('.json'))
  .sort();
const referenceFileSet = new Set(referenceFiles);
const findings = [];

for (const locale of locales) {
  if (locale === REFERENCE_LOCALE) continue;
  const localeDir = path.join(LOCALES_ROOT, locale);
  const localeFiles = (await readdir(localeDir)).filter((file) => file.endsWith('.json')).sort();
  const localeFileSet = new Set(localeFiles);

  for (const file of referenceFiles) {
    if (!localeFileSet.has(file)) {
      findings.push(`${locale}/${file}: missing file`);
      continue;
    }

    const referenceEntries = flattenLeafEntries(await readJson(path.join(referenceDir, file)));
    const localeEntries = flattenLeafEntries(await readJson(path.join(localeDir, file)));
    const missing = [...referenceEntries.keys()].filter((key) => !localeEntries.has(key));
    const extra = [...localeEntries.keys()].filter((key) => !referenceEntries.has(key));
    if (missing.length > 0) findings.push(`${locale}/${file}: missing ${missing.join(', ')}`);
    if (extra.length > 0) findings.push(`${locale}/${file}: extra ${extra.join(', ')}`);

    for (const [key, refVal] of referenceEntries) {
      if (!localeEntries.has(key)) continue;
      const refPlaceholders = extractPlaceholders(refVal);
      const locPlaceholders = extractPlaceholders(localeEntries.get(key));
      const allowOmittedCount = key.endsWith('_one');
      const missingPh = refPlaceholders.filter(
        (ph) => !locPlaceholders.includes(ph) && !(allowOmittedCount && ph === 'count'),
      );
      const extraPh = locPlaceholders.filter((ph) => !refPlaceholders.includes(ph));
      if (missingPh.length > 0 || extraPh.length > 0) {
        findings.push(
          `${locale}/${file}:${key}: placeholder mismatch (en=[${refPlaceholders.join(', ')}], ${locale}=[${locPlaceholders.join(', ')}])`,
        );
      }
    }
  }

  for (const file of localeFiles) {
    if (!referenceFileSet.has(file)) findings.push(`${locale}/${file}: extra file`);
  }
}

if (findings.length > 0) {
  console.error(`[i18n] ${findings.length} locale completeness problem(s):`);
  for (const finding of findings) console.error(`  ${finding}`);
  process.exit(1);
}

console.log(`[i18n] ${locales.length} locales match ${referenceFiles.length} English namespaces.`);
