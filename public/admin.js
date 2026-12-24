async function pedidoAutenticado(caminho, opcoes = {}) {
  const resposta = await fetch(caminho, {
    ...opcoes,
    credentials: 'same-origin',
    headers: {'Content-Type':'application/json', ...(opcoes.headers || {})},
  });
  if (resposta.status === 401) throw new Error('Sessão expirada. Entre novamente.');
  return resposta;
}

// Chave e impressão do pedido persistidas para repetir apenas o mesmo conteúdo.
function chaveOperacao(form, payload) {
  const nome = 'stelanes:operacao:' + form.id;
  const impressao = JSON.stringify(payload);
  const guardado = localStorage.getItem(nome);
  let registo = null;
  if (guardado) {
    try { registo = JSON.parse(guardado); } catch { registo = { chave: guardado }; }
  }
  // Se os dados mudaram após uma tentativa incerta, não renovar silenciosamente a chave:
  // isso poderia duplicar uma operação que o servidor já concluiu.
  if (registo && registo.chave && registo.impressao && registo.impressao !== impressao) {
    const confirmado = window.confirm(
      'Os dados deste formulário foram alterados desde a última tentativa. ' +
      'A operação anterior pode já ter sido registada. Verifique primeiro a lista de vendas/caixa. ' +
      'Só escolha OK se confirmou que a operação anterior NÃO foi registada.'
    );
    if (!confirmado) throw new Error('Operação interrompida. Verifique o registo anterior antes de tentar novamente.');
    registo = { chave: crypto.randomUUID(), impressao };
  } else if (!registo || !registo.chave) {
    registo = { chave: crypto.randomUUID(), impressao };
  } else if (!registo.impressao) {
    registo.impressao = impressao;
  }
  localStorage.setItem(nome, JSON.stringify(registo));
  return registo.chave;
}
function concluirOperacao(form) {
  localStorage.removeItem('stelanes:operacao:' + form.id);
}

// ---------- Portão de acesso ----------

async function validarSessao() {
  const resposta = await fetch('/api/admin/verify', {credentials:'same-origin', cache:'no-store'});
  return resposta.ok;
}

document.getElementById('form-gate').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const token = document.getElementById('campo-token').value.trim();
  const erro = document.getElementById('erro-gate');
  const lembrar = document.getElementById('manter-sessao').checked;
  erro.textContent = '';
  try {
    const resposta = await fetch('/api/admin/login', {
      method:'POST', credentials:'same-origin',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({token, lembrar})
    });
    if (!resposta.ok) throw new Error('Código incorrecto. Tente novamente.');
    document.getElementById('campo-token').value = '';
    entrarNoPainel();
  } catch (e) {
    erro.textContent = e.message || 'Não foi possível iniciar sessão.';
  }
});

document.getElementById('terminar-sessao').addEventListener('click', async () => {
  await fetch('/api/admin/logout', {method:'POST', credentials:'same-origin'});
  document.getElementById('painel-admin').hidden = true;
  document.getElementById('gate-admin').hidden = false;
  document.getElementById('campo-token').value = '';
});

async function entrarNoPainel() {
  document.getElementById('gate-admin').hidden = true;
  document.getElementById('painel-admin').hidden = false;
  await Promise.all([carregarProdutosAdmin(), carregarLojaAdmin()]);
  await carregarPedidosAdmin();
  await Promise.all([carregarVendasAdmin(), carregarCaixaAdmin(), prepararFormularioVenda()]);
}

// ---------- Abas ----------

document.querySelectorAll('.aba-botao').forEach((botao) => {
  botao.addEventListener('click', () => {
    document.querySelectorAll('.aba-botao').forEach((b) => b.classList.remove('ativa'));
    botao.classList.add('ativa');
    ['produtos', 'pedidos', 'vendas', 'caixa', 'campanhas', 'loja'].forEach((nome) => {
      document.getElementById(`aba-${nome}`).hidden = nome !== botao.dataset.aba;
    });
  });
});

// ---------- Produtos ----------

