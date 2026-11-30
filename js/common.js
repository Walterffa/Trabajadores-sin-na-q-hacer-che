const money = value => "C$ " + Number(value || 0).toLocaleString("es-NI",{minimumFractionDigits:2,maximumFractionDigits:2});
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
document.getElementById("menuToggle")?.addEventListener("click",()=>document.getElementById("mainNav")?.classList.toggle("show"));
(async()=>{
  if(!db) return;
  const {data:{session}} = await db.auth.getSession();
  const link=document.getElementById("accountLink");
  if(link && session){
    const {data:profile}=await db.from("profiles").select("role").eq("id",session.user.id).maybeSingle();
    link.textContent=profile?.role==="admin"||profile?.role==="worker"?"Panel de trabajo":"Mi cuenta";
    link.href=profile?.role==="admin"||profile?.role==="worker"?"trabajador.html":"cliente.html";
  }
})();