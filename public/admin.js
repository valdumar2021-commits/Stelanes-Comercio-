/* STELANES — Administração segura */
async function pedidoAutenticado(caminho, opcoes = {}) {
  const resposta = await fetch(caminho, {
    ...opcoes, credentials: 'same-origin',
    headers: {'Content-Type':'application/json', ...(opcoes.headers || {})}
  });
  if (resposta.status === 401) throw new Error('Sessão expirada. Entre novamente.');
  return resposta;
}
const porId = id => document.getElementById(id);
const texto = (tag, valor, classe) => {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  el.textContent = valor == null ? '' : String(valor);
  return el;
};
const kz = valor => typeof formatarKz === 'function'
  ? formatarKz(Number(valor) || 0)
  : new Intl.NumberFormat('pt-PT').format(Number(valor) || 0) + ' Kz';

async function validarSessao() {
  try { return (await fetch('/api/admin/verify', {credentials:'same-origin',cache:'no-store'})).ok; }
  catch { return false; }
}
porId('form-gate').addEventListener('submit', async e => {
  e.preventDefault();
  const erro = porId('erro-gate');
  erro.textContent = '';
  try {
    const r = await fetch('/api/admin/login', {
      method:'POST', credentials:'same-origin',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({token:porId('campo-token').value.trim(),lembrar:porId('manter-sessao')?.checked === true})
    });
    if (!r.ok) throw new Error('Código incorrecto. Tente novamente.');
    porId('campo-token').value = '';
    await entrarNoPainel();
  } catch (err) { erro.textContent = err.message || 'Não foi possível iniciar sessão.'; }
});
porId('terminar-sessao')?.addEventListener('click', async () => {
  try { await fetch('/api/admin/logout',{method:'POST',credentials:'same-origin'}); } finally {
    porId('painel-admin').hidden = true; porId('gate-admin').hidden = false;
  }
});

document.querySelectorAll('.aba-botao').forEach(botao => botao.addEventListener('click', () => {
  document.querySelectorAll('.aba-botao').forEach(b => b.classList.toggle('ativa', b === botao));
  document.querySelectorAll('[data-seccao-admin]').forEach(sec => { sec.hidden = sec.id !== 'aba-' + botao.dataset.aba; });
}));

