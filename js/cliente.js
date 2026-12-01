(async()=>{
 try{
  const {data:{session},error:sessionError}=await db.auth.getSession();
  if(sessionError)throw sessionError;
  if(!session){location.replace("login.html");return}
  const profile=await getMyProfile(session.user.id);
  if(profile.role!=="customer"){location.replace(profile.role==="worker"||profile.role==="admin"?"trabajador.html":"login.html");return}
  document.getElementById("clientGreeting").textContent=`Hola, ${profile.full_name||session.user.email}.`;
  const {data:orders,error}=await db.from("orders").select("id,total,status,created_at,order_items(product_name,quantity)").order("created_at",{ascending:false});
  const el=document.getElementById("clientOrders");
  if(error){console.error("No se pudieron cargar los pedidos.",error);el.textContent=error.message||"No se pudieron cargar los pedidos."}
  else el.innerHTML=(orders||[]).map(o=>`<article class="order-row"><div><strong>Pedido #${o.id}</strong><small>${new Date(o.created_at).toLocaleString("es-NI")} · ${(o.order_items||[]).map(i=>`${i.quantity} × ${escapeHTML(i.product_name)}`).join(", ")}</small></div><div><strong>${money(o.total)}</strong><small>${escapeHTML(o.status)}</small></div></article>`).join("")||'<p class="empty-list">Todavía no tenés pedidos.</p>';
  await loadClientReservations();
 }catch(error){
  console.error(error);
  document.getElementById("clientGreeting").textContent="No se pudo cargar tu cuenta.";
  document.getElementById("clientOrders").textContent=error.message||"Revisá tu conexión e intentá de nuevo.";
 }
})();

async function loadClientReservations(){
 const container=document.getElementById("clientReservations");
 try{
  const {data:reservations,error}=await db.rpc("get_my_reservations");
  if(error)throw error;
  if(!reservations?.length){container.innerHTML='<p class="empty-list">Todavía no tenés reservas.</p>';return}
  const ids=reservations.map(reservation=>reservation.id);
  const {data:items,error:itemsError}=await db.from("reservation_items")
   .select("reservation_id,product_name,quantity,subtotal")
   .in("reservation_id",ids);
  if(itemsError)throw itemsError;
  const itemsByReservation=new Map();
  (items||[]).forEach(item=>{
   const list=itemsByReservation.get(item.reservation_id)||[];
   list.push(item);itemsByReservation.set(item.reservation_id,list);
  });
  container.replaceChildren();
  reservations.forEach(reservation=>{
   const card=document.createElement("article");
   card.className="reservation-row";
   const details=document.createElement("div");
   const title=document.createElement("strong");
   title.textContent=`Reserva #${reservation.id}`;
   const status=document.createElement("small");
   status.textContent=`${reservation.status==="pending"?"Pendiente":reservation.status==="redeemed"?"Retirada":reservation.status==="expired"?"Vencida":"Cancelada"} · vence ${new Date(reservation.expires_at).toLocaleString("es-NI")}`;
   const products=document.createElement("p");
   products.textContent=(itemsByReservation.get(reservation.id)||[])
    .map(item=>`${item.quantity} × ${item.product_name} · ${money(item.subtotal)}`).join(" | ");
   details.append(title,status,products);card.append(details);
   if(reservation.status==="pending"){
    const qr=document.createElement("div");
    qr.className="reservation-qr";
    try{
     if(typeof QRCode!=="function")throw new Error("No se cargó el generador de códigos QR.");
     new QRCode(qr,{text:`TNRES:${reservation.reservation_code}`,width:150,height:150,colorDark:"#101a27",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.H});
    }catch(error){console.error("No se pudo dibujar el QR de esta reserva.",error);qr.textContent=`Código: ${reservation.reservation_code}`}
    card.append(qr);
   }
   container.append(card);
  });
 }catch(error){
  console.error("No se pudieron cargar las reservas.",error);
  container.textContent=error.message||"No se pudieron cargar las reservas.";
 }
}