async function carregarProdutosAdmin() {
  const resposta = await fetch('/api/produtos', { cache: 'no-store' });
  if (!resposta.ok) throw new Error('Não foi possível carregar os produtos.');
  const produtos = await resposta.json();
  const corpo = document.getElementById('tabela-produtos');
  corpo.innerHTML = '';
  produtos.forEach((produto) => {
    const linha = document.createElement('tr');
    const nome = document.createElement('td'); nome.textContent = produto.nome;
    const preco = document.createElement('td'); preco.textContent = formatarKz(produto.preco);
    const stock = document.createElement('td'); stock.textContent = String(produto.estoque);
    const disponibilidade = document.createElement('td');
    disponibilidade.textContent = ({por_encomenda:'Por encomenda',em_angola:'Em Angola',em_transito:'Em trânsito'})[produto.disponibilidade] || '—';
    const acoes = document.createElement('td');
    const editar = document.createElement('button');
    editar.type = 'button'; editar.className = 'acao-linha'; editar.textContent = 'Editar preço/estado';
    editar.addEventListener('click', () => editarProduto(produto));
    acoes.appendChild(editar);
    linha.append(nome, preco, stock, disponibilidade, acoes);
    corpo.appendChild(linha);
  });
}

// A gestão de produtos é apenas por edição dos produtos existentes.
// Não existe formulário para adicionar ou remover produtos neste painel.

async function editarProduto(produto) {
  const novoPreco = prompt(`Novo preço para "${produto.nome}" (Kz):`, String(produto.preco));
  if (novoPreco === null) return;
  if (novoPreco.trim() === '' || !Number.isFinite(Number(novoPreco)) || Number(novoPreco) < 0) {
    alert('Introduza um preço válido. Nenhuma alteração foi feita.');
    return;
  }
  const estados = ['por_encomenda', 'em_angola', 'em_transito'];
  const indiceActual = Math.max(0, estados.indexOf(produto.disponibilidade));
  const escolha = prompt('Disponibilidade:\\n1 - Por encomenda\\n2 - Em Angola\\n3 - Em trânsito\\n\\nIndique 1, 2 ou 3:', String(indiceActual + 1));
  if (escolha === null) return;
  const indice = Number(escolha) - 1;
  if (!Number.isInteger(indice) || indice < 0 || indice > 2) {
    alert('Escolha inválida. Nenhuma alteração foi feita.');
    return;
  }
  try {
    const resposta = await pedidoAutenticado(`/api/produtos/${produto.id}`, {
      method: 'PUT',
      body: JSON.stringify({ preco: Number(novoPreco), disponibilidade: estados[indice] }),
    });
    if (!resposta.ok) throw new Error('Não foi possível actualizar o produto.');
    await carregarProdutosAdmin();
    alert('Produto actualizado com sucesso.');
  } catch (erro) {
    alert(erro.message || 'Não foi possível actualizar o produto.');
  }
}

// ---------- Pedidos ----------

const PROXIMO_ESTADO = {
  pendente: { rotulo: 'Confirmar encomenda', destino: 'confirmada' },
  confirmada: { rotulo: 'Concluir venda', destino: 'concluida' },
  concluida: null,
  cancelada: null,
};

async function carregarPedidosAdmin() {
  const resposta = await pedidoAutenticado('/api/pedidos');
  const pedidos = await resposta.json();
  const corpo = document.getElementById('tabela-pedidos');
  corpo.innerHTML = '';

  if (pedidos.length === 0) {
    corpo.innerHTML = '<tr><td colspan="6">Ainda sem pedidos.</td></tr>';
    return;
  }

  pedidos.forEach((pedido) => {
    const linha = document.createElement('tr');
    const numero = document.createElement('td');
    numero.textContent = '#' + (pedido.numero || pedido.id);
    const cliente = document.createElement('td');
    const nomeCliente = document.createElement('div');
    nomeCliente.textContent = pedido.cliente?.nome || 'Cliente';
    const telefoneCliente = document.createElement('div');
    telefoneCliente.textContent = pedido.cliente?.telefone || '';
    telefoneCliente.style.color = 'var(--cor-texto-suave)';
    telefoneCliente.style.fontSize = '0.78rem';
    cliente.append(nomeCliente, telefoneCliente);
    const produtos = document.createElement('td');
    produtos.textContent = (pedido.itens || []).map((i) => String(i.quantidade) + '× ' + String(i.nome || '')).join(', ');
    const total = document.createElement('td');
    total.textContent = formatarKz(pedido.total);
    const estado = document.createElement('td');
    const etiqueta = document.createElement('span');
    etiqueta.className = 'etiqueta-estado etiqueta-' + pedido.status;
    etiqueta.textContent = pedido.status;
    estado.appendChild(etiqueta);
    const acoes = document.createElement('td');
    const proximo = PROXIMO_ESTADO[pedido.status];
    if (proximo) {
      const avancar = document.createElement('button');
      avancar.type = 'button';
      avancar.className = 'acao-linha';
      avancar.textContent = proximo.rotulo;
      avancar.addEventListener('click', () => atualizarEstadoPedido(pedido.id, proximo.destino));
      acoes.appendChild(avancar);
    }
    if (pedido.status !== 'cancelada' && pedido.status !== 'concluida') {
      const cancelar = document.createElement('button');
      cancelar.type = 'button';
      cancelar.className = 'acao-linha';
      cancelar.textContent = 'Cancelar';
      cancelar.addEventListener('click', () => atualizarEstadoPedido(pedido.id, 'cancelada'));
      acoes.appendChild(cancelar);
    }
    linha.append(numero, cliente, produtos, total, estado, acoes);
    corpo.appendChild(linha);
  });
}

