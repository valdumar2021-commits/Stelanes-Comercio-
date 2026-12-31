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
    window.stelanesLoja = loja;
    document.querySelectorAll('#rodape-nome').forEach((el) => { el.textContent = loja.nome || ''; });
    const telefoneWhatsApp = String(loja.whatsapp || '').replace(/\\D/g, '');
    document.querySelectorAll('#rodape-whatsapp').forEach((el) => {
      if (telefoneWhatsApp) el.href = 'https://wa.me/' + telefoneWhatsApp;
    });
    const atalhoWhatsApp = document.getElementById('whatsapp-flutuante');
    if (atalhoWhatsApp && telefoneWhatsApp) {
      atalhoWhatsApp.href = 'https://wa.me/' + telefoneWhatsApp + '?text=' + encodeURIComponent('Olá! Gostaria de obter informações sobre os produtos da STELANES.');
      atalhoWhatsApp.hidden = false;
    }
    renderizarCampanhas(loja.campanhas);
    return loja;
  } catch (erro) {
    console.error('Não foi possível carregar os dados da loja', erro);
    return null;
  }
}

// ---------- Classificação de navegação (não altera os dados comerciais) ----------
function categoriaProduto(produto) {
  const texto = `${produto.nome || ''} ${produto.descricao || ''}`.toLocaleLowerCase('pt-PT');
  if (/pr[oó]stata|sa[uú]de masculina|bem-estar masculino/.test(texto)) return 'Saúde e bem-estar';
  if (/perfume|fragr[aâ]ncia|eau de/.test(texto)) return 'Perfumes';
  if (/champ[oô]|xamp[uú]|shampoo|condicionador|cabelo|capilar/.test(texto)) return 'Cuidados capilares';
  if (/rosto|facial|acne|s[eé]rum|hidratante|protetor solar|[aá]cido salic[ií]lico/.test(texto)) return 'Cuidados faciais';
  if (/corporal|corpo|creme|[oó]leo|p[eé]s|sabonete/.test(texto)) return 'Cuidados corporais';
  if (/pasta de dentes|escova de dentes|higiene oral/.test(texto)) return 'Higiene oral';
  return 'Outros produtos';
}
function estadoProduto(produto) {
  return produto.disponibilidade === 'em_angola' && Number(produto.estoque) > 0 ? 'stock' : 'encomenda';
}
function criarElemento(tag, classe, texto) {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

// ---------- Janela de detalhes ----------
function abrirDetalhesProduto(produto) {
  let dialogo = document.getElementById('detalhes-produto');
  if (!dialogo) {
    dialogo = document.createElement('dialog');
    dialogo.id = 'detalhes-produto';
    dialogo.className = 'dialogo-produto';
    dialogo.innerHTML = '<button type="button" class="fechar-dialogo" aria-label="Fechar detalhes">×</button><div class="conteudo-dialogo"></div>';
    dialogo.querySelector('.fechar-dialogo').addEventListener('click', () => dialogo.close());
    dialogo.addEventListener('click', evento => { if (evento.target === dialogo) dialogo.close(); });
    document.body.append(dialogo);
  }

  const conteudo = dialogo.querySelector('.conteudo-dialogo');
  conteudo.replaceChildren();

  const topo = criarElemento('div', 'detalhe-topo');
  const caminhoImagem = String(produto.imagem || '').trim();
  if (caminhoImagem.startsWith('/product-images/')) {
    const imagem = document.createElement('img');
    imagem.src = caminhoImagem;
    imagem.alt = produto.nome || 'Fotografia do produto';
    imagem.loading = 'lazy';
    imagem.decoding = 'async';
    imagem.className = 'imagem-detalhe-produto';
    imagem.onerror = () => imagem.remove();
    topo.append(imagem);
  } else {
    topo.append(criarElemento('div', 'imagem-detalhe-produto imagem-indisponivel', 'Fotografia em actualização'));
  }

  const informacao = criarElemento('div', 'detalhe-informacao');
  const tipo = estadoProduto(produto);
  const categoria = criarElemento('span', 'etiqueta-estado', tipo === 'stock' ? 'Disponível em stock' : 'Por encomenda');
  const nome = criarElemento('h2', 'detalhe-nome', produto.nome || 'Produto');
  const descricaoOriginal = String(produto.descricao || '').trim();
  const descricaoContraditoria = /dispon[ií]vel\s+mediante\s+encomenda|aguarda rece[pç][aã]o|ainda não disponível para entrega/i.test(descricaoOriginal);
  const descricaoDetalhe = tipo === 'stock' && descricaoContraditoria
    ? 'Disponível para compra imediata.'
    : (descricaoOriginal || 'Consulte a nossa equipa para mais informações sobre este produto.');
  const descricao = criarElemento('p', 'descricao-completa', descricaoDetalhe);
  const preco = criarElemento('strong', 'preco preco-dialogo', formatarKz(Number(produto.preco) || 0));
  const disponibilidade = criarElemento('div', 'detalhe-disponibilidade');
  disponibilidade.append(criarElemento('strong', 'detalhe-disponibilidade-titulo', tipo === 'stock' ? 'Pronto para compra' : 'Disponibilidade sob confirmação'));
  disponibilidade.append(criarElemento('p', '', tipo === 'stock'
    ? 'Produto registado como disponível em stock. Pode adicioná-lo ao carrinho.'
    : 'Produto por encomenda. A nossa equipa confirmará a disponibilidade e o prazo antes de finalizar o pedido.'));
  informacao.append(categoria, nome, criarElemento('span', 'categoria-produto', categoriaProduto(produto)), descricao, preco, disponibilidade);

  const acoes = criarElemento('div', 'detalhe-acoes');
  const comprar = criarElemento('button', 'botao botao-principal botao-bloco', tipo === 'stock' ? 'Adicionar ao carrinho' : 'Solicitar encomenda');
  comprar.type = 'button';
  comprar.addEventListener('click', () => {
    adicionarAoCarrinho(produto.id, 1);
    comprar.textContent = tipo === 'stock' ? 'Adicionado ao carrinho ✓' : 'Pedido adicionado ✓';
    comprar.disabled = true;
  });
  acoes.append(comprar);
  informacao.append(acoes);
  topo.append(informacao);
  conteudo.append(topo);

  const relacionados = catalogoProdutos
    .filter(item => item.id !== produto.id && categoriaProduto(item) === categoriaProduto(produto))
    .slice(0, 3);
  if (relacionados.length) {
    const secao = criarElemento('section', 'detalhe-relacionados');
    secao.append(criarElemento('h3', '', 'Também pode interessar'));
    const lista = criarElemento('div', 'detalhe-relacionados-lista');
    relacionados.forEach(item => {
      const botao = criarElemento('button', 'produto-relacionado');
      botao.type = 'button';
      const titulo = criarElemento('strong', '', item.nome || 'Produto');
      const valor = criarElemento('span', '', formatarKz(Number(item.preco) || 0));
      botao.append(titulo, valor);
      botao.addEventListener('click', () => abrirDetalhesProduto(item));
      lista.append(botao);
    });
    secao.append(lista);
    conteudo.append(secao);
  }

  if (typeof dialogo.showModal === 'function') dialogo.showModal();
  else dialogo.setAttribute('open', '');
}

// ---------- Catálogo, pesquisa e filtros ----------
let catalogoProdutos = [];
function criarCartaoProduto(produto) {
  const tipo = estadoProduto(produto);
  const cartao = criarElemento('article', 'cartao-produto');
  cartao.dataset.produtoSku = String(produto.sku || '');
  const caminhoImagem = String(produto.imagem || '').trim();
  if (caminhoImagem.startsWith('/product-images/')) {
    const moldura = criarElemento('div', 'cartao-produto-imagem');
    const imagem = document.createElement('img');
    imagem.src = caminhoImagem;
    imagem.alt = produto.nome || 'Fotografia do produto';
    imagem.loading = 'lazy';
    imagem.decoding = 'async';
    imagem.onerror = () => {
      moldura.classList.add('imagem-indisponivel');
      imagem.remove();
      moldura.textContent = 'Fotografia indisponível';
    };
    moldura.append(imagem);
    cartao.append(moldura);
  } else {
    cartao.append(criarElemento('div', 'cartao-produto-imagem imagem-indisponivel', 'Fotografia em actualização'));
  }
  const corpo = criarElemento('div', 'cartao-produto-corpo');
  corpo.append(
    criarElemento('span', 'etiqueta-estado', tipo === 'stock' ? 'Disponível em stock' : 'Por encomenda'),
    criarElemento('span', 'categoria-produto', categoriaProduto(produto)),
    criarElemento('h3', '', produto.nome || 'Produto'),
    criarElemento('strong', 'preco', formatarKz(Number(produto.preco) || 0))
  );
  const acoes = criarElemento('div', 'acoes-cartao');
  const detalhes = criarElemento('button', 'botao botao-secundario botao-bloco', 'Ver detalhes');
  detalhes.type = 'button';
  detalhes.addEventListener('click', () => abrirDetalhesProduto(produto));
  const adicionar = criarElemento('button', 'botao botao-principal botao-bloco', tipo === 'stock' ? 'Adicionar ao carrinho' : 'Solicitar encomenda');
  adicionar.type = 'button';
  adicionar.addEventListener('click', () => {
    adicionarAoCarrinho(produto.id, 1);
    const original = tipo === 'stock' ? 'Adicionar ao carrinho' : 'Solicitar encomenda';
    adicionar.textContent = 'Adicionado ✓';
    adicionar.disabled = true;
    window.setTimeout(() => { adicionar.textContent = original; adicionar.disabled = false; }, 1200);
  });
  const pedirWhatsApp = criarElemento('a', 'botao botao-secundario botao-bloco', 'Pedir pelo WhatsApp');
  const telefoneLoja = String(window.stelanesLoja?.whatsapp || '').replace(/\\D/g, '');
  if (telefoneLoja) {
    const mensagem = 'Olá! Pretendo fazer um pedido na STELANES: 1 × ' + (produto.nome || 'produto') + ' — ' + formatarKz(Number(produto.preco) || 0) + '. Por favor, confirme a disponibilidade.';
    pedirWhatsApp.href = 'https://wa.me/' + telefoneLoja + '?text=' + encodeURIComponent(mensagem);
    pedirWhatsApp.target = '_blank';
    pedirWhatsApp.rel = 'noopener noreferrer';
  } else {
    pedirWhatsApp.href = '#';
    pedirWhatsApp.addEventListener('click', e => { e.preventDefault(); alert('O WhatsApp da loja ainda não está configurado.'); });
  }
  acoes.append(detalhes, adicionar, pedirWhatsApp);
  corpo.append(acoes);
  cartao.append(corpo);
  return cartao;
}
function preencherCategorias(produtos) {
  const select = document.getElementById('filtro-categoria');
  if (!select) return;
  const actual = select.value;
  const categorias = [...new Set(produtos.map(categoriaProduto))].sort((a,b) => a.localeCompare(b, 'pt-PT'));
  select.replaceChildren(new Option('Todas as categorias', 'todas'));
  categorias.forEach(categoria => select.add(new Option(categoria, categoria)));
  select.value = categorias.includes(actual) ? actual : 'todas';
}
function renderizarAtalhosCategorias(produtos) {
  const lista = document.getElementById('atalhos-categorias');
  if (!lista) return;
  const actual = document.getElementById('filtro-categoria')?.value || 'todas';
  const categorias = [...new Set(produtos.map(categoriaProduto))]
    .sort((a,b) => a.localeCompare(b, 'pt-PT'));
  lista.replaceChildren();

  const opcoes = [{valor:'todas', texto:'Todas'}, ...categorias.map(c => ({valor:c, texto:c}))];
  opcoes.forEach(opcao => {
    const botao = criarElemento('button', 'atalho-categoria', opcao.texto);
    botao.type = 'button';
    botao.classList.toggle('is-active', opcao.valor === actual);
    botao.setAttribute('aria-pressed', String(opcao.valor === actual));
    botao.addEventListener('click', () => {
      const select = document.getElementById('filtro-categoria');
      if (select) select.value = opcao.valor;
      renderizarCatalogo();
      renderizarAtalhosCategorias(catalogoProdutos);
      document.getElementById('catalogo')?.scrollIntoView({behavior:'smooth', block:'start'});
    });
    lista.append(botao);
  });
}

function renderizarCampanhas(campanhas){if(!Array.isArray(campanhas))return;const slides=[...document.querySelectorAll('#carousel-destaques [data-slide]')];campanhas.slice(0,slides.length).forEach((c,i)=>{const s=slides[i];if(!s||!c||typeof c!=='object')return;const t=s.querySelector('.banner-copy h2'),p=s.querySelector('.banner-copy p'),e=s.querySelector('.banner-eyebrow'),b=s.querySelector('.banner-copy .botao'),im=s.querySelector('.banner-image');if(c.titulo&&t)t.textContent=c.titulo;if(c.texto&&p)p.textContent=c.texto;if(c.etiqueta&&e)e.textContent=c.etiqueta;if(c.botao&&b)b.textContent=c.botao;if(typeof c.imagem==='string'&&/^\/product-images\/[a-zA-Z0-9._-]+$/.test(c.imagem)&&im)im.src=c.imagem;});}
function iniciarCarrosselDestaques() {
  const carrossel = document.getElementById('carousel-destaques');
  if (!carrossel) return;
  const slides = [...carrossel.querySelectorAll('[data-slide]')];
  const indicadores = [...document.querySelectorAll('[data-slide-to]')];
  if (slides.length < 2) return;

  const movimentoReduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let indice = Math.max(0, slides.findIndex(slide => slide.classList.contains('is-active')));
  let temporizador = null;
  let pausaManual = false;

  function mostrar(proximo) {
    indice = (proximo + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      const activo = i === indice;
      slide.classList.toggle('is-active', activo);
      slide.setAttribute('aria-hidden', String(!activo));
      const imagem = slide.querySelector('img');
      if (imagem) imagem.loading = activo ? 'eager' : 'lazy';
    });
    indicadores.forEach((botao, i) => {
      const activo = i === indice;
      botao.classList.toggle('is-active', activo);
      botao.setAttribute('aria-pressed', String(activo));
    });
  }
  function parar() {
    if (temporizador) window.clearInterval(temporizador);
    temporizador = null;
  }
  function iniciar() {
    parar();
    if (movimentoReduzido || pausaManual || document.hidden) return;
    temporizador = window.setInterval(() => mostrar(indice + 1), 4000);
  }

  document.querySelector('[data-carousel-prev]')?.addEventListener('click', () => {
    mostrar(indice - 1);
    iniciar();
  });
  document.querySelector('[data-carousel-next]')?.addEventListener('click', () => {
    mostrar(indice + 1);
    iniciar();
  });
  indicadores.forEach(botao => botao.addEventListener('click', () => {
    mostrar(Number(botao.dataset.slideTo) || 0);
    iniciar();
  }));
  carrossel.addEventListener('mouseenter', parar);
  carrossel.addEventListener('mouseleave', iniciar);
  carrossel.addEventListener('focusin', () => { pausaManual = true; parar(); });
  carrossel.addEventListener('focusout', evento => {
    if (!carrossel.contains(evento.relatedTarget)) {
      pausaManual = false;
      iniciar();
    }
  });
  document.addEventListener('visibilitychange', () => document.hidden ? parar() : iniciar());
  mostrar(indice);
  iniciar();
}

