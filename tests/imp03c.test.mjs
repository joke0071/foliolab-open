import test from 'node:test';
import {cases} from './imp03c/catalog.mjs';
import {open} from './imp03c/status.mjs';

// Open cases always run in the separate, deliberately failing regression command.
for(const {name,check} of cases.values()){
 if(!open.has(name))test('IMP03c '+name,check);
}