async function atualizarEstadoPedido(id, novoEstado) {
  try {
    await pedidoAutenticado(`/api/pedidos/${id}`, { method: 'PUT', body: JSON.stringify({ status: novoEstado }) });
    carregarPedidosAdmin();
  } catch {
    alert('Não foi possível atualizar o pedido.');
  }
}


function formatarData(data) {
  if (!data) return '—';
  const d = new Date(data);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-PT');
}

async function carregarVendasAdmin() {
  const estado = document.getElementById('estado-vendas');
  const corpo = document.getElementById('tabela-vendas');
  try {
    const resposta = await pedidoAutenticado('/api/vendas', {cache:'no-store'});
    if (!resposta.ok) throw new Error('Não foi possível carregar as vendas.');
    const vendas = await resposta.json();
    corpo.replaceChildren();
    const concluidas = vendas.filter(v => v.estado === 'concluida');
    const total = concluidas.reduce((s,v) => s + v.total, 0);
    document.getElementById('total-vendas').textContent = formatarKz(total);
    document.getElementById('quantidade-vendas').textContent = String(concluidas.length);
    if (!vendas.length) {
      const tr=document.createElement('tr'); const td=document.createElement('td');
      td.colSpan=7; td.textContent='Ainda não existem vendas registadas.'; tr.appendChild(td); corpo.appendChild(tr);
    }
    vendas.forEach(v => {
      const tr=document.createElement('tr');
      const cells=[
        '#'+(v.numero || v.id)+' — '+formatarData(v.data),
        (v.itens || []).map(i => i.quantidade+'× '+i.nome).join(', '),
        formatarKz(v.total),
        formatarKz(v.recebido)+' / '+formatarKz(v.saldo),
        v.origem === 'historica' ? 'Histórica' : 'Normal',
        v.stockContabilizado ? 'Já contabilizado' : 'Movimenta stock'
      ];
      cells.forEach(value => { const td=document.createElement('td'); td.textContent=value; tr.appendChild(td); });
      if (v.saldo > 0 && v.estado === 'concluida') {
        const acao=document.createElement('td');
        const botao=document.createElement('button');botao.type='button';botao.className='acao-linha';botao.textContent='Receber prestação';
        botao.addEventListener('click',()=>{document.getElementById('recebimento-venda').value=v.id;document.getElementById('recebimento-valor').focus();});
        acao.appendChild(botao);tr.appendChild(acao);
      } else { const acao=document.createElement('td'); acao.textContent='—'; tr.appendChild(acao); }
      corpo.appendChild(tr);
    });
    estado.textContent='Dados actualizados.';
    estado.className='mensagem-estado sucesso';
  } catch(e) {
    estado.textContent=e.message || 'Não foi possível carregar as vendas.';
    estado.className='mensagem-estado erro';
  }
}

async function carregarCaixaAdmin() {
  const estado=document.getElementById('estado-caixa');
  const corpo=document.getElementById('tabela-caixa');
  try {
    const resposta=await pedidoAutenticado('/api/caixa', {cache:'no-store'});
    if (!resposta.ok) throw new Error('Não foi possível carregar o caixa.');
    const movimentos=await resposta.json();
    corpo.replaceChildren();
    const entradas=movimentos.filter(m=>m.tipo==='entrada').reduce((s,m)=>s+m.valor,0);
    const saidas=movimentos.filter(m=>m.tipo==='saida').reduce((s,m)=>s+m.valor,0);
    document.getElementById('total-entradas').textContent=formatarKz(entradas);
    document.getElementById('total-saidas').textContent=formatarKz(saidas);
    document.getElementById('saldo-caixa').textContent=formatarKz(entradas-saidas);
    if (!movimentos.length) {
      const tr=document.createElement('tr'); const td=document.createElement('td');
      td.colSpan=5; td.textContent='Ainda não existem movimentos de caixa.'; tr.appendChild(td); corpo.appendChild(tr);
    }
    movimentos.forEach(m=>{
      const tr=document.createElement('tr');
      [formatarData(m.data), (m.tipo==='entrada'?'Entrada':'Saída')+' — '+m.categoria,
       m.descricao || '—', m.metodo || '—', formatarKz(m.valor)]
       .forEach(value=>{const td=document.createElement('td');td.textContent=value;tr.appendChild(td);});
      corpo.appendChild(tr);
    });
    estado.textContent='Dados actualizados.';
    estado.className='mensagem-estado sucesso';
  } catch(e) {
    estado.textContent=e.message || 'Não foi possível carregar o caixa.';
    estado.className='mensagem-estado erro';
  }
}


