(async()=>{
 try{
  const {data:{session},error:sessionError}=await db.auth.getSession();
  if(sessionError)throw sessionError;
  if(!session){location.replace("login.html");return}
  const profile=await getMyProfile(session.user.id);
  if(profile.role!=="customer"){location.replace(profile.role==="worker"||profile.role==="admin"?"trabajador.html":"login.html");return}
  document.getElementById("clientGreeting").textContent=`Hola, ${profile.full_name||session.user.email}.`;
  const {data:orders,error}=await db.from("orders").select("id,total,status,created_at,order_items(product_name,quantity)").order("created_at",{ascending:false});
  const el=document.getElementById("clientOrders");if(error)throw error;
  el.innerHTML=(orders||[]).map(o=>`<article class="order-row"><div><strong>Pedido #${o.id}</strong><small>${new Date(o.created_at).toLocaleString("es-NI")} · ${(o.order_items||[]).map(i=>`${i.quantity} × ${escapeHTML(i.product_name)}`).join(", ")}</small></div><div><strong>${money(o.total)}</strong><small>${escapeHTML(o.status)}</small></div></article>`).join("")||'<p class="empty-list">Todavía no tenés pedidos.</p>';
 }catch(error){
  console.error(error);
  document.getElementById("clientGreeting").textContent="No se pudo cargar tu cuenta.";
  document.getElementById("clientOrders").textContent=error.message||"Revisá tu conexión e intentá de nuevo.";
 }
})();