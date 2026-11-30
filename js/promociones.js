const promoGrid=document.getElementById("promoGrid"),promoMsg=document.getElementById("promoMessage"),promoEmpty=document.getElementById("promoEmpty");
let allPromos=[];
async function loadPromoCategories(){
 const {data,error}=await db.from("categories").select("id,name").eq("is_active",true).order("name");if(error)throw error;
 document.getElementById("promoCategories").innerHTML='<button class="pill active" data-category="">Todas</button>'+(data||[]).map(c=>`<button class="pill" data-category="${c.id}">${escapeHTML(c.name)}</button>`).join("");
}
async function loadPromos(category=""){
 let q=db.from("promotions").select("id,title,description,image_url,discount_percent,category_id,categories(name)").eq("is_active",true).lte("start_date",new Date().toISOString()).order("created_at",{ascending:false});
 if(category)q=q.eq("category_id",category);
 const {data,error}=await q;if(error)throw error;allPromos=data||[];
 promoGrid.innerHTML=allPromos.map(p=>`<article class="promo-card promo-large">${p.image_url?`<img src="${escapeHTML(p.image_url)}" alt="${escapeHTML(p.title)}">`:""}<span class="promo-tag">${p.discount_percent?`${Number(p.discount_percent)}% de descuento`:escapeHTML(p.categories?.name||"Oferta")}</span><strong>${escapeHTML(p.title)}</strong><p>${escapeHTML(p.description||"Consultá condiciones en tienda.")}</p><small>${escapeHTML(p.categories?.name||"Todas las categorías")}</small></article>`).join("");
 promoMsg.textContent=allPromos.length?"":"";
 promoEmpty.classList.toggle("hidden",allPromos.length>0);
}
document.getElementById("promoCategories").addEventListener("click",e=>{const b=e.target.closest("[data-category]");if(!b)return;document.querySelectorAll(".pill").forEach(x=>x.classList.toggle("active",x===b));loadPromos(b.dataset.category).catch(showPromoError)});
function showPromoError(e){console.error(e);promoMsg.textContent="No pudimos cargar las promociones. Revisá Supabase y las políticas RLS."}
(async()=>{try{await loadPromoCategories();await loadPromos()}catch(e){showPromoError(e)}})();