const itensHistoricos = [];
function actualizarResumoHistorico() {
  const total=itensHistoricos.reduce((s,i)=>s+i.quantidade*i.preco,0);
  document.getElementById('total-historico').textContent=formatarKz(total);
  const lista=document.getElementById('lista-itens-historicos');
  lista.replaceChildren();
  itensHistoricos.forEach((i,idx)=>{
    const li=document.createElement('li');
    li.textContent=i.quantidade+' × '+i.nome+' — '+formatarKz(i.preco);
    const remover=document.createElement('button');
    remover.type='button'; remover.className='acao-linha'; remover.textContent='Remover';
    remover.addEventListener('click',()=>{itensHistoricos.splice(idx,1);actualizarResumoHistorico();});
    li.appendChild(remover);lista.appendChild(li);
  });
}
document.getElementById('adicionar-item-historico').addEventListener('click',()=>{
  const nome=document.getElementById('historica-produto').value.trim();
  const quantidade=Number(document.getElementById('historica-quantidade').value);
  const preco=Number(document.getElementById('historica-preco').value);
  if(!nome || !Number.isFinite(quantidade) || quantidade<=0 || !Number.isFinite(preco) || preco<0) {
    alert('Preencha produto, quantidade e preço unitário correctamente.');return;
  }
  itensHistoricos.push({nome,quantidade,preco});
  document.getElementById('historica-produto').value='';
  document.getElementById('historica-quantidade').value='1';
  document.getElementById('historica-preco').value='';
  actualizarResumoHistorico();
});
document.getElementById('form-venda-historica').addEventListener('submit',async evento=>{
  evento.preventDefault();
  const msg=document.getElementById('mensagem-venda-historica');
  const recebido=Number(document.getElementById('historica-recebido').value);
  const total=itensHistoricos.reduce((s,i)=>s+i.quantidade*i.preco,0);
  if(!itensHistoricos.length){msg.textContent='Adicione pelo menos um artigo.';return;}
  if(Math.round(total*100)!==Math.round(recebido*100)){msg.textContent='O valor recebido deve corresponder ao total dos artigos.';return;}
  msg.textContent='A guardar…';
  try{
    const payloadHistorico = {
      data:document.getElementById('historica-data').value,
      meioPagamento:document.getElementById('historica-meio').value,
      valorRecebido:recebido,notas:document.getElementById('historica-notas').value,itens:itensHistoricos
    };
    const r=await pedidoAutenticado('/api/vendas/historicas',{method:'POST',body:JSON.stringify({
      ...payloadHistorico,request_key:chaveOperacao(evento.target,payloadHistorico)
    })});
    const result=await r.json();if(!r.ok)throw new Error(result.erro || 'Não foi possível guardar.');
    concluirOperacao(evento.target);
    msg.textContent='Venda histórica registada. O stock não foi alterado.';
    itensHistoricos.splice(0);evento.target.reset();actualizarResumoHistorico();
    await Promise.all([carregarVendasAdmin(),carregarCaixaAdmin()]);
  }catch(e){msg.textContent=e.message;}
});
document.getElementById('form-despesa').addEventListener('submit',async evento=>{
  evento.preventDefault();
  const msg=document.getElementById('mensagem-despesa');msg.textContent='A guardar…';
  try{
    const payloadDespesa = {
      data:document.getElementById('despesa-data').value,
      categoria:document.getElementById('despesa-categoria').value,
      valor:Number(document.getElementById('despesa-valor').value),
      meioPagamento:document.getElementById('despesa-meio').value,
      descricao:document.getElementById('despesa-descricao').value
    };
    const r=await pedidoAutenticado('/api/caixa',{method:'POST',body:JSON.stringify({
      ...payloadDespesa,request_key:chaveOperacao(evento.target,payloadDespesa)
    })});
    const result=await r.json();if(!r.ok)throw new Error(result.erro || 'Não foi possível registar.');
    concluirOperacao(evento.target);
    msg.textContent='Despesa registada.';
    evento.target.reset();await carregarCaixaAdmin();
  }catch(e){msg.textContent=e.message;}
});


