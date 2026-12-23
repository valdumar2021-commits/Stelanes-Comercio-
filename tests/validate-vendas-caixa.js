const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('public/admin.html', 'utf8');
const js = fs.readFileSync('public/admin.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const sql = fs.readFileSync('docs/vendas-caixa-schema-review.sql', 'utf8');

const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
const refs = [...js.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]);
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

const functions = [...sql.matchAll(/create or replace function public\.([a-z_]+)/g)].map(m => m[1]);
assert.deepEqual(functions.sort(), [
  'create_cash_movement',
  'create_historical_sale',
  'create_store_sale',
  'record_sale_payment',
  'set_store_order_status'
].sort(), 'Conjunto de funções SQL inesperado.');
assert.equal((sql.match(/\$fn\$/g) || []).length, functions.length * 2, 'Delimitadores PL/pgSQL desequilibrados.');
assert.equal((sql.match(/\$migration\$/g) || []).length, 2, 'Bloco DO mal delimitado.');
assert.equal((sql.match(/revoke all on function public\./g) || []).length, functions.length + 3, 'Faltam revogações de EXECUTE para RPCs e funções auxiliares.');
assert.equal((sql.match(/grant execute on function public\./g) || []).length, functions.length + 1, 'Faltam grants para service_role.');
assert.match(sql, /grant execute on function public\.current_app_role\(\) to authenticated;/i, 'current_app_role deve continuar disponível às políticas RLS autenticadas.');
assert.match(sql, /record_origin <> 'historica' or stock_already_accounted = true/);
assert.match(sql, /stock_movements[\s\S]*?'sale_out'/);
assert.match(sql, /where product_id = v_item\.product_id and warehouse_id = v_warehouse/);
assert.match(sql, /for update/i);
assert.match(sql, /\bcommit;\s*$/);


// Contratos entre o backend e os argumentos esperados pelas funções SQL.
for (const field of ['warehouse_id','sale_date','amount_paid','payment_method','notes','items']) {
  assert.ok(fServerPayload(field), 'Campo da venda normal ausente no backend: ' + field);
}
function fServerPayload(field) {
  return new RegExp('\\b' + field + '\\s*:').test(server);
}
for (const field of ['received_amount','sale_date','payment_method','notes','items']) {
  assert.ok(server.includes(field + ':'), 'Campo da venda histórica ausente no backend: ' + field);
  assert.ok(field === 'items' ? sql.includes("p_payload->'items'") : sql.includes("p_payload->>'" + field + "'"), 'Campo da venda histórica ausente no SQL: ' + field);
}
for (const field of ['sale_id','amount','movement_date','description']) {
  assert.ok(sql.includes("p_payload->>'" + field + "'"), 'Campo de recebimento ausente no SQL: ' + field);
}
for (const field of ['movement_type','category','amount','payment_method','movement_date','description']) {
  assert.ok(sql.includes("p_payload->>'" + field + "'"), 'Campo de caixa ausente no SQL: ' + field);
}
assert.match(sql, /security definer/gi);
assert.ok(js.includes('localStorage.setItem(nome, JSON.stringify(registo))'), 'A chave e a impressão devem sobreviver a recarregamentos.');
assert.ok(js.includes('localStorage.removeItem'), 'A chave deve ser removida após sucesso.');
assert.equal(js.split('request_key:chaveOperacao(').length - 1, 4, 'Os quatro formulários devem enviar a chave.');
assert.ok(sql.includes('create table if not exists public.operation_requests'));
assert.equal(sql.split('pg_advisory_xact_lock(').length - 1, 4, 'As quatro operações devem bloquear a chave idempotente.');
assert.equal(sql.split('insert into public.operation_requests(').length - 1, 4, 'As quatro operações devem guardar a resposta.');
assert.equal(server.split('request_key:exigirChaveOperacao(body)').length - 1, 4, 'O backend deve encaminhar as quatro chaves.');
assert.ok(js.includes('crypto.randomUUID()'), 'O painel deve gerar chaves únicas.');
assert.ok(js.includes('registo.impressao !== impressao'), 'A chave deve detectar dados alterados.');
assert.ok(js.includes('window.confirm('), 'A renovação de chave após uma tentativa incerta exige confirmação explícita.');
assert.equal(js.split('concluirOperacao(').length - 1, 5, 'Os quatro formulários devem renovar a chave após sucesso.');

console.log('Validação estática STELANES Vendas/Caixa: OK');
