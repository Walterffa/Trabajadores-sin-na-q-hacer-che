let mode="login";
const form=document.getElementById("authForm"),message=document.getElementById("loginMessage"),nameWrap=document.getElementById("nameWrap"),title=document.getElementById("formTitle"),subtitle=document.getElementById("formSubtitle"),submit=document.getElementById("submitAuth");
document.querySelectorAll("[data-mode]").forEach(b=>b.addEventListener("click",()=>{mode=b.dataset.mode;document.querySelectorAll("[data-mode]").forEach(x=>x.classList.toggle("selected",x===b));nameWrap.classList.toggle("hidden",mode!=="signup");document.getElementById("fullName").required=mode==="signup";title.textContent=mode==="signup"?"Crear cuenta":"Iniciar sesión";subtitle.textContent=mode==="signup"?"Registrate como cliente de TechNova.":"Ingresá con tu correo y contraseña.";submit.textContent=mode==="signup"?"Crear cuenta":"Entrar";message.textContent=""}));
form.addEventListener("submit",async e=>{
 e.preventDefault();submit.disabled=true;message.textContent="Procesando...";
 try{
  const email=document.getElementById("email").value.trim(),password=document.getElementById("password").value;
  if(mode==="signup"){
   const full_name=document.getElementById("fullName").value.trim();
   const {data,error}=await db.auth.signUp({email,password,options:{data:{full_name}}});if(error)throw error;
   message.textContent=data.session?"Cuenta creada. Ya podés entrar.":"Cuenta creada. Revisá tu correo para confirmar el registro.";
  }else{
   const {data,error}=await db.auth.signInWithPassword({email,password});if(error)throw error;
   const profile=await getMyProfile(data.user.id);
   const destination=profile.role==="worker"||profile.role==="admin"?"trabajador.html":"cliente.html";
   const {error:trackingError}=await db.rpc("record_my_login");
   if(trackingError){
    console.error("No se pudo registrar este inicio de sesión para los reportes.",trackingError);
    message.textContent="Iniciaste sesión, pero no se pudo registrar el acceso semanal. Revisá la configuración de reportes de Supabase.";
    await new Promise(resolve=>setTimeout(resolve,1400));
   }
   location.href=destination;
  }
 }catch(err){message.textContent=err.message||"No se pudo completar la operación."}
 finally{submit.disabled=false}
});