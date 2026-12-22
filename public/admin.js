const CHAVE_TOKEN = 'stelanes_admin_token';

function obterToken() {
  return localStorage.getItem(CHAVE_TOKEN) || '';
}

async function pedidoAutenticado(caminho, opcoes = {}) {
  const resposta = await fetch(caminho, {
    ...opcoes,
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': obterToken(),
      ...(opcoes.headers || {}),
    },
  });
  if (resposta.status === 401) throw new Error('não autorizado');
  return resposta;
}

// ---------- Portão de acesso ----------

async function validarToken(token) {
  const resposta = await fetch('/api/admin/verify', { headers: { 'x-admin-token': token } });
  return resposta.ok;
}

document.getElementById('form-gate').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const token = document.getElementById('campo-token').value.trim();
  const erro = document.getElementById('erro-gate');
  erro.textContent = '';

  const valido = await validarToken(token);
  if (!valido) {
    erro.textContent = 'Código incorreto. Tente novamente.';
    return;
  }
  localStorage.setItem(CHAVE_TOKEN, token);
  entrarNoPainel();
});

async function entrarNoPainel() {
  document.getElementById('gate-admin').hidden = true;
  document.getElementById('painel-admin').hidden = false;
  await Promise.all([carregarProdutosAdmin(), carregarLojaAdmin()]);
  await carregarPedidosAdmin();
}

// ---------- Abas ----------

document.querySelectorAll('.aba-botao').forEach((botao) => {
  botao.addEventListener('click', () => {
    document.querySelectorAll('.aba-botao').forEach((b) => b.classList.remove('ativa'));
    botao.classList.add('ativa');
    ['produtos', 'pedidos', 'loja'].forEach((nome) => {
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

document.getElementById('form-produto').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const mensagem = document.getElementById('mensagem-produto');
  mensagem.textContent = '';
  mensagem.className = 'mensagem-estado';

  const corpo = {
    nome: document.getElementById('produto-nome').value.trim(),
    preco: Number(document.getElementById('produto-preco').value),
    estoque: Number(document.getElementById('produto-estoque').value) || 0,
    imagem: document.getElementById('produto-imagem').value.trim(),
    descricao: document.getElementById('produto-descricao').value.trim(),
  };

  try {
    const resposta = await pedidoAutenticado('/api/produtos', { method: 'POST', body: JSON.stringify(corpo) });
    if (!resposta.ok) throw new Error('falha ao criar');
    evento.target.reset();
    document.getElementById('produto-estoque').value = 1;
    mensagem.textContent = 'Produto adicionado ✓';
    mensagem.classList.add('sucesso');
    carregarProdutosAdmin();
  } catch (erro) {
    mensagem.textContent = 'Não foi possível adicionar o produto.';
    mensagem.classList.add('erro');
  }
});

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
      const itensTexto = (pedido.itens || []).map((i) => `${i.quantidade}× ${i.nome}`).join(', ');
      const proximo = PROXIMO_ESTADO[pedido.status];

      linha.innerHTML = `
        <td>#${pedido.numero || pedido.id}</td>
        <td>${pedido.cliente?.nome || 'Cliente'}<br><span style="color:var(--cor-texto-suave); font-size:0.78rem;">${pedido.cliente?.telefone || ''}</span></td>
        <td>${itensTexto}</td>
        <td>${formatarKz(pedido.total)}</td>
        <td><span class="etiqueta-estado etiqueta-${pedido.status}">${pedido.status}</span></td>
        <td>
          ${proximo ? `<button class="acao-linha" data-acao="avancar">${proximo.rotulo}</button>` : ''}
          ${pedido.status !== 'cancelada' && pedido.status !== 'concluida' ? `<button class="acao-linha" data-acao="cancelar">Cancelar</button>` : ''}
        </td>
      `;

      if (proximo) {
        linha.querySelector('[data-acao="avancar"]').addEventListener('click', () => atualizarEstadoPedido(pedido.id, proximo.destino));
      }
      const botaoCancelar = linha.querySelector('[data-acao="cancelar"]');
      if (botaoCancelar) {
        botaoCancelar.addEventListener('click', () => atualizarEstadoPedido(pedido.id, 'cancelada'));
      }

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

// ---------- Arranque ----------

(async function iniciar() {
  const token = obterToken();
  if (token && (await validarToken(token))) {
    entrarNoPainel();
  }
})();
