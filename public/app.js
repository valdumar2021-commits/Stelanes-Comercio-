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
function criarGrupo(titulo, descricao, produtos, tipo) {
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
    const imagemPorProduto = {
      'afiador de facas': '/product-images/afiador-facas.jpg',
      'dual port': '/product-images/hub-usb-dual-port.jpg',
      'escova': '/product-images/escova-sapatos.jpg',
      'gel anti-acne': '/product-images/mooyam-gel-acne.jpg',
      'pasta de dentes': '/product-images/pasta-dentes-sp6.jpg',
      'pijamas': '/product-images/pijama-coracoes-preto-vermelho.jpg',
      'sabonete natural': '/product-images/sabonete-xampu-usman.jpg'
    };
    const chaveImagem = String(produto.nome || '').trim().toLocaleLowerCase('pt-PT');
    const caminhoImagem = imagemPorProduto[chaveImagem];
    if (caminhoImagem) {
      const molduraImagem = document.createElement('div');
      molduraImagem.className = 'cartao-produto-imagem';
      const imagem = document.createElement('img');
      imagem.src = caminhoImagem;
      imagem.alt = produto.nome;
      imagem.loading = 'lazy';
      imagem.decoding = 'async';
      molduraImagem.append(imagem);
      cartao.append(molduraImagem);
    }
    const corpo = document.createElement('div');
    corpo.className = 'cartao-produto-corpo';
    const estado = document.createElement('span');
    estado.className = 'etiqueta-estado';
    estado.textContent = tipo === 'stock' ? 'Disponível em stock' : 'Por encomenda';
    const nome = document.createElement('h3');
    nome.textContent = produto.nome;
    const detalhe = document.createElement('p');
    let descricao = String(produto.descricao || '').trim();
    // Remove apenas a repetição literal do nome no início da descrição.
    const nomeProduto = String(produto.nome || '').trim();
    if (nomeProduto && descricao.toLocaleLowerCase('pt-PT').startsWith(nomeProduto.toLocaleLowerCase('pt-PT'))) {
      descricao = descricao.slice(nomeProduto.length).replace(/^[.!:,;\\s-]+/, '').trim();
    }
    const descricaoContraditoria = /dispon[ií]vel\\s+mediante\\s+encomenda|aguarda rece[pç][aã]o/i.test(descricao);
    detalhe.textContent = tipo === 'stock' && descricaoContraditoria
      ? 'Disponível para compra imediata.'
      : descricao;
    const preco = document.createElement('span');
    preco.className = 'preco';
    preco.textContent = formatarKz(produto.preco);
    corpo.append(estado, nome, detalhe, preco);

    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'botao botao-principal botao-bloco';
    botao.textContent = tipo === 'stock' ? 'Adicionar ao carrinho' : 'Solicitar encomenda';
    botao.addEventListener('click', () => {
      adicionarAoCarrinho(produto.id, 1);
      const textoOriginal = tipo === 'stock' ? 'Adicionar ao carrinho' : 'Solicitar encomenda';
      botao.textContent = 'Adicionado ✓';
      botao.disabled = true;
      window.setTimeout(() => {
        botao.textContent = textoOriginal;
        botao.disabled = false;
      }, 1200);
    });
    corpo.append(botao);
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

    // Só produtos assinalados como estando em Angola e com stock físico
    // positivo são apresentados como disponíveis para compra imediata.
    const stock = produtos.filter(p => p.disponibilidade === 'em_angola' && Number(p.estoque) > 0);
    // Todos os restantes ficam no fluxo de encomenda, incluindo os que
    // ainda estão em trânsito ou aguardam recepção.
    const encomenda = produtos.filter(p => !(p.disponibilidade === 'em_angola' && Number(p.estoque) > 0));

    if (stock.length) {
      grelha.append(criarGrupo(
        'Disponível em stock',
        'Produtos disponíveis para adicionar ao carrinho e comprar.',
        stock,
        'stock'
      ));
    }
    if (encomenda.length) {
      grelha.append(criarGrupo(
        'Por encomenda',
        'Solicite estes produtos. A disponibilidade e o prazo serão confirmados pela nossa equipa.',
        encomenda,
        'encomenda'
      ));
    }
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