function renderizarCatalogo() {
  const grelha = document.getElementById('grelha-produtos');
  if (!grelha) return;
  const termo = (document.getElementById('pesquisa-produtos')?.value || '').trim().toLocaleLowerCase('pt-PT');
  const categoria = document.getElementById('filtro-categoria')?.value || 'todas';
  const disponibilidade = document.getElementById('filtro-disponibilidade')?.value || 'todas';
  const filtrados = catalogoProdutos.filter(produto => {
    const texto = `${produto.nome || ''} ${produto.descricao || ''} ${produto.sku || ''}`.toLocaleLowerCase('pt-PT');
    return (!termo || texto.includes(termo)) &&
      (categoria === 'todas' || categoriaProduto(produto) === categoria) &&
      (disponibilidade === 'todas' || estadoProduto(produto) === disponibilidade);
  });
  const ordenacao = document.getElementById('ordenar-produtos')?.value || 'padrao';
  const ordenados = [...filtrados];
  if (ordenacao === 'nome-asc') {
    ordenados.sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-PT'));
  } else if (ordenacao === 'preco-asc') {
    ordenados.sort((a, b) => Number(a.preco || 0) - Number(b.preco || 0));
  } else if (ordenacao === 'preco-desc') {
    ordenados.sort((a, b) => Number(b.preco || 0) - Number(a.preco || 0));
  }
  // Ordem comercial fixa por nome: não depende de SKU nem da ordem recebida da base de dados.
  const prioridadeCatalogo = produto => {
    const nome = String(produto.nome || '').toLocaleLowerCase('pt-PT');
    if (/niacinamid[ae]/.test(nome)) return 0;
    if (/gel.*acne|anti.?acne|removedor de acne/.test(nome)) return 1;
    if (/sabonete/.test(nome)) return 2;
    if (/pasta de dentes|dent[ií]fric/.test(nome)) return 3;
    if (/creme.*(m[aã]os|p[eé]s)|m[aã]os e p[eé]s/.test(nome)) return 4;
    if (/pijama/.test(nome)) return 5;
    if (/afiador/.test(nome)) return 6;
    if (/escova.*(t[eé]nis|sapatos)/.test(nome)) return 7;
    if (/dual.?port|hub usb/.test(nome)) return 8;
    return 99;
  };
  const ordenarCatalogo = lista => lista.sort((a, b) =>
    prioridadeCatalogo(a) - prioridadeCatalogo(b) ||
    String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-PT')
  );
  // A ordem comercial personalizada só se aplica ao modo padrão. Quando o cliente
  // escolhe nome ou preço, respeitamos integralmente a ordenação seleccionada.
  if (ordenacao === 'padrao') {
    ordenados.sort((a, b) =>
      prioridadeCatalogo(a) - prioridadeCatalogo(b) ||
      String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-PT')
    );
  }
  const cuidadosPessoais = ordenados.filter(p => !['Saúde e bem-estar', 'Outros produtos'].includes(categoriaProduto(p)));
  const saudeBemEstar = ordenados.filter(p => categoriaProduto(p) === 'Saúde e bem-estar');
  const outrosProdutos = ordenados.filter(p => categoriaProduto(p) === 'Outros produtos');
  grelha.replaceChildren();
  const contagem = document.getElementById('contagem-produtos');
  if (contagem) contagem.textContent = `${filtrados.length} de ${catalogoProdutos.length} produtos`;
  const resultado = document.getElementById('resultado-filtros');
  if (resultado) resultado.textContent = termo || categoria !== 'todas' || disponibilidade !== 'todas' ? `${filtrados.length} resultado(s) encontrado(s)` : 'Explore os produtos disponíveis e por encomenda.';
  const grupos = [
    {titulo:'Cuidados pessoais', descricao:'Produtos para os cuidados da pele, cabelo, corpo e higiene pessoal.', produtos:cuidadosPessoais},
    {titulo:'Saúde e bem-estar', descricao:'Produtos destinados ao bem-estar e aos cuidados específicos de saúde.', produtos:saudeBemEstar},
    {titulo:'Outros produtos', descricao:'Utensílios, acessórios e restantes artigos.', produtos:outrosProdutos}
  ];
  grupos.forEach(grupo => {
    if (!grupo.produtos.length) return;
    const secao = criarElemento('section', 'grupo-catalogo');
    const cabecalho = criarElemento('div', 'seccao-titulo');
    cabecalho.append(criarElemento('h3', '', grupo.titulo));
    secao.append(cabecalho, criarElemento('p', '', grupo.descricao));
    const grelhaGrupo = criarElemento('div', 'grelha-produtos');
    grupo.produtos.forEach(produto => grelhaGrupo.append(criarCartaoProduto(produto)));
    secao.append(grelhaGrupo);
    grelha.append(secao);
  });
  if (!filtrados.length) grelha.append(criarElemento('p', 'vazio', catalogoProdutos.length ? 'Não encontrámos produtos com estes filtros. Experimente outra pesquisa.' : 'Ainda não existem produtos disponíveis. Volte em breve.'));
}
async function carregarCatalogo() {
  const grelha = document.getElementById('grelha-produtos');
  if (!grelha) return;
  try {
    const resposta = await fetch('/api/produtos', {cache:'no-store'});
    if (!resposta.ok) throw new Error('Falha ao carregar produtos');
    catalogoProdutos = await resposta.json();
    preencherCategorias(catalogoProdutos);
    renderizarAtalhosCategorias(catalogoProdutos);
    renderizarCatalogo();
  } catch (erro) {
    grelha.textContent = 'Não foi possível carregar os produtos. Tente novamente mais tarde.';
    console.error(erro);
  }
}

