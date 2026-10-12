import patterns from './patterns.mjs';
import connection from './connection-string.mjs';
import assignment from './assignment.mjs';
import entropy from './entropy.mjs';

export const extraRules = [...patterns, ...connection, ...assignment, ...entropy];
