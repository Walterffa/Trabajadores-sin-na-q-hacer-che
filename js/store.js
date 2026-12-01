let products=[], cart=JSON.parse(localStorage.getItem("tn_cart")||"[]"), categories=[];
const grid=document.getElementById("productGrid"), search=document.getElementById("searchInput"), filter=document.getElementById("categoryFilter");
const safe=escapeHTML;
async function loadCategories(){
 const {data,error}=await db.from("categories").select("id,name").eq("is_active",true).order("name");
 if(error) throw error; categories=data||[];
 filter.innerHTML='<option value="">Todas las categorías</option>'+categories.map(c=>`<option value="${c.id}">${safe(c.name)}</option>`).join("");
}
async function loadProducts(){
 const q=search.value.trim(), cat=filter.value;
 let query=db.from("products").select("id,name,description,price,previous_price,stock,main_image,is_featured,category_id,categories(name)").eq("is_active",true).order("is_featured",{ascending:false}).order("created_at",{ascending:false});
 if(cat) query=query.eq("category_id",cat);
 if(q) query=query.ilike("name",`%${q}%`);
 const {data,error}=await query;
 if(error) throw error;
 products=data||[];
 grid.innerHTML=products.map(p=>`<article class="product-card"><div class="product-visual">${p.main_image?`<img src="${safe(p.main_image)}" alt="${safe(p.name)}">`:`<span>${safe(p.name.slice(0,1).toUpperCase())}</span>`}</div><div class="product-info"><small>${safe(p.categories?.name||"Tecnología")}</small><h3>${safe(p.name)}</h3><p class="product-description">${safe(p.description||"")}</p><div class="product-bottom"><span class="price">${money(p.price)}</span><button class="add-button" data-add="${p.id}" ${p.stock<1?"disabled":""} aria-label="Agregar ${safe(p.name)}">${p.stock<1?"—":"+"}</button></div><small>${p.stock>0?`Disponibles: ${p.stock}`:"Agotado"}</small></div></article>`).join("");
 document.getElementById("emptyState").classList.toggle("hidden",products.length>0);
 document.getElementById("catalogMessage").textContent=products.length?"":(q?"No encontramos coincidencias en el catálogo.":"Todavía no hay productos publicados.");
}
function renderCart(){
 const count=cart.reduce((s,x)=>s+x.qty,0),total=cart.reduce((s,x)=>s+x.price*x.qty,0);
 document.getElementById("cartCount").textContent=count;document.getElementById("cartTotal").textContent=money(total);
 document.getElementById("cartItems").innerHTML=cart.map(x=>`<div class="cart-row"><div><strong>${safe(x.name)}</strong><small>${money(x.price)}</small></div><div class="qty-controls"><button data-qty="${x.id}" data-delta="-1">−</button><b>${x.qty}</b><button data-qty="${x.id}" data-delta="1">+</button></div></div>`).join("")||'<p class="muted">Tu carrito está vacío.</p>';
 localStorage.setItem("tn_cart",JSON.stringify(cart));
}
grid.addEventListener("click",e=>{const b=e.target.closest("[data-add]");if(!b)return;const p=products.find(x=>x.id===Number(b.dataset.add));if(!p)return;const old=cart.find(x=>x.id===p.id);old?old.qty++:cart.push({id:p.id,name:p.name,price:Number(p.price),qty:1});renderCart();document.getElementById("cartDrawer").classList.add("open");document.getElementById("drawerBackdrop").classList.remove("hidden")});
document.getElementById("cartItems").addEventListener("click",e=>{const b=e.target.closest("[data-qty]");if(!b)return;const x=cart.find(i=>i.id===Number(b.dataset.qty));if(x)x.qty+=Number(b.dataset.delta);cart=cart.filter(i=>i.qty>0);renderCart()});
let searchTimer;search.addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>loadProducts().catch(showError),350)});filter.addEventListener("change",()=>loadProducts().catch(showError));
document.querySelectorAll("[data-category]").forEach(b=>b.addEventListener("click",()=>{filter.value=b.dataset.category;loadProducts().catch(showError)}));
const drawer=document.getElementById("cartDrawer"),back=document.getElementById("drawerBackdrop"),modal=document.getElementById("checkoutModal"),reservationModal=document.getElementById("reservationSuccessModal");
function closeCart(){drawer.classList.remove("open");back.classList.add("hidden")}
document.getElementById("openCart").onclick=()=>{drawer.classList.add("open");back.classList.remove("hidden")};document.getElementById("closeCart").onclick=closeCart;back.onclick=closeCart;
document.getElementById("checkoutButton").onclick=async()=>{
 if(!cart.length){alert("Agregá al menos un producto.");return}
 const {data:{session}}=await db.auth.getSession();
 if(!session){location.href="login.html?next=checkout";return}
 modal.classList.remove("hidden");
};
document.getElementById("closeCheckout").onclick=()=>modal.classList.add("hidden");
document.getElementById("closeReservation").onclick=()=>reservationModal.classList.add("hidden");
document.getElementById("reserveCartButton").addEventListener("click",async event=>{
 const button=event.currentTarget,notice=document.getElementById("cartReservationMessage");
 if(!cart.length){notice.textContent="Agregá al menos un producto.";return}
 button.disabled=true;notice.textContent="Creando tu reserva...";
 try{
  const {data:{session},error:sessionError}=await db.auth.getSession();if(sessionError)throw sessionError;
  if(!session){location.href="login.html?next=reservation";return}
  const profile=await getMyProfile(session.user.id);
  if(profile.role!=="customer")throw new Error("Las reservas para recoger están disponibles para cuentas de cliente.");
  const selectedItems=cart.map(item=>({product_id:item.id,quantity:item.qty}));
  const {data:reservation,error}=await db.rpc("create_reservation",{p_items:selectedItems});if(error)throw error;
  if(!reservation?.reservation_code)throw new Error("Supabase no devolvió el código QR de la reserva.");
  cart=[];renderCart();notice.textContent="";closeCart();
  const qrReady=showReservationConfirmation(reservation);
  try{
   const {data:notification,error:notificationError}=await db.functions.invoke("send-reservation-notification",{body:{reservation_code:reservation.reservation_code}});
   if(notificationError)throw notificationError;
   if(!notification?.sent)document.getElementById("reservationNotice").textContent="La reserva se creó. El personal la verá en el panel cuando esté conectado; todavía no hay suscripciones push activas.";
   else if(qrReady)document.getElementById("reservationNotice").textContent="Reserva guardada y aviso enviado al personal suscrito.";
  }catch(notificationError){
   console.error("La reserva se creó, pero no se pudo enviar la notificación push.",notificationError);
   document.getElementById("reservationNotice").textContent="La reserva se creó correctamente, pero no se pudo enviar la notificación de fondo. El equipo aún puede verla en el panel.";
  }
 }catch(error){notice.textContent=error.message||"No se pudo crear la reserva."}
 finally{button.disabled=false}
});
function showReservationConfirmation(reservation){
 const qr=document.getElementById("reservationQr"),items=document.getElementById("reservationItemsSummary");
 let qrReady=true;
 qr.replaceChildren();items.replaceChildren();
 document.getElementById("reservationNotice").textContent="";
 document.getElementById("reservationCodeText").textContent=`Código de reserva: ${reservation.reservation_code}`;
 document.getElementById("reservationExpiry").textContent=`Válida hasta: ${new Date(reservation.expires_at).toLocaleString("es-NI")}`;
 (reservation.items||[]).forEach(item=>{
  const line=document.createElement("p");line.textContent=`${item.quantity} × ${item.name} · ${money(item.subtotal)}`;items.appendChild(line);
 });
 try{
  if(typeof QRCode!=="function")throw new Error("No se cargó el generador QR.");
  new QRCode(qr,{text:`TNRES:${reservation.reservation_code}`,width:210,height:210,colorDark:"#101a27",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.H});
 }catch(error){
  console.error("No se pudo dibujar el QR de la reserva.",error);
  qr.textContent=`Código para mostrar al personal: ${reservation.reservation_code}`;
  document.getElementById("reservationNotice").textContent="La reserva se guardó, pero no se pudo dibujar el QR. Conservá el código y revisá la reserva desde Mi cuenta.";
  qrReady=false;
 }
 reservationModal.classList.remove("hidden");
 return qrReady;
}
document.getElementById("checkoutForm").addEventListener("submit",async e=>{
 e.preventDefault();const btn=e.submitter;btn.disabled=true;
 try{
  const {data:{user}}=await db.auth.getUser();if(!user)throw new Error("Iniciá sesión para enviar tu pedido.");
  const f=new FormData(e.target),total=cart.reduce((s,x)=>s+x.price*x.qty,0);
  const {data:order,error}=await db.from("orders").insert({customer_id:user.id,customer_name:f.get("name"),phone:f.get("phone"),delivery_address:f.get("address"),total}).select("id").single();
  if(error)throw error;
  const items=cart.map(x=>({order_id:order.id,product_id:x.id,product_name:x.name,quantity:x.qty,unit_price:x.price,subtotal:x.price*x.qty}));
  const result=await db.from("order_items").insert(items);if(result.error)throw result.error;
  cart=[];renderCart();e.target.reset();document.getElementById("checkoutMessage").textContent="¡Pedido enviado! Podés revisar el estado desde Mi cuenta.";setTimeout(()=>{modal.classList.add("hidden");closeCart()},1800);
 }catch(err){document.getElementById("checkoutMessage").textContent=err.message||"No se pudo enviar el pedido."}
 finally{btn.disabled=false}
});
function showError(err){console.error(err);document.getElementById("catalogMessage").textContent="No pudimos cargar el catálogo. Revisá la conexión con Supabase y las políticas RLS."}
(async()=>{try{
 const params=new URLSearchParams(location.search);
 const initialQuery=params.get("q");
 if(initialQuery){search.value=initialQuery;document.getElementById("catalogo").scrollIntoView({behavior:"smooth"});}
 await loadCategories();await loadProducts();renderCart();
 if((params.get("resumeReservation")==="1"||params.get("resumeCheckout")==="1")&&cart.length){drawer.classList.add("open");back.classList.remove("hidden");if(params.get("resumeCheckout")==="1")modal.classList.remove("hidden");else document.getElementById("catalogMessage").textContent="Ya iniciaste sesión. Confirmá tu reserva desde el carrito."}
}catch(e){showError(e)}})();