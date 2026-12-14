#!/usr/bin/env node
/**
 * Vérification légère sans dépendance : syntaxe JS + JSON valides.
 * Remplaçable plus tard par ESLint/Prettier sans changer la commande npm.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const IGNORED = new Set(['node_modules', '.git', '.vercel', 'coverage']);

function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        if (IGNORED.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walk(full));
        else files.push(full);
    }
    return files;
}

const files = walk(ROOT);
const jsFiles = files.filter((file) => file.endsWith('.js'));
const jsonFiles = files.filter((file) => file.endsWith('.json') && !file.endsWith('package-lock.json'));
let errors = 0;

for (const file of jsFiles) {
    try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (error) {
        errors += 1;
        console.error(`✗ Syntaxe: ${path.relative(ROOT, file)}`);
        console.error(error.stderr ? error.stderr.toString() : error.message);
    }
}

for (const file of jsonFiles) {
    try {
        JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
        errors += 1;
        console.error(`✗ JSON: ${path.relative(ROOT, file)} — ${error.message}`);
    }
}

if (errors) {
    console.error(`\n${errors} erreur(s) détectée(s).`);
    process.exit(1);
}

console.log(`✅ ${jsFiles.length} fichier(s) JS et ${jsonFiles.length} fichier(s) JSON valides.`);