const itensVenda = [];
let catalogoVenda = [];
async function prepararFormularioVenda() {
  const resposta=await fetch('/api/produtos',{cache:'no-store'});
  if(!resposta.ok) throw new Error('Não foi possível carregar produtos.');
  catalogoVenda=await resposta.json();
  const select=document.getElementById('venda-produto');select.replaceChildren();
  catalogoVenda.forEach(p=>{
    const option=document.createElement('option');option.value=p.id;
    option.textContent=p.nome+' — '+formatarKz(p.preco)+' (stock: '+p.estoque+')';
    select.appendChild(option);
  });
}
function actualizarItensVenda() {
  const lista=document.getElementById('lista-itens-venda');lista.replaceChildren();
  itensVenda.forEach((item,index)=>{
    const p=catalogoVenda.find(x=>x.id===item.produtoId);
    const li=document.createElement('li');li.textContent=item.quantidade+' × '+(p?.nome || 'Produto')+' — '+formatarKz(item.quantidade*(p?.preco || 0));
    const b=document.createElement('button');b.type='button';b.className='acao-linha';b.textContent='Remover';
    b.addEventListener('click',()=>{itensVenda.splice(index,1);actualizarItensVenda();});
    li.appendChild(b);lista.appendChild(li);
  });
}
document.getElementById('adicionar-item-venda').addEventListener('click',()=>{
  const produtoId=document.getElementById('venda-produto').value;
  const quantidade=Number(document.getElementById('venda-quantidade').value);
  if(!produtoId || !Number.isFinite(quantidade) || quantidade<=0){alert('Escolha um produto e uma quantidade válida.');return;}
  itensVenda.push({produtoId,quantidade});actualizarItensVenda();
});
document.getElementById('form-venda-normal').addEventListener('submit',async e=>{
  e.preventDefault();const msg=document.getElementById('mensagem-venda-normal');
  if(!itensVenda.length){msg.textContent='Adicione pelo menos um artigo.';return;}
  msg.textContent='A validar stock e a registar…';
  try{
    const payloadVenda = {
      data:document.getElementById('venda-data').value,
      meioPagamento:document.getElementById('venda-meio').value,
      valorRecebido:Number(document.getElementById('venda-recebido').value || 0),
      notas:document.getElementById('venda-notas').value,itens:itensVenda
    };
    const r=await pedidoAutenticado('/api/vendas',{method:'POST',body:JSON.stringify({
      ...payloadVenda,request_key:chaveOperacao(e.target,payloadVenda)
    })});
    const data=await r.json();if(!r.ok)throw new Error(data.erro || 'Não foi possível registar venda.');
    concluirOperacao(e.target);
    msg.textContent='Venda '+data.sale_number+' registada. Total: '+formatarKz(Number(data.total))+'. Em dívida: '+formatarKz(Number(data.balance_due))+'.';
    itensVenda.splice(0);e.target.reset();actualizarItensVenda();
    await Promise.all([carregarVendasAdmin(),carregarCaixaAdmin(),carregarProdutosAdmin(),prepararFormularioVenda()]);
  }catch(err){msg.textContent=err.message;}
});
document.getElementById('form-recebimento').addEventListener('submit',async e=>{
  e.preventDefault();const msg=document.getElementById('mensagem-recebimento');msg.textContent='A registar…';
  try{
    const id=document.getElementById('recebimento-venda').value.trim();
    const payloadRecebimento = {
      sale_id:id,
      valor:Number(document.getElementById('recebimento-valor').value),
      meioPagamento:document.getElementById('recebimento-meio').value
    };
    const r=await pedidoAutenticado('/api/vendas/'+encodeURIComponent(id)+'/recebimentos',{method:'POST',body:JSON.stringify({
      valor:payloadRecebimento.valor,meioPagamento:payloadRecebimento.meioPagamento,
      request_key:chaveOperacao(e.target,payloadRecebimento)
    })});
    const data=await r.json();if(!r.ok)throw new Error(data.erro || 'Não foi possível registar recebimento.');
    concluirOperacao(e.target);
    msg.textContent='Recebimento registado. Saldo em dívida: '+formatarKz(Number(data.balance_due))+'.';
    e.target.reset();await Promise.all([carregarVendasAdmin(),carregarCaixaAdmin()]);
  }catch(err){msg.textContent=err.message;}
});
// ---------- Dados da loja ----------