function iniciarEfeitoImagens3D() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const selector = '.banner-image, .cartao-produto-imagem img, .imagem-detalhe-produto';
  if (!('IntersectionObserver' in window)) {
    document.querySelectorAll(selector).forEach(img => img.classList.add('is-in-view'));
    return;
  }
  const observador = new IntersectionObserver(entradas => {
    entradas.forEach(entrada => {
      if (!entrada.isIntersecting) return;
      entrada.target.classList.add('is-in-view');
      observador.unobserve(entrada.target);
    });
  }, {rootMargin:'80px 0px', threshold:0.08});
  const observar = img => {
    if (!(img instanceof HTMLImageElement) || img.dataset.scroll3d === '1') return;
    img.dataset.scroll3d = '1';
    img.classList.add('scroll-3d');
    observador.observe(img);
  };
  document.querySelectorAll(selector).forEach(observar);
  if ('MutationObserver' in window) {
    new MutationObserver(mudancas => mudancas.forEach(mudanca => {
      mudanca.addedNodes.forEach(no => {
        if (!(no instanceof Element)) return;
        if (no.matches?.(selector)) observar(no);
        no.querySelectorAll?.(selector).forEach(observar);
      });
    })).observe(document.body, {childList:true,subtree:true});
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  atualizarContagemCarrinho();
  iniciarCarrosselDestaques();
  document.getElementById('pesquisa-produtos')?.addEventListener('input', renderizarCatalogo);
  document.getElementById('filtro-categoria')?.addEventListener('change', () => {
    renderizarCatalogo();
    renderizarAtalhosCategorias(catalogoProdutos);
  });
  document.getElementById('filtro-disponibilidade')?.addEventListener('change', renderizarCatalogo);
  document.getElementById('ordenar-produtos')?.addEventListener('change', renderizarCatalogo);
  await Promise.all([carregarDadosLoja(), carregarCatalogo()]);
  iniciarEfeitoImagens3D();
});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
