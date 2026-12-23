const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('public/admin.html', 'utf8');
const js = fs.readFileSync('public/admin.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const sql = fs.readFileSync('docs/vendas-caixa-schema-review.sql', 'utf8');

const ids = new Set([...html.matchAll(/\\bid="([^"]+)"/g)].map(m => m[1]));
const refs = [...js.matchAll(/getElementById\\('([^']+)'\\)/g)].map(m => m[1]);
const missing = [...new Set(refs.filter(id => !ids.has(id)))];
assert.deepEqual(missing, [], 'O JavaScript referencia IDs inexistentes no HTML.');

for (const route of [
  "pathname === '/api/vendas' && req.method === 'GET'",
  "pathname === '/api/vendas' && req.method === 'POST'",
  "pathname === '/api/vendas/historicas' && req.method === 'POST'",
  "pathname === '/api/caixa' && req.method === 'GET'",
  "pathname === '/api/caixa' && req.method === 'POST'",
  "record_sale_payment"
]) assert.ok(server.includes(route), 'Rota/integração ausente: ' + route);

const functions = [...sql.matchAll(/create or replace function public\\.([a-z_]+)/g)].map(m => m[1]);
assert.deepEqual(functions.sort(), [
  'create_cash_movement',
  'create_historical_sale',
  'create_store_sale',
  'record_sale_payment'
].sort(), 'Conjunto de funções SQL inesperado.');
assert.equal((sql.match(/\\$fn\\$/g) || []).length, functions.length * 2, 'Delimitadores PL/pgSQL desequilibrados.');
assert.equal((sql.match(/\\$migration\\$/g) || []).length, 2, 'Bloco DO mal delimitado.');
assert.equal((sql.match(/revoke all on function public\\./g) || []).length, functions.length, 'Faltam revogações de EXECUTE.');
assert.equal((sql.match(/grant execute on function public\\./g) || []).length, functions.length, 'Faltam grants para service_role.');
assert.match(sql, /record_origin <> 'historica' or stock_already_accounted = true/);
assert.match(sql, /stock_movements[\\s\\S]*?'sale_out'/);
assert.match(sql, /where product_id = v_item\\.product_id and warehouse_id = v_warehouse/);
assert.match(sql, /for update/i);
assert.match(sql, /\\bcommit;\\s*$/);
console.log('Validação estática STELANES Vendas/Caixa: OK');
