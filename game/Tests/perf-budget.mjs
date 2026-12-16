// Draw calls, triangles and programs per preset stay inside Tools/perf-budgets.js.
//   node Tests/perf-budget.mjs <bench.json from Tools/perf-bench.mjs>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {overBudget} from '../Tools/perf-budgets.js';
const bench=JSON.parse(fs.readFileSync(process.argv[2]??'.scratch/perf/r1.json','utf8'));
const over=overBudget(bench);
assert.deepEqual(over,[],'over budget:\n'+over.join('\n'));
console.log('PASS render budgets: '+bench.results.filter(r=>!r.failed).map(r=>r.tier+' '+r.spot).join(', '));