async function carregarLojaAdmin() {
  const resposta = await fetch('/api/loja');
  const loja = await resposta.json();
  document.getElementById('loja-nome').value = loja.nome || '';
  document.getElementById('loja-whatsapp').value = loja.whatsapp || '';
  document.getElementById('loja-descricao').value = loja.descricao || '';
  document.getElementById('loja-iban').value = loja.pagamento?.transferencia?.iban || '';
  document.getElementById('loja-mbway').value = loja.pagamento?.mbway?.numero || '';
  document.getElementById('loja-instrucoes').value = loja.pagamento?.instrucoes || '';
  const campanhas = Array.isArray(loja.campanhas) ? loja.campanhas : [];
  for (let i = 0; i < 3; i++) {
    const campanha = campanhas[i] || {};
    const numero = i + 1;
    document.getElementById(`campanha-${numero}-titulo`).value = campanha.titulo || '';
    document.getElementById(`campanha-${numero}-texto`).value = campanha.texto || '';
    document.getElementById(`campanha-${numero}-etiqueta`).value = campanha.etiqueta || '';
    document.getElementById(`campanha-${numero}-botao`).value = campanha.botao || '';
    document.getElementById(`campanha-${numero}-imagem`).value = campanha.imagem || '';
  }
}

document.getElementById('form-loja').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const mensagem = document.getElementById('mensagem-loja');
  mensagem.textContent = '';
  mensagem.className = 'mensagem-estado';

  const respostaAtual = await fetch('/api/loja');
  const atual = await respostaAtual.json();

  const corpo = {
    nome: document.getElementById('loja-nome').value.trim(),
    whatsapp: document.getElementById('loja-whatsapp').value.trim(),
    descricao: document.getElementById('loja-descricao').value.trim(),
    pagamento: {
      ...atual.pagamento,
      transferencia: { ...atual.pagamento?.transferencia, iban: document.getElementById('loja-iban').value.trim() },
      mbway: { numero: document.getElementById('loja-mbway').value.trim() },
      instrucoes: document.getElementById('loja-instrucoes').value.trim(),
    },
  };

  try {
    const resposta = await pedidoAutenticado('/api/loja', { method: 'PUT', body: JSON.stringify(corpo) });
    if (!resposta.ok) throw new Error('falha');
    mensagem.textContent = 'Alterações guardadas ✓';
    mensagem.classList.add('sucesso');
  } catch {
    mensagem.textContent = 'Não foi possível guardar as alterações.';
    mensagem.classList.add('erro');
  }
});


document.getElementById('form-campanhas').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const mensagem = document.getElementById('mensagem-campanhas');
  mensagem.textContent = '';
  mensagem.className = 'mensagem-estado';
  const respostaAtual = await fetch('/api/loja', {cache:'no-store'});
  if (!respostaAtual.ok) {
    mensagem.textContent = 'Não foi possível carregar as definições actuais da loja.';
    mensagem.classList.add('erro');
    return;
  }
  const actual = await respostaAtual.json();
  const campanhas = [];
  for (let i = 1; i <= 3; i++) {
    const campo = id => document.getElementById(`campanha-${i}-${id}`).value.trim();
    const imagem = campo('imagem');
    if (imagem && !/^\/product-images\/[a-zA-Z0-9._-]+$/.test(imagem)) {
      mensagem.textContent = 'A fotografia deve usar um caminho válido dentro de /product-images/.';
      mensagem.classList.add('erro');
      return;
    }
    campanhas.push({titulo:campo('titulo'), texto:campo('texto'), etiqueta:campo('etiqueta'), botao:campo('botao'), imagem});
  }
  try {
    const resposta = await pedidoAutenticado('/api/loja', {method:'PUT', body:JSON.stringify({...actual, campanhas})});
    if (!resposta.ok) throw new Error('Não foi possível guardar as campanhas.');
    mensagem.textContent = 'Campanhas guardadas. Actualize a loja para ver as alterações.';
    mensagem.classList.add('sucesso');
  } catch (erro) {
    mensagem.textContent = erro.message || 'Não foi possível guardar as campanhas.';
    mensagem.classList.add('erro');
  }
});

// ---------- Arranque ----------

(async function iniciar() {
  if (await validarSessao()) entrarNoPainel();
})();
