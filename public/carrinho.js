let produtosCache = [];
let pedidoEmEnvio = false;
let lojaCache = null;
const el = id => document.getElementById(id);
const node = (tag, value, cls) => { const n=document.createElement(tag); if(cls)n.className=cls; if(value!==undefined)n.textContent=String(value); return n; };
async function carregarProdutos(){const r=await fetch('/api/produtos',{cache:'no-store'});if(!r.ok)throw new Error('Não foi possível carregar os produtos.');produtosCache=await r.json();}
function itensDetalhados(){return obterCarrinho().map(item=>{const produto=produtosCache.find(p=>p.id===item.produtoId);return produto?{...item,produto}:null;}).filter(Boolean);}
function renderizarCarrinho(){
 const lista=el('lista-carrinho'),itens=itensDetalhados();lista.replaceChildren();
 if(!itens.length){const p=node('p','O seu carrinho está vazio.','vazio'),a=node('a','Ver produtos');a.href='/';a.style.color='var(--cor-accent)';p.append(' ',a);lista.appendChild(p);const resumo=el('resumo-total'),form=el('form-checkout');resumo.hidden=true;resumo.style.display='none';form.hidden=true;form.style.display='none';return;}
 const resumo=el('resumo-total'),form=el('form-checkout');resumo.hidden=false;resumo.style.display='flex';form.hidden=false;form.style.display='flex';let total=0;
 itens.forEach(({produtoId,quantidade,produto})=>{
  const preco=Number(produto.preco)||0;total+=preco*quantidade;
  const linha=node('div',undefined,'item-carrinho'),info=document.createElement('div');
  info.append(node('div',produto.nome||'Produto','item-carrinho-nome'),node('div',formatarKz(preco)+' cada','item-carrinho-preco'));
  const controlo=node('div',undefined,'controlo-quantidade');
  const menos=node('button','−');menos.type='button';menos.setAttribute('aria-label','Diminuir quantidade');
  const qtd=node('span',quantidade);const mais=node('button','+');mais.type='button';mais.setAttribute('aria-label','Aumentar quantidade');
  menos.addEventListener('click',()=>ajustarQuantidade(produtoId,-1));mais.addEventListener('click',()=>ajustarQuantidade(produtoId,1));controlo.append(menos,qtd,mais);
  const valor=node('div',formatarKz(preco*quantidade),'preco'),remover=node('button','Remover','remover-item');remover.type='button';remover.addEventListener('click',()=>removerItem(produtoId));
  linha.append(info,controlo,valor,remover);lista.appendChild(linha);
 });
 el('valor-total').textContent=formatarKz(total);
}
function ajustarQuantidade(id,delta){const c=obterCarrinho(),i=c.find(x=>x.produtoId===id);if(!i)return;i.quantidade+=delta;guardarCarrinho(i.quantidade<=0?c.filter(x=>x.produtoId!==id):c);renderizarCarrinho();}
function removerItem(id){guardarCarrinho(obterCarrinho().filter(x=>x.produtoId!==id));renderizarCarrinho();}
async function finalizarPedido(evento){
 evento.preventDefault();if(pedidoEmEnvio)return;pedidoEmEnvio=true;const botao=el('botao-finalizar');botao.disabled=true;botao.textContent='A enviar…';
 const dados=new FormData(evento.target),itens=obterCarrinho().map(i=>({produtoId:i.produtoId,quantidade:i.quantidade}));
 try{
  const r=await fetch('/api/pedidos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itens,cliente:{nome:dados.get('nome'),telefone:dados.get('telefone'),endereco:dados.get('endereco'),notas:dados.get('notas')}})});
  const pedido=await r.json();if(!r.ok)throw new Error(pedido.erro||'Falha ao criar pedido');
  mostrarConfirmacao(pedido);guardarCarrinho([]);el('lista-carrinho').hidden=true;el('resumo-total').hidden=true;el('form-checkout').hidden=true;
 }catch(erro){pedidoEmEnvio=false;botao.disabled=false;botao.textContent='Finalizar pedido';alert(erro.message||'Não foi possível enviar o pedido.');}
}
function mostrarConfirmacao(pedido){
 const bloco=el('confirmacao');bloco.hidden=false;bloco.replaceChildren();
 bloco.append(node('h2','Pedido recebido ✓'));
 const dl=document.createElement('dl');
 [['Número do pedido','#'+(pedido.numero||pedido.id)],['Total',formatarKz(pedido.total)],['Estado',pedido.status==='pendente'?'Pendente de confirmação':pedido.status]].forEach(([k,v])=>{dl.append(node('dt',k),node('dd',v));});
 bloco.appendChild(dl);
 const pagamento=lojaCache?.pagamento||{};
 bloco.append(node('p',pagamento.instrucoes||'A nossa equipa confirmará o pedido pelo WhatsApp.'));
 const dados=[];
 if(pagamento.transferencia?.iban){dados.push(['Banco',pagamento.transferencia.banco||'BCI'],['IBAN',pagamento.transferencia.iban],['Titular',pagamento.transferencia.titular||'STELANES-COMÉRCIO, LDA']);}
 [['KWiK',pagamento.kwik?.identificador],['BAI Directo',pagamento.bai_directo?.identificador],['PayPay',pagamento.paypay?.identificador]].forEach(([nome,valor])=>{if(valor)dados.push([nome,valor]);});
 if(dados.length){const pagamentos=document.createElement('dl');dados.forEach(([k,v])=>{pagamentos.append(node('dt',k));const dd=node('dd',v);if(k==='IBAN'){const copiar=node('button','Copiar IBAN','acao-copiar');copiar.type='button';copiar.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(v);copiar.textContent='Copiado ✓';}catch{copiar.textContent='Copie o IBAN manualmente';}});dd.append(' ',copiar);}pagamentos.appendChild(dd);});bloco.appendChild(pagamentos);}
 const tel=String(lojaCache?.whatsapp||'').replace(/\D/g,'');
 if(tel){const msg='Olá! Acabei de fazer o pedido #'+(pedido.numero||pedido.id)+' na '+(lojaCache.nome||'STELANES')+':\n'+(pedido.itens||[]).map(i=>i.quantidade+'× '+i.nome).join('\n')+'\nTotal: '+formatarKz(pedido.total)+'. Por favor, confirmem o meu pedido.';const a=node('a','Enviar pedido pelo WhatsApp','botao botao-principal botao-bloco');a.href='https://wa.me/'+tel+'?text='+encodeURIComponent(msg);a.target='_blank';a.rel='noopener noreferrer';bloco.appendChild(a);}
}
document.addEventListener('DOMContentLoaded',async()=>{
 const carrinho=obterCarrinho();
 el('form-checkout').addEventListener('submit',finalizarPedido);
 if(!carrinho.length){renderizarCarrinho();return;}
 el('lista-carrinho').textContent='A carregar os seus produtos…';
 try{
  await Promise.all([carregarProdutos(),carregarDadosLoja().then(loja=>{lojaCache=loja;})]);
  renderizarCarrinho();
 }catch(e){
  el('lista-carrinho').textContent=e.message||'Não foi possível carregar o carrinho.';
 }
});
