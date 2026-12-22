// ---------- Formatação ----------
function formatarKz(valor) {
  return new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0 }).format(valor) + ' Kz';
}

// ---------- Carrinho ----------
const CHAVE_CARRINHO = 'stelanes_carrinho';
function obterCarrinho() {
  try { return JSON.parse(localStorage.getItem(CHAVE_CARRINHO)) || []; }
  catch { return []; }
}
function guardarCarrinho(itens) {
  localStorage.setItem(CHAVE_CARRINHO, JSON.stringify(itens));
  atualizarContagemCarrinho();
}
function adicionarAoCarrinho(produtoId, quantidade = 1) {
  const itens = obterCarrinho();
  const existente = itens.find((i) => i.produtoId === produtoId);
  if (existente) existente.quantidade += quantidade;
  else itens.push({ produtoId, quantidade });
  guardarCarrinho(itens);
}
function atualizarContagemCarrinho() {
  const total = obterCarrinho().reduce((soma, i) => soma + i.quantidade, 0);
  document.querySelectorAll('#contagem-carrinho').forEach((el) => { el.textContent = total; });
}

// ---------- Dados da loja ----------
async function carregarDadosLoja() {
  try {
    const resposta = await fetch('/api/loja');
    if (!resposta.ok) throw new Error('Falha ao carregar dados da loja');
    const loja = await resposta.json();
    document.querySelectorAll('#rodape-nome').forEach((el) => { el.textContent = loja.nome || ''; });
    document.querySelectorAll('#rodape-whatsapp').forEach((el) => {
      if (loja.whatsapp) el.href = `https://wa.me/${loja.whatsapp}`;
    });
    return loja;
  } catch (erro) {
    console.error('Não foi possível carregar os dados da loja', erro);
    return null;
  }
}

// ---------- Catálogo ----------
function criarGrupo(titulo, descricao, produtos, permitirCarrinho) {
  const secao = document.createElement('section');
  secao.className = 'grupo-catalogo';
  const cabecalho = document.createElement('div');
  cabecalho.className = 'seccao-titulo';
  const h = document.createElement('h3');
  h.textContent = titulo;
  const p = document.createElement('p');
  p.textContent = descricao;
  cabecalho.append(h);
  secao.append(cabecalho, p);

  const grelha = document.createElement('div');
  grelha.className = 'grelha-produtos';
  produtos.forEach((produto) => {
    const cartao = document.createElement('article');
    cartao.className = 'cartao-produto';
    const corpo = document.createElement('div');
    corpo.className = 'cartao-produto-corpo';
    const estado = document.createElement('span');
    estado.className = 'etiqueta-estado';
    estado.textContent = permitirCarrinho ? 'Por encomenda' : (produto.disponibilidade === 'em_angola' ? 'Em Angola · a aguardar recepção' : 'Em trânsito');
    const nome = document.createElement('h3');
    nome.textContent = produto.nome;
    const detalhe = document.createElement('p');
    detalhe.textContent = produto.descricao || '';
    const preco = document.createElement('span');
    preco.className = 'preco';
    preco.textContent = formatarKz(produto.preco);
    corpo.append(estado, nome, detalhe, preco);

    if (permitirCarrinho) {
      const botao = document.createElement('button');
      botao.className = 'botao botao-principal botao-bloco';
      botao.textContent = 'Solicitar encomenda';
      botao.addEventListener('click', () => {
        adicionarAoCarrinho(produto.id, 1);
        botao.textContent = 'Adicionado ✓';
        window.setTimeout(() => { botao.textContent = 'Solicitar encomenda'; }, 1200);
      });
      corpo.append(botao);
    } else {
      const aviso = document.createElement('p');
      aviso.className = 'aviso-disponibilidade';
      aviso.textContent = 'Ainda não disponível para entrega.';
      corpo.append(aviso);
    }
    cartao.append(corpo);
    grelha.append(cartao);
  });
  secao.append(grelha);
  return secao;
}

async function carregarCatalogo() {
  const grelha = document.getElementById('grelha-produtos');
  if (!grelha) return;
  try {
    const resposta = await fetch('/api/produtos');
    if (!resposta.ok) throw new Error('Falha ao carregar produtos');
    const produtos = await resposta.json();
    const contagem = document.getElementById('contagem-produtos');
    if (contagem) contagem.textContent = `${produtos.length} produtos`;
    grelha.replaceChildren();
    const encomenda = produtos.filter(p => p.disponibilidade === 'por_encomenda');
    const angola = produtos.filter(p => p.disponibilidade === 'em_angola');
    const transito = produtos.filter(p => p.disponibilidade === 'em_transito');
    if (encomenda.length) grelha.append(criarGrupo('Por encomenda', 'Pode solicitar estes produtos. A disponibilidade e o prazo serão confirmados pela nossa equipa.', encomenda, true));
    if (angola.length) grelha.append(criarGrupo('A caminho da nossa loja', 'Os produtos já estão em Angola, mas aguardam recepção. Ainda não aceitamos pedidos para entrega imediata.', angola, false));
    if (transito.length) grelha.append(criarGrupo('Em trânsito', 'Estes produtos ainda estão a caminho de Angola e não estão disponíveis para encomenda neste momento.', transito, false));
    if (!produtos.length) {
      const vazio = document.createElement('p');
      vazio.className = 'vazio';
      vazio.textContent = 'Ainda sem produtos disponíveis. Volte em breve.';
      grelha.append(vazio);
    }
  } catch (erro) {
    grelha.textContent = 'Não foi possível carregar os produtos. Tente novamente mais tarde.';
    console.error(erro);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  atualizarContagemCarrinho();
  carregarDadosLoja();
  carregarCatalogo();
});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
