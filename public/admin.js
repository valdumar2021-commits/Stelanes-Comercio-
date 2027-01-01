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
    b.type='button'; b.addEventListener('click',()=>editarProduto(p)); td.appendChild(b);
    const entrada=texto('button','Adicionar stock','acao-linha');entrada.type='button';entrada.addEventListener('click',()=>registarEntradaStock(p));td.appendChild(entrada);
    tr.appendChild(td); corpo.appendChild(tr);
  });
  if (!produtos.length) { const tr=document.createElement('tr'),td=texto('td','Não existem produtos.');td.colSpan=5;tr.appendChild(td);corpo.appendChild(tr); }
}
async function registarEntradaStock(produto){
 const dialog=document.createElement('dialog');dialog.className='admin-dialogo';
 const form=document.createElement('form');form.method='dialog';form.className='formulario';
 form.appendChild(texto('h2','Definir stock físico'));
 const nome=texto('p',produto.nome||'Produto');form.appendChild(nome);
 const quantidade=document.createElement('input');quantidade.type='number';quantidade.min='0';quantidade.step='1';quantidade.required=true;quantidade.inputMode='numeric';quantidade.placeholder='Ex.: 3';quantidade.setAttribute('aria-label','Quantidade total existente');
 const referencia=document.createElement('input');referencia.type='text';referencia.maxLength=120;referencia.value='ENTRADA-MANUAL';referencia.setAttribute('aria-label','Referência');
 const notas=document.createElement('textarea');notas.maxLength=1000;notas.placeholder='Observação opcional';notas.setAttribute('aria-label','Observação');
 const label=(t,el)=>{const l=texto('label',t);l.appendChild(el);return l;};
 form.append(label('Quantidade total existente',quantidade),label('Referência',referencia),label('Observação (opcional)',notas));
 const erro=texto('p','');erro.setAttribute('role','alert');form.appendChild(erro);
 const guardar=texto('button','Registar entrada','botao botao-principal');guardar.type='submit';
 const cancelar=texto('button','Cancelar','botao botao-secundario');cancelar.type='button';cancelar.addEventListener('click',()=>dialog.close());
 form.append(guardar,cancelar);
 form.addEventListener('submit',async e=>{
  e.preventDefault();const q=Number(quantidade.value);
  if(!Number.isInteger(q)||q<0){erro.textContent='Introduza uma quantidade inteira igual ou superior a zero.';return;}
  guardar.disabled=true;
  const idempotencyKey=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():'stock-'+Date.now()+'-'+Math.random().toString(16).slice(2);
  try{
   const r=await pedidoAutenticado('/api/produtos/'+encodeURIComponent(produto.id)+'/stock-entries',{method:'POST',body:JSON.stringify({quantity:q,mode:'set',reference:referencia.value.trim()||'CONTAGEM-FISICA',notes:notas.value.trim(),idempotency_key:idempotencyKey})});
   const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.erro||'Não foi possível registar a entrada.');
   dialog.close();alert('Stock actualizado. Quantidade total: '+data.stock+'.');await carregarProdutosAdmin();
  }catch(err){erro.textContent=err.message||'Falha ao registar entrada de stock.';guardar.disabled=false;}
 });
 dialog.appendChild(form);document.body.appendChild(dialog);dialog.addEventListener('close',()=>dialog.remove());dialog.showModal();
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
const PROXIMO_ESTADO={pendente:{rotulo:'Confirmar pedido',destino:'confirmada'},confirmada:{rotulo:'Marcar em trânsito',destino:'em_transito'},em_transito:{rotulo:'Marcar a aguardar stock',destino:'aguarda_stock'},aguarda_stock:{rotulo:'Mercadoria recebida — verificar stock',destino:'disponivel_entrega'},disponivel_entrega:{rotulo:'Concluir venda',destino:'concluida'},concluida:null,cancelada:null};
const ROTULO_ESTADO={pendente:'Pendente',confirmada:'Confirmada',em_transito:'Em trânsito',aguarda_stock:'A aguardar stock',disponivel_entrega:'Disponível para entrega',concluida:'Concluída',cancelada:'Cancelada'};
async function carregarPedidosAdmin(){
 const r=await pedidoAutenticado('/api/pedidos');if(!r.ok)throw new Error('Não foi possível carregar pedidos.');
 const pedidos=await r.json(),corpo=porId('tabela-pedidos');corpo.replaceChildren();
 if(!pedidos.length){const tr=document.createElement('tr'),td=texto('td','Ainda não existem pedidos.');td.colSpan=7;tr.appendChild(td);corpo.appendChild(tr);return;}
 pedidos.forEach(p=>{
  const tr=document.createElement('tr'),numero=texto('td','#'+(p.numero||p.id));
  const cliente=document.createElement('td');cliente.append(texto('div',p.cliente?.nome||'Cliente'),texto('small',p.cliente?.telefone||''));
  const itens=texto('td',(p.itens||[]).map(i=>String(i.quantidade)+' × '+String(i.nome||'')).join(', '));
  const total=texto('td',kz(p.total)),estado=document.createElement('td');
  estado.append(texto('div',ROTULO_ESTADO[p.status]||p.status||'—'));
  if(Number(p.adiantado)>0)estado.appendChild(texto('small','Adiantado: '+kz(p.adiantado)));
  const acoes=document.createElement('td'),telefone=String(p.cliente?.telefone||'').replace(/\\D/g,'');
  if(telefone){const mensagem='Olá '+(p.cliente?.nome||'')+'. Sobre o pedido #'+(p.numero||p.id)+': '+(p.itens||[]).map(i=>i.quantidade+'× '+i.nome).join(', ')+'. Total: '+kz(p.total)+'. Estado: '+(ROTULO_ESTADO[p.status]||p.status||'pendente')+'.';const wa=texto('a','Abrir WhatsApp Business','acao-linha');wa.href='https://wa.me/'+telefone+'?text='+encodeURIComponent(mensagem);wa.target='_blank';wa.rel='noopener noreferrer';acoes.appendChild(wa);}
  if(!['cancelada','concluida'].includes(p.status)){const ad=texto('button','Registar adiantamento','acao-linha');ad.type='button';ad.addEventListener('click',()=>registarAdiantamentoPedido(p));acoes.appendChild(ad);}
  const proximo=PROXIMO_ESTADO[p.status];if(proximo){const b=texto('button',proximo.rotulo,'acao-linha');b.type='button';b.addEventListener('click',()=>atualizarEstadoPedido(p.id,proximo.destino));acoes.appendChild(b);}
  if(!['cancelada','concluida'].includes(p.status)){const b=texto('button','Cancelar','acao-linha');b.type='button';b.addEventListener('click',()=>atualizarEstadoPedido(p.id,'cancelada'));acoes.appendChild(b);}
  tr.append(numero,cliente,itens,total,estado,acoes);corpo.appendChild(tr);
 });
}
async function registarAdiantamentoPedido(p){
 const valor=prompt('Valor do adiantamento efectivamente recebido (Kz):');if(valor===null)return;
 const quantia=Number(String(valor).replace(',','.'));if(!Number.isFinite(quantia)||quantia<=0){alert('Indique um valor superior a zero.');return;}
 const meio=prompt('Meio de pagamento (Numerário, Transferência, KWiK, etc.):','')||'';
 try{const r=await pedidoAutenticado('/api/pedidos/'+encodeURIComponent(p.id)+'/adiantamentos',{method:'POST',body:JSON.stringify({amount:quantia,payment_method:meio})});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.erro||'Não foi possível registar o adiantamento.');alert('Adiantamento registado no Caixa: '+kz(data.advance_total)+'. Saldo por receber: '+kz(data.remaining)+'.');await Promise.all([carregarPedidosAdmin(),carregarCaixaAdmin()]);}catch(err){alert(err.message||'Falha ao registar adiantamento.');}
}
async function atualizarEstadoPedido(id,status){
 let recebido=0,meio='';
 if(status==='concluida'){const valor=prompt('Quanto foi efectivamente recebido agora (Kz)? O adiantamento anterior já está registado.');if(valor===null)return;recebido=Number(String(valor).replace(',','.'));if(!Number.isFinite(recebido)||recebido<0){alert('Introduza um valor recebido válido.');return;}meio=prompt('Meio de pagamento (Numerário, Transferência, KWiK, etc.).','')||'';}
 try{const r=await pedidoAutenticado('/api/pedidos/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({status,received_amount:recebido,payment_method:meio})});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.erro||data.message||data.details||('Não foi possível actualizar o pedido (HTTP '+r.status+').'));await Promise.all([carregarPedidosAdmin(),carregarVendasAdmin(),carregarCaixaAdmin()]);if(status==='concluida')alert('Encomenda concluída. Venda '+(data.sale_number||'')+' criada. Total recebido: '+kz(data.amount_paid)+'; saldo: '+kz(data.balance_due)+'.');}catch(err){alert(err.message||'Falha ao actualizar o pedido.');}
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

/* Secções operacionais: vendas, caixa e campanhas */
const hojeISO=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const chaveOperacao=()=>crypto.randomUUID();
let produtosParaVenda=[];
let itensVenda=[];
let itensVendaHistorica=[];
async function carregarProdutosSelect(){
 const r=await fetch('/api/produtos',{cache:'no-store'});if(!r.ok)throw new Error('Falha ao carregar produtos.');
 produtosParaVenda=await r.json();
 const select=porId('venda-produto');select.replaceChildren();
 produtosParaVenda.forEach(p=>select.add(new Option(p.nome+' — '+kz(p.preco),p.id)));
}
function desenharItensVenda(){
 const lista=porId('lista-itens-venda');lista.replaceChildren();
 itensVenda.forEach((item,index)=>{const li=document.createElement('li');li.appendChild(texto('span',item.quantidade+' × '+item.nome+' — '+kz(item.preco*item.quantidade)));
  const remover=texto('button','Remover','acao-linha');remover.type='button';remover.addEventListener('click',()=>{itensVenda.splice(index,1);desenharItensVenda();});li.appendChild(remover);lista.appendChild(li);});
}
function desenharItensHistoricos(){
 const lista=porId('lista-itens-historicos');lista.replaceChildren();let total=0;
 itensVendaHistorica.forEach((item,index)=>{total+=item.quantidade*item.preco;const li=document.createElement('li');li.appendChild(texto('span',item.quantidade+' × '+item.nome+' — '+kz(item.preco*item.quantidade)));
  const remover=texto('button','Remover','acao-linha');remover.type='button';remover.addEventListener('click',()=>{itensVendaHistorica.splice(index,1);desenharItensHistoricos();});li.appendChild(remover);lista.appendChild(li);});
 porId('total-historico').textContent=kz(total);
}
async function carregarVendasAdmin(){
 const r=await pedidoAutenticado('/api/vendas');if(!r.ok)throw new Error('Falha ao consultar vendas.');
 const vendas=await r.json(),tbody=porId('tabela-vendas');tbody.replaceChildren();
 let total=0,concluidas=0;
 vendas.forEach(v=>{
  total+=Number(v.total)||0;if(v.estado==='concluida')concluidas++;
  const tr=document.createElement('tr');
  const cells=[(v.numero||v.id)+' / '+String(v.data||'').slice(0,10),(v.itens||[]).map(i=>i.quantidade+' × '+i.nome).join(', '),kz(v.total),kz(v.recebido)+' / '+kz(v.saldo),v.origem==='historica'?'Histórica':'Normal',v.stockContabilizado?'Movimentado':'Não movimentado'];
  cells.forEach(x=>tr.appendChild(texto('td',x)));
  const acao=texto('td',v.estado||'Registada');tr.appendChild(acao);tbody.appendChild(tr);
 });
 if(!vendas.length){const tr=document.createElement('tr'),td=texto('td','Ainda não existem vendas registadas.');td.colSpan=7;tr.appendChild(td);tbody.appendChild(tr);}
 porId('estado-vendas').textContent=vendas.length+' venda(s) registada(s).';
 porId('total-vendas').textContent=kz(total);
 porId('quantidade-vendas').textContent=String(concluidas);
}
async function carregarCaixaAdmin(){
 const r=await pedidoAutenticado('/api/caixa');if(!r.ok)throw new Error('Falha ao consultar caixa.');
 const movimentos=await r.json(),tbody=porId('tabela-caixa');tbody.replaceChildren();let entradas=0,saidas=0;
 movimentos.forEach(m=>{
  const valor=Number(m.valor)||0;if(m.tipo==='entrada')entradas+=valor;else if(m.tipo==='saida')saidas+=valor;
  const tr=document.createElement('tr');
  [String(m.data||'').slice(0,10),(m.tipo||'')+' / '+(m.categoria||''),m.descricao||'',m.metodo||'',kz(valor)].forEach(x=>tr.appendChild(texto('td',x)));
  tbody.appendChild(tr);
 });
 if(!movimentos.length){const tr=document.createElement('tr'),td=texto('td','Ainda não existem movimentos de caixa.');td.colSpan=5;tr.appendChild(td);tbody.appendChild(tr);}
 porId('estado-caixa').textContent=movimentos.length+' movimento(s) registado(s).';
 porId('total-entradas').textContent=kz(entradas);
 porId('total-saidas').textContent=kz(saidas);
 porId('saldo-caixa').textContent=kz(entradas-saidas);
}
async function carregarCampanhasAdmin(){
 const r=await fetch('/api/loja',{cache:'no-store'});if(!r.ok)throw new Error('Falha ao carregar campanhas.');
 const loja=await r.json();
 // Os banners base vivem no index.html. Usá-los como fallback mantém o painel
 // preenchido quando ainda não existe uma configuração persistida em loja.campanhas.
 const padrao=[
  {etiqueta:'Destaques STELANES · 01',titulo:'Cuidados de pele para a sua rotina',texto:'Descubra produtos seleccionados para os seus cuidados faciais e corporais.',botao:'Explorar catálogo',imagem:'/product-images/mooyam-gel-acne.jpg'},
  {etiqueta:'Destaques STELANES · 02',titulo:'Cuidados para cabelo e corpo',texto:'Encontre opções para acrescentar à sua rotina de cuidado pessoal.',botao:'Ver produtos',imagem:'/product-images/sabonete-xampu-usman.jpg'},
  {etiqueta:'Destaques STELANES · 03',titulo:'Pequenos cuidados, todos os dias',texto:'Explore artigos seleccionados para o seu bem-estar e cuidado diário.',botao:'Descobrir produtos',imagem:'/product-images/creme-oleo-cavalo.jpg'}
 ];
 const lista=Array.isArray(loja.campanhas)?loja.campanhas:[];
 for(let i=1;i<=3;i++){
  const c={...padrao[i-1],...(lista[i-1]||{})};
  for(const campo of ['etiqueta','titulo','texto','botao','imagem']){
   const input=porId('campanha-'+i+'-'+campo);if(input)input.value=c[campo]||'';
  }
 }
}
async function abrirSecaoAdmin(nome){
 try{
  if(nome==='vendas'){await carregarProdutosSelect();await carregarVendasAdmin();}
  if(nome==='caixa')await carregarCaixaAdmin();
  if(nome==='campanhas')await carregarCampanhasAdmin();
  if(nome==='pedidos')await carregarPedidosAdmin();
  if(nome==='loja')await carregarLojaAdmin();
 }catch(e){const sec=porId('aba-'+nome);if(!sec)return;let aviso=sec.querySelector('[data-erro-seccao]');if(!aviso){aviso=texto('p','','mensagem-estado erro');aviso.dataset.erroSeccao='1';sec.prepend(aviso);}aviso.textContent=e.message||'Não foi possível carregar esta secção.';}
}
document.querySelectorAll('.aba-botao').forEach(botao=>botao.addEventListener('click',()=>abrirSecaoAdmin(botao.dataset.aba)));
porId('adicionar-item-venda').addEventListener('click',()=>{
 const p=produtosParaVenda.find(x=>x.id===porId('venda-produto').value),q=Number(porId('venda-quantidade').value);
 if(!p||!Number.isFinite(q)||q<=0){alert('Escolha um produto e uma quantidade válida.');return;}
 const existente=itensVenda.find(x=>x.produtoId===p.id);if(existente)existente.quantidade+=q;else itensVenda.push({produtoId:p.id,nome:p.nome,preco:Number(p.preco)||0,quantidade:q});
 desenharItensVenda();
});
porId('form-venda').addEventListener('submit',async e=>{
 e.preventDefault();const m=porId('mensagem-venda-normal');m.textContent='A registar…';
 try{
  if(!itensVenda.length)throw new Error('Adicione pelo menos um artigo à venda.');
  const r=await pedidoAutenticado('/api/vendas',{method:'POST',body:JSON.stringify({request_key:chaveOperacao(),itens:itensVenda.map(i=>({produtoId:i.produtoId,quantidade:i.quantidade})),valorRecebido:Number(porId('venda-recebido').value),meioPagamento:porId('venda-meio').value,data:porId('venda-data').value,notas:porId('venda-notas').value})});
  const d=await r.json();if(!r.ok)throw new Error(d.erro||'Falha ao registar venda.');
  m.textContent='Venda registada com sucesso.';itensVenda=[];desenharItensVenda();e.target.reset();porId('venda-quantidade').value=1;porId('venda-recebido').value=0;
  await Promise.all([carregarVendasAdmin(),carregarCaixaAdmin(),carregarProdutosAdmin()]);
 }catch(err){m.textContent=err.message;}
});
porId('adicionar-item-historico').addEventListener('click',()=>{
 const nome=porId('historica-produto').value.trim(),quantidade=Number(porId('historica-quantidade').value),preco=Number(porId('historica-preco').value);
 if(!nome||!Number.isFinite(quantidade)||quantidade<=0||!Number.isFinite(preco)||preco<0){alert('Indique produto, quantidade e preço válidos.');return;}
 itensVendaHistorica.push({nome,quantidade,preco});desenharItensHistoricos();porId('historica-produto').value='';porId('historica-quantidade').value='1';porId('historica-preco').value='';
});
porId('form-venda-historica').addEventListener('submit',async e=>{
 e.preventDefault();const m=porId('mensagem-venda-historica');m.textContent='A guardar…';
 try{
  const itens=itensVendaHistorica.length?itensVendaHistorica:[{nome:porId('historica-produto').value.trim(),quantidade:Number(porId('historica-quantidade').value),preco:Number(porId('historica-preco').value)}];
  if(!itens.length||itens.some(i=>!i.nome||!Number.isFinite(i.quantidade)||i.quantidade<=0||!Number.isFinite(i.preco)||i.preco<0))throw new Error('Indique artigos, quantidades e preços válidos.');
  const r=await pedidoAutenticado('/api/vendas/historicas',{method:'POST',body:JSON.stringify({request_key:chaveOperacao(),itens,valorRecebido:Number(porId('historica-recebido').value),data:porId('historica-data').value,meioPagamento:porId('historica-meio').value,notas:porId('historica-notas').value})});
  const d=await r.json();if(!r.ok)throw new Error(d.erro||'Falha ao guardar venda histórica.');
  m.textContent='Venda histórica registada.';itensVendaHistorica=[];desenharItensHistoricos();e.target.reset();await carregarVendasAdmin();
 }catch(err){m.textContent=err.message;}
});
porId('form-despesa').addEventListener('submit',async e=>{
 e.preventDefault();const m=porId('mensagem-despesa');m.textContent='A registar…';
 try{
  const r=await pedidoAutenticado('/api/caixa',{method:'POST',body:JSON.stringify({request_key:chaveOperacao(),data:porId('despesa-data').value||hojeISO(),categoria:porId('despesa-categoria').value,valor:Number(porId('despesa-valor').value),meioPagamento:porId('despesa-meio').value,descricao:porId('despesa-descricao').value})});
  const d=await r.json();if(!r.ok)throw new Error(d.erro||'Falha ao registar saída.');m.textContent='Despesa registada.';e.target.reset();await carregarCaixaAdmin();
 }catch(err){m.textContent=err.message;}
});
porId('form-recebimento').addEventListener('submit',async e=>{
 e.preventDefault();const m=porId('mensagem-recebimento');m.textContent='A registar…';
 try{
  const id=porId('recebimento-venda').value.trim();if(!id)throw new Error('Indique o ID da venda.');
  const r=await pedidoAutenticado('/api/vendas/'+encodeURIComponent(id)+'/recebimentos',{method:'POST',body:JSON.stringify({request_key:chaveOperacao(),valor:Number(porId('recebimento-valor').value),meioPagamento:porId('recebimento-meio').value,data:hojeISO()})});
  const d=await r.json();if(!r.ok)throw new Error(d.erro||'Falha ao registar recebimento.');m.textContent='Recebimento registado.';e.target.reset();await Promise.all([carregarVendasAdmin(),carregarCaixaAdmin()]);
 }catch(err){m.textContent=err.message;}
});
porId('form-campanhas').addEventListener('submit',async e=>{
 e.preventDefault();const m=porId('mensagem-campanhas');m.textContent='A guardar…';
 try{
  const campanhas=[];
  for(let i=1;i<=3;i++){const c={};for(const campo of ['etiqueta','titulo','texto','botao','imagem'])c[campo]=porId('campanha-'+i+'-'+campo).value.trim();campanhas.push(c);}
  const lr=await fetch('/api/loja',{cache:'no-store'});if(!lr.ok)throw new Error('Falha ao ler dados da loja.');
  const loja=await lr.json();loja.campanhas=campanhas;
  const r=await pedidoAutenticado('/api/loja',{method:'PUT',body:JSON.stringify(loja)});const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.erro||'Não foi possível guardar campanhas.');
  // O PUT só responde com sucesso depois de o upsert persistente no Supabase terminar.
  // Confirmamos a configuração devolvida pelo próprio pedido de gravação, sem depender de uma segunda leitura.
  const confirmado=Array.isArray(d.campanhas)&&d.campanhas.length===3&&d.campanhas.every(c=>c&&typeof c.titulo==='string'&&c.titulo.trim().length>0);
  if(!confirmado)throw new Error('A gravação terminou, mas a resposta não confirmou os três destaques.');
  m.textContent='Campanhas guardadas e confirmadas com sucesso.';
  m.className='mensagem-estado sucesso';
 }catch(err){m.textContent=err.message;m.className='mensagem-estado erro';}
});
document.addEventListener('DOMContentLoaded',async()=>{if(await validarSessao())await entrarNoPainel();});
