/**
 * STELANES — servidor da loja.
 * SUPABASE_URL e SUPABASE_SECRET_KEY são obrigatórias para activar a API ligada à BD.
 * A chave secreta fica exclusivamente no ambiente do servidor (Render).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const url = require('url');

const PORT = process.env.PORT || 3000;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const SUPABASE_READY = Boolean(SUPABASE_URL && SUPABASE_SECRET_KEY);

if (!ADMIN_TOKEN) throw new Error('ADMIN_TOKEN não configurado.');

const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const LOJA_FILE = path.join(DATA_DIR, 'loja.json');

function lerJSON(ficheiro, valorPadrao) {
  try { return JSON.parse(fs.readFileSync(ficheiro, 'utf-8')); }
  catch { return valorPadrao; }
}
function escreverJSON(ficheiro, dados) {
  fs.writeFileSync(ficheiro, JSON.stringify(dados, null, 2), 'utf-8');
}
function novoId() { return crypto.randomBytes(6).toString('hex'); }
function exigirChaveOperacao(body) {
  const chave = body && body.request_key;
  if (typeof chave !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(chave)) {
    const erro = new Error('Chave da operação inválida. Actualize a página e tente novamente.');
    erro.status = 400;
    throw erro;
  }
  return chave;
}

function enviarJSON(res, status, corpo) {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(texto),
    'Cache-Control': 'no-store'
  });
  res.end(texto);
}
function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let tamanho = 0;
    req.on('data', chunk => {
      tamanho += chunk.length;
      if (tamanho > 2 * 1024 * 1024) {
        reject(new Error('Corpo demasiado grande'));
        req.destroy();
      } else partes.push(chunk);
    });
    req.on('end', () => {
      if (!partes.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(partes).toString('utf8'))); }
      catch { reject(new Error('JSON inválido')); }
    });
    req.on('error', reject);
  });
}
// Sessões administrativas mantidas no servidor; o navegador recebe apenas cookie HttpOnly.
const SESSOES_ADMIN = new Map();
const COOKIE_ADMIN = 'stelanes_admin_session';
const DURACAO_SESSAO_MS = 7 * 24 * 60 * 60 * 1000;

function lerCookies(req) {
  const texto = req.headers.cookie || '';
  return Object.fromEntries(texto.split(';').map(parte => {
    const indice = parte.indexOf('=');
    return indice < 0 ? ['', ''] : [parte.slice(0, indice).trim(), decodeURIComponent(parte.slice(indice + 1).trim())];
  }).filter(([chave]) => chave));
}
function obterSessao(req) {
  const id = lerCookies(req)[COOKIE_ADMIN];
  if (!id) return null;
  const sessao = SESSOES_ADMIN.get(id);
  if (!sessao) return null;
  if (sessao.expiraEm && sessao.expiraEm <= Date.now()) {
    SESSOES_ADMIN.delete(id);
    return null;
  }
  return { id, sessao };
}
function autenticado(req) {
  return Boolean(obterSessao(req));
}
function compararToken(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function definirCookieSessao(res, id, lembrar) {
  const duracao = lembrar ? `; Max-Age=${Math.floor(DURACAO_SESSAO_MS / 1000)}` : '';
  res.setHeader('Set-Cookie', `${COOKIE_ADMIN}=${encodeURIComponent(id)}; Path=/; HttpOnly; Secure; SameSite=Lax${duracao}`);
}
function limparCookieSessao(res) {
  res.setHeader('Set-Cookie', `${COOKIE_ADMIN}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
}
async function supabase(pathname, options = {}) {
  if (!SUPABASE_READY) throw new Error('A integração Supabase ainda não está configurada no servidor.');
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${pathname}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const body = await response.text();
  let data = null;
  try { data = body ? JSON.parse(body) : null; } catch { data = body; }
  if (!response.ok) {
    const detalhe = Array.isArray(data) ? data[0] : data;
    const err = new Error(detalhe?.message || detalhe?.details || detalhe?.hint || (typeof detalhe === 'string' ? detalhe : '') || 'Erro na base de dados');
    err.status = response.status;
    throw err;
  }
  return data;
}

const MIME = {
  '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.js':'application/javascript; charset=utf-8','.json':'application/json; charset=utf-8',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp',
  '.svg':'image/svg+xml','.ico':'image/x-icon','.webmanifest':'application/manifest+json'
};
function servirFicheiroEstatico(req, res, pathname) {
  const relativo = pathname === '/' ? '/index.html' : pathname;
  const ficheiro = path.resolve(PUBLIC_DIR, '.' + relativo);
  if (!ficheiro.startsWith(PUBLIC_DIR + path.sep) && ficheiro !== path.join(PUBLIC_DIR,'index.html')) {
    res.writeHead(403); return res.end('Proibido');
  }
  fs.readFile(ficheiro, (erro, conteudo) => {
    const enviarIndexFallback = () => {
      fs.readFile(path.join(PUBLIC_DIR,'index.html'), (e, index) => {
        if (e) { res.writeHead(404); return res.end('Não encontrado'); }
        enviarConteudo(index, MIME['.html'], 'no-cache');
      });
    };
    if (erro) return enviarIndexFallback();
    const extensao = path.extname(ficheiro).toLowerCase();
    const tipo = MIME[extensao] || 'application/octet-stream';
    const cache = extensao === '.html' ? 'no-cache' :
      ['.css','.js','.json','.webmanifest'].includes(extensao) ? 'public, max-age=3600' :
      'public, max-age=2592000, stale-while-revalidate=86400';
    enviarConteudo(conteudo, tipo, cache);
  });
  function enviarConteudo(conteudo, tipo, cache) {
    const compressivel = /^(text\/|application\/(javascript|json|manifest\+json)|image\/svg\+xml)/.test(tipo);
    const aceitaGzip = /(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding'] || '');
    const cabecalhos = {'Content-Type':tipo,'Cache-Control':cache,'Vary':'Accept-Encoding'};
    if (aceitaGzip && compressivel && conteudo.length > 512) {
      zlib.gzip(conteudo, (erro, comprimido) => {
        if (erro) { res.writeHead(200,cabecalhos); return res.end(conteudo); }
        res.writeHead(200,{...cabecalhos,'Content-Encoding':'gzip'});
        res.end(comprimido);
      });
    } else {
      res.writeHead(200,cabecalhos);
      res.end(conteudo);
    }
  }
}

async function tratarAPI(req, res, pathname) {
  if (pathname === '/api/health' && req.method === 'GET') {
    return enviarJSON(res, 200, { ok:true, database:SUPABASE_READY ? 'supabase' : 'not_configured' });
  }
  if (pathname === '/api/admin/login' && req.method === 'POST') {
    const body = await lerCorpo(req);
    if (!compararToken(body.token, ADMIN_TOKEN)) return enviarJSON(res, 401, {erro:'Código incorrecto'});
    const id = crypto.randomBytes(32).toString('hex');
    const lembrar = body.lembrar === true;
    SESSOES_ADMIN.set(id, { expiraEm: lembrar ? Date.now() + DURACAO_SESSAO_MS : null });
    definirCookieSessao(res, id, lembrar);
    return enviarJSON(res, 200, {ok:true, lembrar});
  }
  if (pathname === '/api/admin/verify' && req.method === 'GET') {
    return autenticado(req) ? enviarJSON(res, 200, {ok:true}) : enviarJSON(res, 401, {erro:'Não autorizado'});
  }
  if (pathname === '/api/admin/logout' && req.method === 'POST') {
    const sessao = obterSessao(req);
    if (sessao) SESSOES_ADMIN.delete(sessao.id);
    limparCookieSessao(res);
    return enviarJSON(res, 200, {ok:true});
  }

  if (pathname === '/api/loja' && req.method === 'GET') {
    const loja = lerJSON(LOJA_FILE, {});
    // Configuração comercial e bancária persistida no Supabase (não no disco efémero do Render).
    const [configuracoes, registos] = await Promise.all([
      supabase('stelanes_store_config?select=settings&id=eq.1'),
      supabase('stelanes_campaigns_config?select=campaigns&id=eq.1')
    ]);
    if (Array.isArray(configuracoes) && configuracoes[0]?.settings) {
      Object.assign(loja, configuracoes[0].settings);
    }
    if (Array.isArray(registos) && registos[0] && Array.isArray(registos[0].campaigns)) {
      loja.campanhas = registos[0].campaigns;
    }
    return enviarJSON(res, 200, loja);
  }
  if (pathname === '/api/loja' && req.method === 'PUT') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const corpo = await lerCorpo(req);
    const actual = lerJSON(LOJA_FILE, {});
    const actualizado = {...actual, ...corpo};
    if (Array.isArray(corpo.campanhas)) {
      await supabase('stelanes_campaigns_config?on_conflict=id', {
        method:'POST',
        headers:{'Prefer':'resolution=merge-duplicates,return=minimal'},
        body:JSON.stringify({id:1,campaigns:corpo.campanhas,updated_at:new Date().toISOString()})
      });
    }
    // Persistir todos os dados da loja no Supabase; manter o ficheiro local apenas como fallback.
    const dadosPersistentes = {...actualizado};
    delete dadosPersistentes.campanhas;
    await supabase('stelanes_store_config?on_conflict=id', {
      method:'POST',
      headers:{'Prefer':'resolution=merge-duplicates,return=minimal'},
      body:JSON.stringify({id:1,settings:dadosPersistentes,updated_at:new Date().toISOString()})
    });
    const dadosLocais = {...actualizado};
    delete dadosLocais.campanhas;
    escreverJSON(LOJA_FILE, dadosLocais);
    return enviarJSON(res, 200, actualizado);
  }

  const matchEntradaStock = pathname.match(/^\/api\/produtos\/([0-9a-f-]{36})\/stock-entries$/i);
  if (matchEntradaStock && req.method === 'POST') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const body = await lerCorpo(req);
    const targetStock = Number(body.quantity);
    if (!Number.isInteger(targetStock) || targetStock < 0 || targetStock > 1000000) {
      return enviarJSON(res, 400, {erro:'Introduza a quantidade total física, igual ou superior a zero.'});
    }
    const productId = matchEntradaStock[1];
    const produtos = await supabase(`products?id=eq.${productId}&select=id,name&is_active=eq.true`);
    if (!produtos.length) return enviarJSON(res, 404, {erro:'Produto não encontrado ou inactivo.'});
    const armazens = await supabase('warehouses?select=id&is_active=eq.true&limit=1');
    if (!armazens.length) return enviarJSON(res, 409, {erro:'Não existe armazém activo configurado.'});
    const key = String(body.idempotency_key||'').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
      return enviarJSON(res, 400, {erro:'Identificador da operação inválido. Actualize o painel.'});
    }
    let duplicate = await supabase(`stock_movements?select=id&idempotency_key=eq.${key}`);
    if (!duplicate.length) {
      const rows = await supabase(`stock_movements?select=movement_type,quantity&product_id=eq.${productId}`);
      const currentStock = rows.reduce((total,m)=>total + (['purchase_in','return_in','adjustment_in'].includes(m.movement_type)?Number(m.quantity):(['sale_out','adjustment_out'].includes(m.movement_type)?-Number(m.quantity):0)),0);
      const delta = targetStock - currentStock;
      if (delta !== 0) {
        try {
          await supabase('stock_movements', {
            method:'POST',headers:{'Prefer':'return=minimal'},
            body:JSON.stringify({
              product_id:productId,warehouse_id:armazens[0].id,
              movement_type:delta>0?'adjustment_in':'adjustment_out',
              quantity:Math.abs(delta),
              reference:String(body.reference||'CONTAGEM-FISICA').trim().slice(0,120),
              notes:(String(body.notes||'').trim().slice(0,850)+(body.notes?' | ':'')+'Ajuste de reconciliação: stock definido pela contagem física. Stock anterior calculado: '+currentStock+'. Stock físico definido: '+targetStock+'.').slice(0,1000),
              idempotency_key:key
            })
          });
        } catch (insertError) {
          duplicate = await supabase(`stock_movements?select=id&idempotency_key=eq.${key}`);
          if (!duplicate.length) throw insertError;
        }
      }
    }
    const finalRows = await supabase(`stock_movements?select=movement_type,quantity&product_id=eq.${productId}`);
    const stock = finalRows.reduce((total,m)=>total + (['purchase_in','return_in','adjustment_in'].includes(m.movement_type)?Number(m.quantity):(['sale_out','adjustment_out'].includes(m.movement_type)?-Number(m.quantity):0)),0);
    return enviarJSON(res, 200, {product_id:productId,stock});
  }

  const matchProduto = pathname.match(/^\/api\/produtos\/([0-9a-f-]{36})$/i);
  if (matchProduto && req.method === 'PUT') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const body = await lerCorpo(req);
    const actualizacao = {};
    if (body.descricao !== undefined) {
      if (typeof body.descricao !== 'string' || body.descricao.length > 2000) {
        return enviarJSON(res, 400, {erro:'Descrição inválida (máximo de 2.000 caracteres)'});
      }
      actualizacao.description = body.descricao.trim() || null;
    }
    if (body.preco !== undefined) {
      const preco = Number(body.preco);
      if (!Number.isFinite(preco) || preco < 0) return enviarJSON(res, 400, {erro:'Preço inválido'});
      actualizacao.sale_price = preco;
    }
    if (body.disponibilidade !== undefined) {
      if (!['por_encomenda','em_angola','em_transito'].includes(body.disponibilidade)) {
        return enviarJSON(res, 400, {erro:'Disponibilidade inválida'});
      }
      actualizacao.availability = body.disponibilidade;
    }
    if (!Object.keys(actualizacao).length) return enviarJSON(res, 400, {erro:'Nenhuma alteração indicada'});
    const actualizados = await supabase(`products?id=eq.${matchProduto[1]}&select=id,name,sale_price,availability`, {
      method:'PATCH',
      headers:{'Prefer':'return=representation'},
      body:JSON.stringify(actualizacao)
    });
    if (!actualizados.length) return enviarJSON(res, 404, {erro:'Produto não encontrado'});
    return enviarJSON(res, 200, actualizados[0]);
  }

  if (pathname === '/api/produtos' && req.method === 'GET') {
    const rows = await supabase('products?select=id,sku,name,description,sale_price,availability,is_active&is_active=eq.true&order=name.asc');
    const ids = rows.map(p => p.id);
    const stocks = Object.create(null);
    // O saldo físico é calculado a partir dos movimentos registados.
    // Não existe uma tabela inventory_balances neste esquema Supabase.
    if (ids.length) {
      const armazens = await supabase('warehouses?select=id&is_active=eq.true');
      const idsArmazens = armazens.map(armazem => armazem.id);
      if (idsArmazens.length) {
        const movimentos = await supabase(
          `stock_movements?select=product_id,warehouse_id,movement_type,quantity&product_id=in.(${ids.join(',')})&warehouse_id=in.(${idsArmazens.join(',')})`
        );
        const entradas = new Set(['purchase_in', 'adjustment_in', 'return_in']);
        const saidas = new Set(['sale_out', 'adjustment_out']);
        for (const movimento of movimentos) {
          const quantidade = Number(movimento.quantity || 0);
          if (!Number.isFinite(quantidade)) continue;
          if (entradas.has(movimento.movement_type)) {
            stocks[movimento.product_id] = (stocks[movimento.product_id] || 0) + quantidade;
          } else if (saidas.has(movimento.movement_type)) {
            stocks[movimento.product_id] = (stocks[movimento.product_id] || 0) - quantidade;
          }
        }
      }
    }
    const imagensPorSku = {
      'ST-001': '/product-images/hub-usb-dual-port.jpg',
      'ST-002': '/product-images/pijama-coracoes-preto-vermelho.jpg',
      'ST-003': '/product-images/mooyam-gel-acne.jpg',
      'ST-004': '/product-images/sabonete-xampu-usman.jpg',
      'ST-005': '/product-images/pasta-dentes-sp6.jpg',
      'ST-006': '/product-images/creme-oleo-cavalo.jpg',
      'ST-007': '/product-images/afiador-facas.jpg',
      'ST-008': '/product-images/escova-sapatos.jpg',
      'ST-009': '/product-images/creme-prostata-ifory.webp',
      'ST-010': '/product-images/niacinamida-mooyam.webp'};
    return enviarJSON(res, 200, rows.map(p => ({
      id:p.id, sku:p.sku, nome:p.name, descricao:p.description || '',
      preco:Number(p.sale_price), estoque:stocks[p.id] || 0,
      disponibilidade:p.availability,
      imagem:imagensPorSku[p.sku] || null
    })));
  }

  if (pathname === '/api/pedidos' && req.method === 'POST') {
    if (process.env.DISABLE_ORDER_CREATION === 'true') {
      return enviarJSON(res, 503, {erro:'A criação de encomendas está desactivada neste ambiente de testes.'});
    }
    const body = await lerCorpo(req);
    const nome = String(body.cliente?.nome || '').trim();
    const telefone = String(body.cliente?.telefone || '').trim();
    if (!nome || !telefone) return enviarJSON(res, 400, {erro:'Nome e telefone são obrigatórios'});
    if (!Array.isArray(body.itens) || !body.itens.length || body.itens.length > 50) {
      return enviarJSON(res, 400, {erro:'O pedido deve conter entre 1 e 50 itens'});
    }
    const items = body.itens.map(item => ({
      product_id:item.produtoId,
      quantity:Number(item.quantidade)
    }));
    if (items.some(i => typeof i.product_id !== 'string' || !Number.isFinite(i.quantity) || i.quantity <= 0)) {
      return enviarJSON(res, 400, {erro:'Itens ou quantidades inválidos'});
    }
    const result = await supabase('rpc/create_store_order', {
      method:'POST', body:JSON.stringify({
        payload:{
          customer_name:nome,
          customer_phone:telefone,
          customer_email:String(body.cliente?.email || '').trim() || null,
          delivery_address:String(body.cliente?.endereco || '').trim() || null,
          notes:String(body.cliente?.notas || '').trim() || null,
          items
        }
      })
    });
    return enviarJSON(res, 201, {
      id:result.id, numero:result.order_number, total:Number(result.total),
      status:result.status,
      itens:(result.items || []).map(i => ({
        produtoId:i.product_id, nome:i.name, preco:Number(i.unit_price), quantidade:Number(i.quantity)
      }))
    });
  }



  if (pathname === '/api/vendas' && req.method === 'POST') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const body = await lerCorpo(req);
    if (!Array.isArray(body.itens) || !body.itens.length || body.itens.length > 30) {
      return enviarJSON(res, 400, {erro:'A venda deve conter entre 1 e 30 artigos'});
    }
    const itens = body.itens.map(i => ({product_id:i.produtoId, quantity:Number(i.quantidade)}));
    if (itens.some(i => typeof i.product_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(i.product_id) ||
      !Number.isFinite(i.quantity) || i.quantity <= 0)) {
      return enviarJSON(res, 400, {erro:'Produto ou quantidade inválida'});
    }
    const recebido = Number(body.valorRecebido || 0);
    if (!Number.isFinite(recebido) || recebido < 0) return enviarJSON(res, 400, {erro:'Valor recebido inválido'});
    const result = await supabase('rpc/create_store_sale', {
      method:'POST', body:JSON.stringify({p_payload:{
        warehouse_id:'9857dded-fe82-469c-b52b-b872c864cdc6',
        request_key:exigirChaveOperacao(body),
        sale_date:body.data ? String(body.data)+'T12:00:00+01:00' : null,
        amount_paid:recebido,
        payment_method:String(body.meioPagamento || '').trim() || null,
        notes:String(body.notas || '').trim() || null,
        items:itens
      }})
    });
    return enviarJSON(res, 201, result);
  }

  const matchRecebimento = pathname.match(/^\/api\/vendas\/([0-9a-f-]{36})\/recebimentos$/i);
  if (matchRecebimento && req.method === 'POST') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const body = await lerCorpo(req);
    const valor = Number(body.valor);
    if (!Number.isFinite(valor) || valor <= 0) return enviarJSON(res, 400, {erro:'Valor recebido inválido'});
    const result = await supabase('rpc/record_sale_payment', {
      method:'POST', body:JSON.stringify({p_payload:{
        sale_id:matchRecebimento[1], amount:valor, request_key:exigirChaveOperacao(body),
        payment_method:String(body.meioPagamento || '').trim() || null,
        movement_date:body.data ? String(body.data)+'T12:00:00+01:00' : null,
        description:String(body.descricao || '').trim() || null
      }})
    });
    return enviarJSON(res, 201, result);
  }

  if (pathname === '/api/vendas/historicas' && req.method === 'POST') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const body = await lerCorpo(req);
    if (!Array.isArray(body.itens) || !body.itens.length || body.itens.length > 30) {
      return enviarJSON(res, 400, {erro:'Indique pelo menos um artigo'});
    }
    const itens = body.itens.map(i => ({
      name:String(i.nome || '').trim(),
      quantity:Number(i.quantidade),
      unit_price:Number(i.preco)
    }));
    if (itens.some(i => !i.name || !Number.isFinite(i.quantity) || i.quantity <= 0 ||
      !Number.isFinite(i.unit_price) || i.unit_price < 0)) {
      return enviarJSON(res, 400, {erro:'Artigo, quantidade ou preço inválido'});
    }
    const data = String(body.data || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return enviarJSON(res, 400, {erro:'Data inválida'});
    const result = await supabase('rpc/create_historical_sale', {
      method:'POST',
      body:JSON.stringify({p_payload:{
        sale_date:data+'T12:00:00+01:00',
        request_key:exigirChaveOperacao(body),
        received_amount:Number(body.valorRecebido),
        payment_method:String(body.meioPagamento || '').trim() || null,
        notes:String(body.notas || '').trim() || 'Venda histórica; stock já reflectido no saldo físico',
        items:itens
      }})
    });
    return enviarJSON(res, 201, result);
  }

  if (pathname === '/api/caixa' && req.method === 'POST') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const body = await lerCorpo(req);
    const valor = Number(body.valor);
    const categoria = String(body.categoria || '').trim();
    if (!categoria || !Number.isFinite(valor) || valor <= 0) {
      return enviarJSON(res, 400, {erro:'Categoria e valor positivo são obrigatórios'});
    }
    const result = await supabase('rpc/create_cash_movement', {
      method:'POST',
      body:JSON.stringify({p_payload:{
        movement_type:'saida', category:categoria, amount:valor, request_key:exigirChaveOperacao(body),
        payment_method:String(body.meioPagamento || '').trim() || null,
        movement_date:body.data ? String(body.data)+'T12:00:00+01:00' : null,
        description:String(body.descricao || '').trim() || null
      }})
    });
    return enviarJSON(res, 201, result);
  }

  if (pathname === '/api/vendas' && req.method === 'GET') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const vendas = await supabase('sales?select=id,sale_number,sale_date,status,record_origin,stock_already_accounted,total_amount,amount_paid,notes,sale_items(product_name_snapshot,quantity,unit_price,line_total)&order=sale_date.desc');
    return enviarJSON(res, 200, vendas.map(v => ({
      id:v.id, numero:v.sale_number, data:v.sale_date, estado:v.status,
      origem:v.record_origin, stockContabilizado:v.stock_already_accounted,
      total:Number(v.total_amount), recebido:Number(v.amount_paid || 0), saldo:Number(v.total_amount)-Number(v.amount_paid || 0), notas:v.notes || '',
      itens:(v.sale_items || []).map(i => ({nome:i.product_name_snapshot, quantidade:Number(i.quantity), preco:Number(i.unit_price), total:Number(i.line_total)}))
    })));
  }

  if (pathname === '/api/caixa' && req.method === 'GET') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const movimentos = await supabase('cash_movements?select=id,movement_type,category,amount,payment_method,movement_date,description,is_historical,sale_id&order=movement_date.desc');
    return enviarJSON(res, 200, movimentos.map(m => ({
      id:m.id, tipo:m.movement_type, categoria:m.category, valor:Number(m.amount),
      metodo:m.payment_method || '', data:m.movement_date, descricao:m.description || '',
      historico:m.is_historical, vendaId:m.sale_id
    })));
  }

  if (pathname === '/api/pedidos' && req.method === 'GET') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const orders = await supabase('orders?select=id,order_number,customer_name,customer_phone,delivery_address,status,total_amount,created_at,order_items(product_name_snapshot,quantity,unit_price)&order=created_at.desc');
    const ids = orders.map(o => o.id), advances = Object.create(null);
    if (ids.length) { const movements = await supabase('cash_movements?select=order_id,amount&order_id=in.('+ids.join(',')+')&category=eq.Adiantamento%20de%20cliente&movement_type=eq.entrada'); for (const m of movements) advances[m.order_id]=(advances[m.order_id]||0)+Number(m.amount||0); }
    return enviarJSON(res, 200, orders.map(order => ({
      id:order.id,
      numero:order.order_number,
      cliente:{nome:order.customer_name,telefone:order.customer_phone,endereco:order.delivery_address || ''},
      itens:(order.order_items || []).map(item => ({
        nome:item.product_name_snapshot, quantidade:Number(item.quantity), preco:Number(item.unit_price)
      })),
      total:Number(order.total_amount),
      adiantado:Number(advances[order.id]||0),
      status:order.status,
      criadoEm:order.created_at
    })));
  }

  const matchAdiantamento = pathname.match(/^\/api\/pedidos\/([0-9a-f-]{36})\/adiantamentos$/i);
  if (matchAdiantamento && req.method === 'POST') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const body = await lerCorpo(req), amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) return enviarJSON(res, 400, {erro:'Valor de adiantamento inválido'});
    const result = await supabase('rpc/register_store_order_advance', {method:'POST',body:JSON.stringify({p_order_id:matchAdiantamento[1],p_amount:amount,p_payment_method:String(body.payment_method||'').trim()||null})});
    return enviarJSON(res, 200, result);
  }

  const matchPedido = pathname.match(/^\/api\/pedidos\/([0-9a-f-]{36})$/i);
  if (matchPedido && req.method === 'PUT') {
    if (!autenticado(req)) return enviarJSON(res, 401, {erro:'Não autorizado'});
    const body = await lerCorpo(req);
    if (body.status === 'concluida') {
      const recebido = body.received_amount === undefined ? 0 : Number(body.received_amount);
      if (!Number.isFinite(recebido) || recebido < 0) {
        return enviarJSON(res, 400, {erro:'Valor recebido inválido.'});
      }
      const result = await supabase('rpc/complete_store_order', {
        method:'POST',
        body:JSON.stringify({
          p_order_id:matchPedido[1],
          p_received_amount:recebido,
          p_payment_method:body.payment_method || null
        })
      });
      return enviarJSON(res, 200, result);
    }
    const result = await supabase('rpc/set_store_order_status', {
      method:'POST', body:JSON.stringify({p_order_id:matchPedido[1], p_status:body.status})
    });
    return enviarJSON(res, 200, result);
  }

  return enviarJSON(res, 404, {erro:'Rota da API não encontrada'});
}

const servidor = http.createServer(async (req, res) => {
  const {pathname} = url.parse(req.url, true);
  try {
    if (pathname.startsWith('/api/')) await tratarAPI(req,res,pathname);
    else servirFicheiroEstatico(req,res,pathname);
  } catch (erro) {
    console.error('Erro API:', erro.message);
    enviarJSON(res, erro.status && erro.status < 500 ? erro.status : 500,
      {erro: erro.status && erro.status < 500 ? erro.message : 'Erro interno do servidor'});
  }
});
servidor.listen(PORT, () => console.log(`STELANES a correr na porta ${PORT}`));