async function entrarNoPainel() {
  porId('gate-admin').hidden = true; porId('painel-admin').hidden = false;
  await Promise.all([carregarProdutosAdmin(),carregarPedidosAdmin(),carregarLojaAdmin()]);
}
async function carregarProdutosAdmin() {
  const r = await fetch('/api/produtos',{cache:'no-store'});
  if (!r.ok) throw new Error('Não foi possível carregar os produtos.');
  const produtos = await r.json(), corpo = porId('tabela-produtos');
  corpo.replaceChildren();
  produtos.forEach(p => {
    const tr = document.createElement('tr');
    [p.nome,kz(p.preco),String(p.estoque ?? 0),({por_encomenda:'Por encomenda',em_angola:'Em Angola',em_transito:'Em trânsito'})[p.disponibilidade] || '—']
      .forEach(v => tr.appendChild(texto('td',v)));
    const td = document.createElement('td'), b = texto('button','Editar','acao-linha');
    b.type='button'; b.addEventListener('click',()=>editarProduto(p)); td.appendChild(b); tr.appendChild(td); corpo.appendChild(tr);
  });
  if (!produtos.length) { const tr=document.createElement('tr'),td=texto('td','Não existem produtos.');td.colSpan=5;tr.appendChild(td);corpo.appendChild(tr); }
}
function editarProduto(produto) {
  const dialog = document.createElement('dialog'); dialog.className='admin-dialogo';
  const form=document.createElement('form');form.method='dialog';form.className='formulario';
  form.appendChild(texto('h2','Editar produto'));
  const descricao=document.createElement('textarea');descricao.value=produto.descricao || '';descricao.maxLength=2000;descricao.setAttribute('aria-label','Descrição');
  const preco=document.createElement('input');preco.type='number';preco.min='0';preco.step='0.01';preco.required=true;preco.value=String(produto.preco);preco.setAttribute('aria-label','Preço em Kz');
  const stock=document.createElement('input');stock.type='number';stock.value=String(produto.estoque ?? 0);stock.disabled=true;stock.setAttribute('aria-label','Stock actual (só leitura)');
  const disponibilidade=document.createElement('select');
  [['por_encomenda','Por encomenda'],['em_angola','Em Angola'],['em_transito','Em trânsito']].forEach(([v,l])=>{const o=new Option(l,v);disponibilidade.add(o);});
  disponibilidade.value=['por_encomenda','em_angola','em_transito'].includes(produto.disponibilidade)?produto.disponibilidade:'por_encomenda';
  const label=(t,el)=>{const l=texto('label',t);l.appendChild(el);return l;};
  form.append(label('Descrição',descricao),label('Preço (Kz)',preco),label('Stock actual — não editável nesta versão',stock),label('Disponibilidade',disponibilidade));
  const erro=texto('p','');erro.setAttribute('role','alert');
  const guardar=texto('button','Guardar alterações','botao botao-principal');guardar.type='submit';
  const cancelar=texto('button','Cancelar','botao botao-secundario');cancelar.type='button';cancelar.addEventListener('click',()=>dialog.close());
  form.append(erro,guardar,cancelar);
  form.addEventListener('submit',async e=>{
    e.preventDefault();const valor=Number(preco.value);
    if(!preco.value.trim() || !Number.isFinite(valor) || valor<0){erro.textContent='Introduza um preço válido igual ou superior a zero.';return;}
    if(descricao.value.length>2000){erro.textContent='A descrição não pode exceder 2.000 caracteres.';return;}
    guardar.disabled=true;
    try{
      const r=await pedidoAutenticado('/api/produtos/'+encodeURIComponent(produto.id),{method:'PUT',body:JSON.stringify({descricao:descricao.value.trim(),preco:valor,disponibilidade:disponibilidade.value})});
      const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.erro || 'Não foi possível guardar.');
      dialog.close();await carregarProdutosAdmin();
    }catch(err){erro.textContent=err.message;guardar.disabled=false;}
  });
  dialog.appendChild(form);document.body.appendChild(dialog);dialog.addEventListener('close',()=>dialog.remove());dialog.showModal();
}
const PROXIMO_ESTADO={pendente:{rotulo:'Confirmar pedido',destino:'confirmada'},confirmada:{rotulo:'Concluir pedido',destino:'concluida'},concluida:null,cancelada:null};
async function carregarPedidosAdmin(){
  const r=await pedidoAutenticado('/api/pedidos');if(!r.ok)throw new Error('Não foi possível carregar pedidos.');
  const pedidos=await r.json(),corpo=porId('tabela-pedidos');corpo.replaceChildren();
  if(!pedidos.length){const tr=document.createElement('tr'),td=texto('td','Ainda não existem pedidos.');td.colSpan=7;tr.appendChild(td);corpo.appendChild(tr);return;}
  pedidos.forEach(p=>{
    const tr=document.createElement('tr');
    const numero=texto('td','#'+(p.numero||p.id));
    const cliente=document.createElement('td');cliente.append(texto('div',p.cliente?.nome||'Cliente'),texto('small',p.cliente?.telefone||''));
    const itens=texto('td',(p.itens||[]).map(i=>String(i.quantidade)+' × '+String(i.nome||'')).join(', '));
    const total=texto('td',kz(p.total)),estado=texto('td',p.status||'—');
    const acoes=document.createElement('td');
    const telefone=String(p.cliente?.telefone||'').replace(/\D/g,'');
    if(telefone){
      const mensagem='Olá '+(p.cliente?.nome||'')+'. Sobre o pedido #'+(p.numero||p.id)+': '+(p.itens||[]).map(i=>i.quantidade+'× '+i.nome).join(', ')+'. Total: '+kz(p.total)+'. Estado: '+(p.status||'pendente')+'.';
      const wa=texto('a','Abrir WhatsApp Business','acao-linha');wa.href='https://wa.me/'+telefone+'?text='+encodeURIComponent(mensagem);wa.target='_blank';wa.rel='noopener noreferrer';acoes.appendChild(wa);
    }
    const proximo=PROXIMO_ESTADO[p.status];
    if(proximo){const b=texto('button',proximo.rotulo,'acao-linha');b.type='button';b.addEventListener('click',()=>atualizarEstadoPedido(p.id,proximo.destino));acoes.appendChild(b);}
    if(!['cancelada','concluida'].includes(p.status)){const b=texto('button','Cancelar','acao-linha');b.type='button';b.addEventListener('click',()=>atualizarEstadoPedido(p.id,'cancelada'));acoes.appendChild(b);}
    tr.append(numero,cliente,itens,total,estado,acoes);corpo.appendChild(tr);
  });
}
async function atualizarEstadoPedido(id,status){
  try{const r=await pedidoAutenticado('/api/pedidos/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({status})});if(!r.ok)throw new Error();await carregarPedidosAdmin();}
  catch{alert('Não foi possível actualizar o estado do pedido.');}
}
async function carregarLojaAdmin(){
  const r=await fetch('/api/loja',{cache:'no-store'});if(!r.ok)throw new Error('Não foi possível carregar dados da loja.');
  const loja=await r.json();
  porId('loja-nome').value=loja.nome||'STELANES-COMÉRCIO, LDA';
  porId('loja-whatsapp').value=loja.whatsapp||'';
  porId('loja-descricao').value=loja.descricao||'';
  porId('loja-iban').value=loja.pagamento?.transferencia?.iban||'';
  porId('loja-kwik').value=loja.pagamento?.kwik?.identificador||'';
  porId('loja-bai-directo').value=loja.pagamento?.bai_directo?.identificador||'';
  porId('loja-paypay').value=loja.pagamento?.paypay?.identificador||'';
  const instrucoes=String(loja.pagamento?.instrucoes||'');
  porId('loja-instrucoes').value=instrucoes.replace(/MB\s*Way/gi,'KWiK, BAI Directo ou PayPay');
}
porId('form-loja').addEventListener('submit',async e=>{
  e.preventDefault();const m=porId('mensagem-loja');m.textContent='A guardar…';
  try{
    const atualR=await fetch('/api/loja',{cache:'no-store'});if(!atualR.ok)throw new Error('Não foi possível ler os dados actuais.');
    const atual=await atualR.json();
    const pagamento={...(atual.pagamento||{})};delete pagamento.mbway;
    pagamento.transferencia={...(pagamento.transferencia||{}),iban:porId('loja-iban').value.trim()};
    pagamento.kwik={identificador:porId('loja-kwik').value.trim()};
    pagamento.bai_directo={identificador:porId('loja-bai-directo').value.trim()};
    pagamento.paypay={identificador:porId('loja-paypay').value.trim()};
    pagamento.instrucoes=porId('loja-instrucoes').value.trim();
    const corpo={...atual,nome:porId('loja-nome').value.trim(),whatsapp:porId('loja-whatsapp').value.trim(),descricao:porId('loja-descricao').value.trim(),pagamento};
    const r=await pedidoAutenticado('/api/loja',{method:'PUT',body:JSON.stringify(corpo)});if(!r.ok)throw new Error('Não foi possível guardar os dados.');
    m.textContent='Dados da loja guardados.';m.className='mensagem-estado sucesso';
  }catch(err){m.textContent=err.message;m.className='mensagem-estado erro';}
});
document.addEventListener('DOMContentLoaded',async()=>{if(await validarSessao())await entrarNoPainel();});
