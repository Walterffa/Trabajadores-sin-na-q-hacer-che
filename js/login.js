let mode = "login";

const form = document.getElementById("authForm");
const message = document.getElementById("loginMessage");
const nameWrap = document.getElementById("nameWrap");
const title = document.getElementById("formTitle");
const subtitle = document.getElementById("formSubtitle");
const submit = document.getElementById("submitAuth");
const roleSwitch = document.getElementById("roleSwitch");
const forgotPasswordButton = document.getElementById("forgotPasswordButton");
const updatePasswordForm = document.getElementById("updatePasswordForm");
const recoveryMessage = document.getElementById("recoveryMessage");
let recoveryMode = false;

document.querySelectorAll("[data-mode]").forEach(button => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    document.querySelectorAll("[data-mode]").forEach(option =>
      option.classList.toggle("selected", option === button)
    );
    nameWrap.classList.toggle("hidden", mode !== "signup");
    document.getElementById("fullName").required = mode === "signup";
    title.textContent = mode === "signup" ? "Crear cuenta" : "Iniciar sesión";
    subtitle.textContent = mode === "signup"
      ? "Registrate como cliente de TechNova."
      : "Ingresá con tu correo y contraseña.";
    submit.textContent = mode === "signup" ? "Crear cuenta" : "Entrar";
    forgotPasswordButton.classList.toggle("hidden", mode !== "login");
    message.textContent = "";
  });
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  submit.disabled = true;
  message.textContent = "Procesando...";

  try {
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    if (mode === "signup") {
      const full_name = document.getElementById("fullName").value.trim();
      const { data, error } = await db.auth.signUp({ email, password, options: { data: { full_name } } });
      if (error) throw error;
      message.textContent = data.session
        ? "Cuenta creada. Ya podés entrar."
        : "Cuenta creada. Revisá tu correo para confirmar el registro.";
    } else {
      const { data, error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      const profile = await getMyProfile(data.user.id);
      const requestedNext = new URLSearchParams(location.search).get("next");
      const destination = profile.role === "worker" || profile.role === "admin"
        ? "trabajador.html"
        : requestedNext === "reservation"
          ? "index.html?resumeReservation=1"
          : requestedNext === "checkout"
            ? "index.html?resumeCheckout=1"
            : "cliente.html";
      const { error: trackingError } = await db.rpc("record_my_login");
      if (trackingError) {
        console.error("No se pudo registrar este inicio de sesión para los reportes.", trackingError);
        message.textContent = "Iniciaste sesión, pero no se pudo registrar el acceso semanal. Revisá la configuración de reportes de Supabase.";
        await new Promise(resolve => setTimeout(resolve, 1400));
      }
      location.href = destination;
    }
  } catch (error) {
    message.textContent = error.message || "No se pudo completar la operación.";
  } finally {
    submit.disabled = false;
  }
});

forgotPasswordButton.addEventListener("click", async () => {
  const email = document.getElementById("email").value.trim();
  if (!email) {
    message.textContent = "Escribí tu correo electrónico para enviarte el enlace de recuperación.";
    document.getElementById("email").focus();
    return;
  }

  forgotPasswordButton.disabled = true;
  message.textContent = "Enviando enlace de recuperación...";
  try {
    const redirectTo = `${location.origin}${location.pathname}`;
    const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    message.textContent = "Si el correo está registrado, recibirás un enlace para cambiar tu contraseña.";
  } catch (error) {
    message.textContent = error.message || "No se pudo enviar el enlace de recuperación.";
  } finally {
    forgotPasswordButton.disabled = false;
  }
});

db.auth.onAuthStateChange(event => {
  if (event !== "PASSWORD_RECOVERY") return;
  showRecoveryForm();
});

function showRecoveryForm() {
  if (recoveryMode) return;
  recoveryMode = true;
  roleSwitch.classList.add("hidden");
  form.classList.add("hidden");
  forgotPasswordButton.classList.add("hidden");
  updatePasswordForm.classList.remove("hidden");
  title.textContent = "Crear contraseña nueva";
  subtitle.textContent = "Elegí una contraseña segura para tu cuenta.";
  document.getElementById("newPassword").focus();
}

if (new URLSearchParams(location.hash.slice(1)).get("type") === "recovery") {
  showRecoveryForm();
}

updatePasswordForm.addEventListener("submit", async event => {
  event.preventDefault();
  const button = document.getElementById("updatePasswordButton");
  const password = document.getElementById("newPassword").value;
  button.disabled = true;
  recoveryMessage.textContent = "Actualizando contraseña...";

  try {
    if (password !== document.getElementById("confirmNewPassword").value) {
      throw new Error("Las contraseñas no coinciden.");
    }
    const { error } = await db.auth.updateUser({ password });
    if (error) throw error;
    const { error: signOutError } = await db.auth.signOut();
    event.target.reset();
    recoveryMessage.textContent = signOutError
      ? "La contraseña se actualizó. Cerrá sesión manualmente antes de volver a entrar."
      : "La contraseña se actualizó. Ya podés iniciar sesión.";
  } catch (error) {
    recoveryMessage.textContent = error.message || "No se pudo actualizar la contraseña.";
  } finally {
    button.disabled = false;
  }
});
